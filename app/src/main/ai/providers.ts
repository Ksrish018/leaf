import type { ChatRequest } from '../engine'
import type { EngineMessage } from '../../shared/engine-protocol'

/**
 * Leaf's AI providers (PRD R3): the person connects whichever they use. Every provider streams text back the same way,
 * so the notes, Ask and every Leaf feature work with all of them.
 * - shared: Leaf's own key, behind the Supabase function, with a daily limit (needs sign-in)
 * - gemini: Google Gemini with the person's key
 * - anthropic: Claude with the person's key (ai/anthropic.ts, official SDK)
 * - openai: OpenAI, or any OpenAI-compatible service at a base URL (OpenRouter, Groq, Mistral, DeepSeek, Together,
 *   or a local Ollama / LM Studio, which need no key)
 */

export type AiProvider = 'shared' | 'gemini' | 'anthropic' | 'openai'
export const PROVIDERS: AiProvider[] = ['shared', 'gemini', 'anthropic', 'openai']

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  shared: 'gemini-3.8-flash',
  gemini: 'gemini-3.8-flash',
  anthropic: 'claude-opus-5-5',
  openai: '',
}
export const OPENAI_BASE = 'https://api.openai.com/v1'
export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'

export type AiRoute =
  | { kind: 'shared'; url: string; token: string; model: string }
  | { kind: 'gemini'; key: string; model: string }
  | { kind: 'anthropic'; key: string; model: string }
  | { kind: 'openai'; key: string; model: string; baseUrl: string }
  /** nothing connected: notes wait, with a reason the person can fix in one click */
  | { kind: 'none'; reason: string }

/** what went wrong, so the screen can say it and offer the right button */
export type AiFailKind = 'no-ai' | 'auth' | 'cap' | 'refusal' | 'network' | 'other'

export class AiError extends Error {
  constructor(message: string, readonly kind: AiFailKind, readonly status?: number) { super(message); this.name = 'AiError' }
}
/** nothing connected (kept as its own class: older code checks for it) */
export class GeminiUnavailableError extends AiError { constructor(m: string) { super(m, 'no-ai'); this.name = 'GeminiUnavailableError' } }
/** the shared AI's daily limit is used up */
export class GeminiCapError extends AiError { constructor(m: string) { super(m, 'cap', 402); this.name = 'GeminiCapError' } }

/** the failure a person sees, from any error */
export function failKind(e: unknown): AiFailKind {
  if (e instanceof AiError) return e.kind
  const status = (e as { status?: number })?.status
  if (status === 401 || status === 403) return 'auth'
  if (status === 429 || (status && status >= 500) || /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|network/i.test(String((e as Error)?.message))) return 'network'
  return 'other'
}

/** retry only what a retry can fix: rate limits, server errors, dropped connections (PRD retry table) */
export function transient(e: unknown): boolean {
  if (e instanceof AiError) return e.kind === 'network'
  const status = (e as { status?: number })?.status
  if (status !== undefined) return status === 408 || status === 429 || status >= 500
  return (e as Error)?.name !== 'AbortError'
}

const split = (msgs: EngineMessage[]) => ({
  system: msgs.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'),
  rest: msgs.filter((m) => m.role !== 'system'),
})

// ---- Gemini ---------------------------------------------------------------------------------------------------

/** Gemini's request body: system lines become the system instruction, assistant is "model" */
export function geminiBody(req: ChatRequest) {
  const { system, rest } = split(req.messages)
  return {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: rest.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    generationConfig: {
      ...(req.maxTokens ? { maxOutputTokens: Math.max(req.maxTokens, 1024) } : {}),
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      thinkingConfig: { thinkingLevel: 'low' },
    },
  }
}

/** the text in one server-sent event from Gemini (thought parts and signatures skipped) */
export function sseText(line: string): string {
  if (!line.startsWith('data:')) return ''
  const json = line.slice(5).trim()
  if (!json || json === '[DONE]') return ''
  const d = JSON.parse(json) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>; error?: { message?: string } }
  if (d.error) throw new Error(d.error.message ?? 'Gemini error')
  return (d.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought && p.text).map((p) => p.text).join('')
}

/** the text in one server-sent event from an OpenAI-compatible service */
export function openaiSseText(line: string): string {
  if (!line.startsWith('data:')) return ''
  const json = line.slice(5).trim()
  if (!json || json === '[DONE]') return ''
  const d = JSON.parse(json) as { choices?: Array<{ delta?: { content?: string | null } }>; error?: { message?: string } }
  if (d.error) throw new Error(d.error.message ?? 'AI error')
  return d.choices?.[0]?.delta?.content ?? ''
}

