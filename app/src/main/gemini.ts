import type { EngineMessage } from '../shared/engine-protocol'
import type { ChatRequest, Engine } from './engine'

/**
 * Leaf: the notes model is Gemini, reached one of two ways (PRD R3):
 * - own key: the person's own Gemini key, straight to Google
 * - shared: Leaf's key, which only the Supabase Edge Function holds; the person's sign-in token goes instead, and the
 *   function checks their daily cap before it calls Gemini (PRD R4)
 * Embeddings (search across meetings) stay on the local engine, so audio and search never need the network.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
/** what Leaf tells the notes code it can read at once: Gemini reads far more, so a long meeting is one prompt, not parts */
export const GEMINI_CONTEXT = 400_000

export type GeminiRoute =
  | { kind: 'own'; key: string; model: string }
  | { kind: 'shared'; url: string; token: string; model: string }
  /** neither a key nor a sign-in: notes wait, with a reason the person can fix */
  | { kind: 'none'; reason: string }

export class GeminiUnavailableError extends Error { name = 'GeminiUnavailableError' }
/** the shared AI's daily limit for this person (or for everyone) is used up; resets at midnight UTC */
export class GeminiCapError extends Error { name = 'GeminiCapError' }

/** Gemini's request body from the app's messages: system lines become the system instruction, assistant is "model" */
export function geminiBody(req: ChatRequest) {
  const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
  const contents = req.messages.filter((m) => m.role !== 'system').map((m: EngineMessage) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))
  return {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents,
    generationConfig: {
      ...(req.maxTokens ? { maxOutputTokens: Math.max(req.maxTokens, 1024) } : {}),
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
      // notes and answers: quick, not deep reasoning (gemini-3.8-flash takes low or high)
      thinkingConfig: { thinkingLevel: 'low' },
    },
  }
}

/** The text in one server-sent event from streamGenerateContent (thought parts and signatures are skipped) */
export function sseText(line: string): string {
  if (!line.startsWith('data:')) return ''
  const json = line.slice(5).trim()
  if (!json || json === '[DONE]') return ''
  const d = JSON.parse(json) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>; error?: { message?: string } }
  if (d.error) throw new Error(d.error.message ?? 'Gemini error')
  return (d.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought && p.text).map((p) => p.text).join('')
}

/** 1 s, 2 s, 4 s, with jitter (PRD section 8) */
const backoff = (attempt: number) => 1000 * 2 ** attempt * (0.75 + Math.random() * 0.5)
const TRIES = 4
const transient = (status: number) => status === 429 || status >= 500

export class GeminiEngine implements Engine {
  private exitListeners: (() => void)[] = []
  constructor(private o: {
    /** asked again on every call, so a key pasted in Settings or a new sign-in takes effect at once */
    route: () => Promise<GeminiRoute> | GeminiRoute
    /** the local engine, for embeddings only */
    local?: Engine
    fetch?: typeof fetch
    sleep?: (ms: number) => Promise<void>
  }) {}

  async load(): Promise<{ contextSize: number }> {
    const r = await this.o.route()
    if (r.kind === 'none') throw new GeminiUnavailableError(r.reason)
    return { contextSize: GEMINI_CONTEXT }
  }
  async unload() {}
  /** a close estimate is enough: Gemini's context is far bigger than any meeting, and counting costs a call */
  async count(texts: string[]) { return texts.map((t) => Math.ceil(t.length / 3.5)) }
  async preload() { return 0 }

  async chat(req: ChatRequest, onToken: (text: string) => void, signal?: AbortSignal): Promise<string> {
    const route = await this.o.route()
    if (route.kind === 'none') throw new GeminiUnavailableError(route.reason)
    const f = this.o.fetch ?? fetch
    const sleep = this.o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    const body = JSON.stringify(route.kind === 'shared' ? { model: route.model, feature: 'chat', request: geminiBody(req) } : geminiBody(req))
    const url = route.kind === 'own' ? `${GEMINI_BASE}/${route.model}:streamGenerateContent?alt=sse` : route.url
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(route.kind === 'own' ? { 'x-goog-api-key': route.key } : { Authorization: `Bearer ${route.token}` }) }

    for (let attempt = 0; ; attempt++) {
      let wrote = false
      try {
        const res = await f(url, { method: 'POST', headers, body, signal })
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '')
          if (res.status === 402 || /daily limit/i.test(text)) throw new GeminiCapError(capMessage(text))
          const err = Object.assign(new Error(`Gemini ${res.status}: ${errorMessage(text)}`), { status: res.status })
          throw err
        }
        let all = '', buf = ''
        const reader = res.body.getReader()
        const dec = new TextDecoder()
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let nl: number
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl).trimEnd()
            buf = buf.slice(nl + 1)
            const t = sseText(line)
            if (t) { wrote = true; all += t; onToken(t) }
          }
        }
        const t = sseText(buf.trim())
        if (t) { all += t; onToken(t) }
        return all
      } catch (e) {
        const status = (e as { status?: number }).status
        // only before anything was shown, and only for what a retry can fix (PRD retry table)
        const retry = !wrote && !signal?.aborted && !(e instanceof GeminiCapError) && (status === undefined ? (e as Error).name !== 'AbortError' : transient(status))
        if (!retry || attempt + 1 >= TRIES) throw e
        console.warn('NOTES', `Gemini call failed (${status ?? (e as Error).message}); trying again`)
        await sleep(backoff(attempt))
      }
    }
  }

  embed(modelPath: string, texts: string[]) {
    if (!this.o.local) return Promise.reject(new Error('No local engine for embeddings'))
    return this.o.local.embed(modelPath, texts)
  }
  async unloadEmbed() { await this.o.local?.unloadEmbed() }
  onExit(cb: () => void) { this.exitListeners.push(cb); this.o.local?.onExit(cb) }
  dispose() { this.o.local?.dispose() }
}

function errorMessage(text: string): string {
  try { return (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? text.slice(0, 200) } catch { return text.slice(0, 200) }
}
function capMessage(text: string): string {
  try { return (JSON.parse(text) as { message?: string }).message ?? "Today's shared AI limit is used up." } catch { return "Today's shared AI limit is used up." }
}
