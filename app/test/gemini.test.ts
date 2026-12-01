import { describe, expect, it } from 'vitest'
import { GeminiCapError, GeminiEngine, GeminiUnavailableError, geminiBody, sseText } from '../src/main/gemini'
import { failKind } from '../src/main/ai/providers'

const sse = (...texts: string[]) => texts.map((t) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`).join('')
const stream = (body: string) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(body)); c.close() } }), { status: 200 })
const own = { kind: 'gemini' as const, key: 'test-key', model: 'gemini-3.8-flash' }

describe('gemini engine', () => {
  it('maps system and assistant messages to Gemini roles', () => {
    const b = geminiBody({ messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'Q' }, { role: 'assistant', content: 'A' }], maxTokens: 50, temperature: 0 })
    expect(b.systemInstruction).toEqual({ parts: [{ text: 'S' }] })
    expect(b.contents.map((c) => c.role)).toEqual(['user', 'model'])
    expect(b.generationConfig.maxOutputTokens).toBe(1024)
    expect(b.generationConfig.temperature).toBe(0)
  })

  it('skips thought parts and signatures', () => {
    expect(sseText('data: {"candidates":[{"content":{"parts":[{"text":"hi","thought":true},{"text":"","thoughtSignature":"x"},{"text":"yo"}]}}]}')).toBe('yo')
  })

  it('streams tokens and sends the key in a header, not the URL', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const e = new GeminiEngine({ route: () => own, fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return stream(sse('Hel', 'lo')) }) as typeof fetch })
    const tokens: string[] = []
    expect(await e.chat({ messages: [{ role: 'user', content: 'x' }] }, (t) => tokens.push(t))).toBe('Hello')
    expect(tokens).toEqual(['Hel', 'lo'])
    expect(calls[0].url).not.toContain('test-key')
    expect((calls[0].init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key')
  })

  it('retries a 429 with backoff, then succeeds', async () => {
    let n = 0
    const waits: number[] = []
    const e = new GeminiEngine({ route: () => own, sleep: async (ms) => { waits.push(ms) }, fetch: (async () => ++n < 3 ? new Response('{"error":{"message":"busy"}}', { status: 429 }) : stream(sse('ok'))) as typeof fetch })
    expect(await e.chat({ messages: [{ role: 'user', content: 'x' }] }, () => {})).toBe('ok')
    expect(waits.length).toBe(2)
  })

  it('does not retry a permanent error', async () => {
    let n = 0
    const e = new GeminiEngine({ route: () => own, sleep: async () => {}, fetch: (async () => { n++; return new Response('{"error":{"message":"API key not valid"}}', { status: 400 }) }) as typeof fetch })
    await expect(e.chat({ messages: [{ role: 'user', content: 'x' }] }, () => {})).rejects.toThrow(/API key not valid/)
    expect(n).toBe(1)
  })

  it('stops at the shared daily limit without retrying (PRD R4)', async () => {
    let n = 0
    const e = new GeminiEngine({ route: () => ({ kind: 'shared', url: 'https://x.supabase.co/functions/v1/gemini-proxy', token: 'jwt', model: 'm' }), sleep: async () => {}, fetch: (async () => { n++; return new Response('{"message":"Today\'s shared AI limit is used up."}', { status: 402 }) }) as typeof fetch })
    await expect(e.chat({ messages: [{ role: 'user', content: 'x' }] }, () => {})).rejects.toBeInstanceOf(GeminiCapError)
    expect(n).toBe(1)
  })

  it('says why when there is no key and no sign-in', async () => {
    const e = new GeminiEngine({ route: () => ({ kind: 'none', reason: 'Add your Gemini key' }) })
    await expect(e.load()).rejects.toBeInstanceOf(GeminiUnavailableError)
  })
})

describe('more AI providers', () => {
  const ok = (body: string) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(body)); c.close() } }), { status: 200 })
  it('streams an OpenAI-compatible service, key as a bearer token, no temperature sent', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const e = new GeminiEngine({ route: () => ({ kind: 'openai', key: 'sk-test', model: 'gpt-x', baseUrl: 'https://api.example.com/v1/' }), fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return ok('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: {"choices":[{"delta":{"content":" there"}}]}\n\ndata: [DONE]\n') }) as typeof fetch })
    expect(await e.chat({ messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'x' }], temperature: 0.2 }, () => {})).toBe('Hi there')
    expect(calls[0].url).toBe('https://api.example.com/v1/chat/completions')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test')
    const body = JSON.parse(String(calls[0].init.body))
    expect(body.temperature).toBeUndefined()
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user'])
  })
  it('sends a local service (Ollama) no key at all', async () => {
    let headers: Record<string, string> = {}
    const e = new GeminiEngine({ route: () => ({ kind: 'openai', key: '', model: 'llama3', baseUrl: 'http://localhost:11434/v1' }), fetch: (async (_u: string, init: RequestInit) => { headers = init.headers as Record<string, string>; return ok('data: {"choices":[{"delta":{"content":"ok"}}]}\n') }) as typeof fetch })
    await e.chat({ messages: [{ role: 'user', content: 'x' }] }, () => {})
    expect(headers.Authorization).toBeUndefined()
  })
  it('routes Claude through the Anthropic adapter', async () => {
    const seen: string[] = []
    const e = new GeminiEngine({ route: () => ({ kind: 'anthropic', key: 'k', model: 'claude-opus-5-5' }), anthropic: async (r, _req, onToken) => { seen.push(r.model); onToken('ok'); return 'ok' } })
    expect(await e.chat({ messages: [{ role: 'user', content: 'x' }] }, () => {})).toBe('ok')
    expect(seen).toEqual(['claude-opus-5-5'])
  })
  it('says the key was rejected instead of retrying it', async () => {
    let n = 0
    const e = new GeminiEngine({ route: () => ({ kind: 'openai', key: 'bad', model: 'm', baseUrl: 'https://x/v1' }), sleep: async () => {}, fetch: (async () => { n++; return new Response('{"error":{"message":"Incorrect API key"}}', { status: 401 }) }) as typeof fetch })
    const err = await e.chat({ messages: [{ role: 'user', content: 'x' }] }, () => {}).catch((x) => x)
    expect(failKind(err)).toBe('auth')
    expect(n).toBe(1)
  })
  it('classifies failures for the screen', () => {
    expect(failKind(new GeminiUnavailableError('none'))).toBe('no-ai')
    expect(failKind(new GeminiCapError('cap'))).toBe('cap')
    expect(failKind(Object.assign(new Error('x'), { status: 503 }))).toBe('network')
    expect(failKind(new Error('fetch failed'))).toBe('network')
    expect(failKind(new Error('weird'))).toBe('other')
  })
})
