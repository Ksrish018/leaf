import { describe, expect, it } from 'vitest'
import { GeminiCapError, GeminiEngine, GeminiUnavailableError, geminiBody, sseText } from '../src/main/gemini'

const sse = (...texts: string[]) => texts.map((t) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`).join('')
const stream = (body: string) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(body)); c.close() } }), { status: 200 })
const own = { kind: 'own' as const, key: 'test-key', model: 'gemini-3.8-flash' }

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