export function openaiBody(req: ChatRequest, model: string) {
  // no temperature or token cap: reasoning models reject them, and every model has sensible defaults
  return { model, stream: true, messages: req.messages.map((m) => ({ role: m.role, content: m.content })) }
}

const errorText = (text: string) => {
  try { const d = JSON.parse(text) as { error?: { message?: string } | string; message?: string }; return (typeof d.error === 'string' ? d.error : d.error?.message) ?? d.message ?? text.slice(0, 200) } catch { return text.slice(0, 200) }
}

/** reads a streamed HTTP response line by line, handing each line's text to onToken */
async function readSse(res: Response, parse: (line: string) => string, onToken: (t: string) => void): Promise<string> {
  let all = '', buf = ''
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const t = parse(buf.slice(0, nl).trimEnd())
      buf = buf.slice(nl + 1)
      if (t) { all += t; onToken(t) }
    }
  }
  const t = parse(buf.trim())
  if (t) { all += t; onToken(t) }
  return all
}

/** one streamed answer over HTTP (Gemini, OpenAI-compatible, or the shared function) */
export async function streamHttp(route: Exclude<AiRoute, { kind: 'none' } | { kind: 'anthropic' }>, req: ChatRequest, onToken: (t: string) => void, o: { signal?: AbortSignal; fetch?: typeof fetch } = {}): Promise<string> {
  const f = o.fetch ?? fetch
  let url: string, headers: Record<string, string> = { 'Content-Type': 'application/json' }, body: unknown, parse = sseText
  if (route.kind === 'gemini') {
    url = `${GEMINI_BASE}/${encodeURIComponent(route.model)}:streamGenerateContent?alt=sse`
    headers['x-goog-api-key'] = route.key
    body = geminiBody(req)
  } else if (route.kind === 'shared') {
    url = route.url
    headers.Authorization = `Bearer ${route.token}`
    body = { model: route.model, feature: 'chat', request: geminiBody(req) }
  } else {
    url = `${route.baseUrl.replace(/\/+$/, '')}/chat/completions`
    if (route.key) headers.Authorization = `Bearer ${route.key}`
    body = openaiBody(req, route.model)
    parse = openaiSseText
  }
  const res = await f(url, { method: 'POST', headers, body: JSON.stringify(body), signal: o.signal })
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '')
    if (route.kind === 'shared' && (res.status === 402 || /daily limit/i.test(text))) throw new GeminiCapError(errorText(text) || "Today's shared AI limit is used up.")
    if (res.status === 401 || res.status === 403) throw new AiError(`${label(route.kind)} didn't accept the key: ${errorText(text)}`, 'auth', res.status)
    if (res.status === 404) throw new AiError(`${label(route.kind)} doesn't know the model "${route.model}". Pick another in Settings → AI.`, 'other', 404)
    const err = new AiError(`${label(route.kind)} ${res.status}: ${errorText(text)}`, res.status === 429 || res.status >= 500 ? 'network' : 'other', res.status)
    throw err
  }
  return readSse(res, parse, onToken)
}

export const label = (p: AiProvider | 'none') => ({ shared: "Leaf's shared AI", gemini: 'Gemini', anthropic: 'Claude', openai: 'The AI service', none: 'AI' })[p]

/** the models a key can use, for the picker in Settings (newest names first where the service says) */
export async function listHttpModels(p: 'gemini' | 'openai', key: string, baseUrl = OPENAI_BASE, f: typeof fetch = fetch): Promise<string[]> {
  if (p === 'gemini') {
    const res = await f(`${GEMINI_BASE}?pageSize=200`, { headers: { 'x-goog-api-key': key } })
    if (!res.ok) throw new AiError(`Gemini didn't accept the key: ${errorText(await res.text())}`, res.status === 400 || res.status === 401 || res.status === 403 ? 'auth' : 'other', res.status)
    const d = await res.json() as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> }
    return (d.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /gemini/.test(m.name) && !/tts|image|embedding|robotics|computer-use/.test(m.name)).map((m) => m.name.replace(/^models\//, ''))
  }
  const res = await f(`${baseUrl.replace(/\/+$/, '')}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} })
  if (!res.ok) throw new AiError(`The service didn't accept the key: ${errorText(await res.text())}`, res.status === 401 || res.status === 403 ? 'auth' : 'other', res.status)
  const d = await res.json() as { data?: Array<{ id: string }>; models?: Array<{ name?: string; id?: string }> }
  return (d.data ?? d.models ?? []).map((m) => ('id' in m && m.id) || (m as { name?: string }).name || '').filter(Boolean).sort()
}
