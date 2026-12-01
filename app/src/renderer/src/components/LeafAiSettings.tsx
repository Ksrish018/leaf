import { useEffect, useState } from 'react'
import type { AiProvider, AiStatus, NotesLanguage, SummaryStyle } from '../../../shared/leaf'
import { Modal } from './Modal'

/**
 * Connect your AI (PRD R3, R14): Claude, Gemini, OpenAI or any OpenAI-compatible service with the person's own key,
 * or Leaf's shared AI. Keys are stored encrypted by the operating system; only the last 4 characters are shown again.
 * Used in Settings → AI and in the first-run "Connect your AI" sheet.
 */

const CARDS: Array<{ id: AiProvider; name: string; blurb: string; keyUrl?: string; keyWhere?: string }> = [
  { id: 'anthropic', name: 'Claude', blurb: 'Anthropic. Careful, well-structured notes.', keyUrl: 'https://console.anthropic.com/settings/keys', keyWhere: 'console.anthropic.com → API keys' },
  { id: 'gemini', name: 'Gemini', blurb: 'Google. Fast, with a free tier.', keyUrl: 'https://aistudio.google.com/apikey', keyWhere: 'aistudio.google.com → Get API key' },
  { id: 'openai', name: 'OpenAI or compatible', blurb: 'OpenAI, OpenRouter, Groq, Mistral, DeepSeek, or a local Ollama / LM Studio.', keyUrl: 'https://platform.openai.com/api-keys', keyWhere: 'your service’s API keys page' },
  { id: 'shared', name: 'Leaf shared AI', blurb: 'No key needed: sign in under Account. Daily limit.' },
]
const PRESETS: Array<[string, string]> = [
  ['OpenAI', 'https://api.openai.com/v1'],
  ['OpenRouter', 'https://openrouter.ai/api/v1'],
  ['Groq', 'https://api.groq.com/openai/v1'],
  ['Ollama (this computer)', 'http://localhost:11434/v1'],
  ['LM Studio (this computer)', 'http://localhost:1234/v1'],
]
const isLocal = (u: string) => /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(u)

export function ConnectAi({ onReady, compact }: { onReady?: () => void; compact?: boolean }) {
  const [s, setS] = useState<AiStatus>()
  const [pick, setPick] = useState<AiProvider>()
  const [key, setKey] = useState('')
  const [url, setUrl] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>()
  useEffect(() => { void window.yogurt.leaf.ai.status().then((st) => { setS(st); setPick(st.provider); setUrl(st.baseUrl) }) }, [])

  const card = CARDS.find((c) => c.id === pick)
  const saved = s?.providers.find((p) => p.id === pick)
  const choose = (p: AiProvider) => { setPick(p); setKey(''); setModels([]); setMsg(undefined) }

  /** checks the key, saves it, makes this the AI in use, and picks a model if none fits */
  const connect = async () => {
    if (!pick) return
    setBusy(true); setMsg(undefined)
    if (pick === 'openai') await window.yogurt.leaf.ai.setBaseUrl(url)
    const t = await window.yogurt.leaf.ai.test(pick, key || undefined, pick === 'openai' ? url : undefined)
    if (!t.ok) { setBusy(false); setMsg({ ok: false, text: t.error }); return }
    if (key.trim()) {
      const r = await window.yogurt.leaf.ai.setKey(pick, key)
      if (!r.ok) { setBusy(false); setMsg({ ok: false, text: r.error }); return }
    }
    let st = await window.yogurt.leaf.ai.setProvider(pick)
    setModels(t.models)
    const current = st.providers.find((p) => p.id === pick)?.model ?? ''
    if (t.models.length && !t.models.includes(current)) {
      const best = t.models.find((m) => /^(claude-opus-5-5|gemini-3\.8-flash|gemini-flash-latest)$/.test(m)) ?? t.models.find((m) => /gpt|llama|qwen|mistral|deepseek|claude|gemini/i.test(m)) ?? t.models[0]
      st = await window.yogurt.leaf.ai.setModel(pick, best)
    }
    setS(st); setKey(''); setBusy(false)
    setMsg({ ok: st.ready, text: st.ready ? `Connected. Leaf will write notes with ${st.model}.` : st.problem ?? 'Not ready yet.' })
    if (st.ready) onReady?.()
  }

  return <div data-testid="leaf-connect-ai" className="flex flex-col gap-4">
    <div role="radiogroup" aria-label="Which AI writes your notes" className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2 xl:grid-cols-4'}`}>
      {CARDS.map((c) => {
        const on = pick === c.id, has = !!s?.providers.find((p) => p.id === c.id)?.keyHint
        return <button key={c.id} type="button" role="radio" aria-checked={on} data-testid={`leaf-ai-${c.id}`} onClick={() => choose(c.id)}
          className={`leaf-ai-card flex flex-col items-start gap-1 rounded-xl border p-3 text-start ${on ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-line bg-float hover:bg-[var(--row-hover)]'}`}>
          <span className="flex w-full items-center justify-between gap-2"><span className="font-medium">{c.name}</span>{s?.provider === c.id && s.ready ? <span className="text-[11px] text-[var(--accent)]">In use</span> : has ? <span className="text-[11px] text-muted">Key saved</span> : null}</span>
          <span className="text-[12px] leading-snug text-muted">{c.blurb}</span>
        </button>
      })}
    </div>

    {card && pick !== 'shared' && <div className="flex flex-col gap-2">
      {pick === 'openai' && <>
        <label htmlFor="leaf-ai-url" className="text-[13px] font-medium">Service address</label>
        <div className="flex flex-wrap gap-1.5">{PRESETS.map(([n, u]) => <button key={u} type="button" onClick={() => setUrl(u)} className={`workspace-button ${url === u ? 'primary' : ''}`}>{n}</button>)}</div>
        <input id="leaf-ai-url" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} className="settings-name-field w-full" placeholder="https://api.openai.com/v1" />
      </>}
      <label htmlFor="leaf-ai-key" className="text-[13px] font-medium">{card.name} key {pick === 'openai' && isLocal(url) ? <span className="font-normal text-muted">(not needed on this computer)</span> : null}</label>
      <div className="flex gap-1.5">
        <input id="leaf-ai-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={saved?.keyHint || 'Paste your key'} className="settings-name-field flex-1" />
        {saved?.keyHint && <button type="button" className="workspace-button" disabled={busy} onClick={() => void window.yogurt.leaf.ai.setKey(card.id, null).then((r) => { if (r.ok) setS(r.value) })}>Remove</button>}
      </div>
      {card.keyUrl && <p className="text-[12px] text-muted">Get one at <a href={card.keyUrl} target="_blank" rel="noreferrer">{card.keyWhere}</a>. Leaf keeps it encrypted on this computer and sends it only to {card.name === 'OpenAI or compatible' ? 'that service' : card.name}.</p>}
    </div>}
    {pick === 'shared' && <p className="text-[13px] text-muted">{s?.signedIn ? 'You’re signed in, so Leaf’s shared AI is ready to use.' : 'Sign in under Settings → Account first, then choose this.'}</p>}

    <div className="flex flex-wrap items-center gap-3">
      <button type="button" data-testid="leaf-ai-connect" className="workspace-button primary" disabled={busy || !pick} onClick={() => void connect()}>{busy ? 'Checking…' : pick === 'shared' ? 'Use Leaf shared AI' : 'Test & save'}</button>
      {msg && <span role={msg.ok ? 'status' : 'alert'} className={`text-[13px] ${msg.ok ? 'text-[var(--accent)]' : 'text-[var(--danger)]'}`}>{msg.text}</span>}
    </div>

    {s && pick && (models.length > 0 || saved?.model) && <div className="flex flex-col gap-1.5">
      <label htmlFor="leaf-ai-model" className="text-[13px] font-medium">Model</label>
      {models.length ? <select id="leaf-ai-model" value={saved?.model ?? ''} onChange={(e) => void window.yogurt.leaf.ai.setModel(pick, e.target.value).then(setS)} className="settings-name-field">
        {models.map((m) => <option key={m} value={m}>{m}</option>)}
      </select> : <input id="leaf-ai-model" defaultValue={saved?.model} onBlur={(e) => void window.yogurt.leaf.ai.setModel(pick, e.target.value).then(setS)} className="settings-name-field" />}
    </div>}
  </div>
}

