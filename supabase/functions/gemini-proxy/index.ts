// Leaf shared AI (PRD R3, R4): the only place Leaf's own Gemini key exists.
// Signed-in person → daily cap check (atomic, in Postgres) → Gemini, streamed back → token count recorded.
// Logs and the audit table hold ids and counts only, never what was said.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY') ?? ''
/** the server key: the legacy service role key, or the new default secret key (projects created from late 2026) */
const serverKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || (() => { try { return Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}'))[0] as string } catch { return '' } })()
const admin = createClient(Deno.env.get('SUPABASE_URL')!, serverKey, { auth: { persistSession: false } })
/** only these models may be asked for through Leaf's key */
const MODELS = new Set(['gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.5-flash'])
const MAX_BODY = 2_000_000
const FEATURES = new Set(['chat', 'notes', 'zoom', 'focus', 'diagram', 'study', 'actions', 'topics', 'flow'])

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { message: 'POST only' })
  if (!GEMINI_KEY) return json(503, { message: "Leaf's shared AI isn't set up yet." })
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '').trim() ?? ''
  // no token, or not even shaped like one: refuse at once instead of asking Auth about it
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return json(401, { message: 'Sign in to use Leaf’s shared AI.' })
  const { data: who, error: authError } = await admin.auth.getUser(token)
  if (authError || !who.user) return json(401, { message: 'Sign in to use Leaf’s shared AI.' })
  const uid = who.user.id

  const raw = await req.text()
  if (raw.length > MAX_BODY) return json(413, { message: 'This meeting is too long for the shared AI. Use your own Gemini key for it.' })
  let body: { model?: string; feature?: string; request?: unknown }
  try { body = JSON.parse(raw) } catch { return json(400, { message: 'Bad request' }) }
  const model = MODELS.has(String(body.model)) ? String(body.model) : 'gemini-3.8-flash'
  const feature = FEATURES.has(String(body.feature)) ? String(body.feature) : 'chat'
  if (!body.request || typeof body.request !== 'object') return json(400, { message: 'Bad request' })

  // the cap: reserve one call or say why not (K4)
  const { data: refusal, error: capError } = await admin.rpc('leaf_reserve_call', { uid })
  if (capError) return json(503, { message: "Leaf's shared AI couldn't check today's limit. Try again in a minute." })
  if (refusal) return json(402, { message: refusal })

  const started = Date.now()
  const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY }, body: JSON.stringify(body.request),
  })
  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => '')
    await admin.from('ai_calls').insert({ user_id: uid, feature, model, ok: false, ms: Date.now() - started })
    // pass the status through so the app's retry table can tell transient (429, 5xx) from permanent
    return new Response(text || JSON.stringify({ error: { message: `Gemini ${upstream.status}` } }), { status: upstream.status, headers: { 'Content-Type': 'application/json' } })
  }

  // stream to the app as it arrives; read usageMetadata on the way past to count tokens
  let tokensIn = 0, tokensOut = 0, buf = ''
  const dec = new TextDecoder()
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) {
      ctl.enqueue(chunk)
      buf += dec.decode(chunk, { stream: true })
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
        if (!line.startsWith('data:')) continue
        try {
          const u = JSON.parse(line.slice(5)).usageMetadata
          if (u) { tokensIn = u.promptTokenCount ?? tokensIn; tokensOut = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) }
        } catch { /* a partial line: the rest comes in the next chunk */ }
      }
    },
    async flush() {
      await admin.rpc('leaf_record_tokens', { uid, n: tokensIn + tokensOut })
      await admin.from('ai_calls').insert({ user_id: uid, feature, model, tokens_in: tokensIn, tokens_out: tokensOut, ms: Date.now() - started, ok: true })
    },
  })
  return new Response(upstream.body.pipeThrough(counter), { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' } })
})
