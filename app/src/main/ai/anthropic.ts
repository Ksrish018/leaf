import Anthropic from '@anthropic-ai/sdk'
import type { ChatRequest } from '../engine'
import { AiError } from './providers'

/**
 * Claude, through Anthropic's official TypeScript SDK, streamed. Leaf retries transient failures itself, so the
 * SDK's own retries are off. Current Claude models reject sampling parameters, so temperature is never sent; depth is
 * set with effort instead. The models Anthropic recommends it for get the server-side fallback, so a request a
 * safety classifier declines is answered by a suitable model rather than failing.
 */

/** models that take output_config.effort */
const EFFORT = /^claude-(opus|sonnet|fable|mythos)-(5|4-[678])|^claude-haiku-5/
/** models the server-side fallback is recommended for */
const FALLBACK = new Set(['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5', 'claude-fable-5-1', 'claude-fable-5-2'])

export async function streamAnthropic(route: { key: string; model: string }, req: ChatRequest, onToken: (t: string) => void, signal?: AbortSignal, client = new Anthropic({ apiKey: route.key, maxRetries: 0 })): Promise<string> {
  const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  const messages = req.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'assistant' as const : 'user' as const, content: m.content }))
  // thinking counts toward max_tokens: leave room for it on top of the answer
  const maxTokens = Math.max(32_000, (req.maxTokens ?? 0) * 4)
  const base = {
    model: route.model,
    max_tokens: maxTokens,
    ...(system ? { system } : {}),
    messages,
    ...(EFFORT.test(route.model) ? { output_config: { effort: 'medium' as const } } : {}),
  }
  let all = ''
  try {
    const stream = FALLBACK.has(route.model)
      ? client.beta.messages.stream({ ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal })
      : client.messages.stream(base, { signal })
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { all += ev.delta.text; onToken(ev.delta.text) }
    }
    const final = await stream.finalMessage()
    if (final.stop_reason === 'refusal') throw new AiError('Claude declined to write this. Try another model in Settings → AI.', 'refusal')
    return all
  } catch (e) {
    throw toAiError(e)
  }
}

/** the SDK's typed errors, most specific first, as Leaf's failure kinds */
export function toAiError(e: unknown): unknown {
  if (e instanceof AiError) return e
  if (e instanceof Anthropic.APIUserAbortError) return e
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new AiError(`Claude didn't accept the key: ${e.message}`, 'auth', e.status)
  if (e instanceof Anthropic.NotFoundError) return new AiError(`Claude doesn't know that model. Pick another in Settings → AI.`, 'other', 404)
  if (e instanceof Anthropic.RateLimitError) return new AiError('Claude is busy (rate limit). Leaf will try again.', 'network', 429)
  if (e instanceof Anthropic.InternalServerError) return new AiError(`Claude had a server problem (${e.status}).`, 'network', e.status)
  if (e instanceof Anthropic.APIConnectionError) return new AiError("Couldn't reach Claude. Check your internet connection.", 'network')
  if (e instanceof Anthropic.BadRequestError) return new AiError(`Claude couldn't take this request: ${e.message}`, 'other', 400)
  if (e instanceof Anthropic.APIError) return new AiError(`Claude: ${e.message}`, 'other', e.status)
  return e
}

/** the models this key can use, for the picker */
export async function listAnthropicModels(key: string, client = new Anthropic({ apiKey: key, maxRetries: 1 })): Promise<string[]> {
  try {
    const ids: string[] = []
    for await (const m of client.models.list()) ids.push(m.id)
    return ids
  } catch (e) { throw toAiError(e) }
}