/** Settings → AI */
export function LeafAiSettings() {
  const [s, setS] = useState<AiStatus>()
  const refresh = () => void window.yogurt.leaf.ai.status().then(setS)
  useEffect(refresh, [])
  return <>
    <h2 id="settings-ai" className="settings-section-heading">AI</h2>
    <div data-testid="settings-leaf-ai" className="settings-group">
      <div className="settings-row" style={{ display: 'block' }}>
        <p className="settings-description mb-3" data-testid="leaf-ai-status">{s ? s.ready ? `Notes are written by ${s.providers.find((p) => p.id === s.provider)?.label} · ${s.model}` : s.problem : '…'}</p>
        <ConnectAi onReady={refresh} />
      </div>
      <div className="settings-row">
        <div className="settings-row-copy">
          <label htmlFor="leaf-style" className="settings-label">Summary style</label>
          <p className="settings-description">Every summary starts with an "In short" line and ends with Decisions, Open questions and Next steps. The style adds what that kind of conversation needs.</p>
        </div>
        <select id="leaf-style" data-testid="leaf-style" value={s?.style ?? 'meeting'} disabled={!s} onChange={(e) => void window.yogurt.leaf.ai.setStyle(e.target.value as SummaryStyle).then(setS)} className="settings-name-field">
          <option value="meeting">Meeting</option>
          <option value="lecture">Lecture or class (concepts, exam questions)</option>
          <option value="interview">Interview (evidence, no verdicts)</option>
          <option value="one-on-one">One-to-one</option>
          <option value="sales">Sales or customer call</option>
          <option value="standup">Stand-up</option>
          <option value="brainstorm">Brainstorm</option>
        </select>
      </div>
      <div className="settings-row">
        <div className="settings-row-copy">
          <label htmlFor="leaf-language" className="settings-label">Leaf writes in</label>
          <p className="settings-description">For summaries, focus notes, study cards and diagrams. Quotes always stay in the words actually spoken.</p>
        </div>
        <select id="leaf-language" value={s?.language ?? 'en'} disabled={!s} onChange={(e) => void window.yogurt.leaf.ai.setLanguage(e.target.value as NotesLanguage).then(setS)} className="settings-name-field">
          <option value="en">English</option>
          <option value="hi">हिन्दी (Hindi)</option>
          <option value="hinglish">Hinglish</option>
        </select>
      </div>
    </div>
  </>
}

/** "Connect your AI" as a sheet over the app: first run, and from any failure that needs an AI */
export function ConnectAiSheet({ onClose }: { onClose: () => void }) {
  return <Modal title="Connect your AI" description="Leaf writes your notes with the AI you choose. Your key stays encrypted on this computer." onCancel={onClose} testId="leaf-connect-ai-sheet">
    <ConnectAi compact onReady={() => setTimeout(onClose, 900)} />
  </Modal>
}
