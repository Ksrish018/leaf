import type { ChatRequest, Engine } from './engine'
import { streamAnthropic } from './ai/anthropic'
import { AiError, GeminiCapError, GeminiUnavailableError, geminiBody, sseText, streamHttp, transient, type AiRoute } from './ai/providers'

/**
 * Leaf's notes engine: the cloud AI the person connected (Claude, Gemini, OpenAI or any compatible service, or Leaf's
 * shared AI), picked again on every call so a change in Settings takes effect at once. Embeddings (search across
 * meetings) and speech stay on the local engine, so audio never needs the network.
 */

export { geminiBody, sseText, GeminiCapError, GeminiUnavailableError }
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
/** what Leaf tells the notes code it can read at once: the cloud models read far more, so a long meeting is one prompt */
export const GEMINI_CONTEXT = 400_000
/** kept for older callers: the route is now any provider's */
export type GeminiRoute = AiRoute

/** 1 s, 2 s, 4 s, with jitter (PRD section 8) */
const backoff = (attempt: number) => 1000 * 2 ** attempt * (0.75 + Math.random() * 0.5)
const TRIES = 4

export class AiEngine implements Engine {
  private exitListeners: (() => void)[] = []
  constructor(private o: {
    route: () => Promise<AiRoute> | AiRoute
    /** the local engine, for embeddings only */
    local?: Engine
    fetch?: typeof fetch
    sleep?: (ms: number) => Promise<void>
    /** tests: stands in for the Claude SDK call */
    anthropic?: typeof streamAnthropic
  }) {}

  async load(): Promise<{ contextSize: number }> {
    const r = await this.o.route()
    if (r.kind === 'none') throw new GeminiUnavailableError(r.reason)
    return { contextSize: GEMINI_CONTEXT }
  }
  async unload() {}
  /** a close estimate: the cloud context is far bigger than any meeting, and counting costs a call */
  async count(texts: string[]) { return texts.map((t) => Math.ceil(t.length / 3.5)) }
  async preload() { return 0 }

  async chat(req: ChatRequest, onToken: (text: string) => void, signal?: AbortSignal): Promise<string> {
    const route = await this.o.route()
    if (route.kind === 'none') throw new GeminiUnavailableError(route.reason)
    const sleep = this.o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
    for (let attempt = 0; ; attempt++) {
      let wrote = false
      const tick = (t: string) => { wrote = true; onToken(t) }
      try {
        return route.kind === 'anthropic'
          ? await (this.o.anthropic ?? streamAnthropic)(route, req, tick, signal)
          : await streamHttp(route, req, tick, { signal, fetch: this.o.fetch })
      } catch (e) {
        // only before anything was shown, and only for what a retry can fix (PRD retry table)
        const retry = !wrote && !signal?.aborted && !(e instanceof GeminiCapError) && transient(e)
        if (!retry || attempt + 1 >= TRIES) throw e
        console.warn('NOTES', `AI call failed (${(e as { status?: number }).status ?? (e as Error).message}); trying again`)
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

/** the earlier name, for the code and tests that use it */
export const GeminiEngine = AiEngine
export { AiError }
