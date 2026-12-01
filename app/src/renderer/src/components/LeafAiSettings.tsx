import { useEffect, useState } from 'react'
import type { AiStatus, NotesLanguage } from '../../../shared/leaf'

/**
 * Settings → AI (PRD R3, R4, R14): Leaf's shared AI with a daily limit, or the person's own Gemini key (stored encrypted
 * by the operating system; only its last 4 characters are ever shown again), and the language Leaf writes in.
 */
export function LeafAiSettings() {
  const [s, setS] = useState<AiStatus>()
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { void window.yogurt.leaf.ai.status().then(setS) }, [])

  const saveKey = async (value: string | null) => {
    setBusy(true); setError('')
    const r = await window.yogurt.leaf.ai.setKey(value)
    setBusy(false)
    if (r.ok) { setS(r.value); setKey('') } else setError(r.error)
  }
  return <>
    <h2 className="settings-section-heading">AI</h2>
    <div data-testid="settings-leaf-ai" className="settings-group">
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-label">Who pays for the AI</span>
          <p className="settings-description">Leaf's shared AI works when you're signed in, with a daily limit. Your own Gemini key has no Leaf limit, and you can get one free at aistudio.google.com.</p>
        </div>
        <div role="radiogroup" aria-label="AI source" className="flex gap-1.5">
          {(['shared', 'own'] as const).map((m) => <button key={m} role="radio" aria-checked={s?.mode === m} className={`workspace-button ${s?.mode === m ? 'primary' : ''}`} disabled={!s}
            onClick={() => void window.yogurt.leaf.ai.setMode(m).then(setS)}>{m === 'shared' ? 'Leaf shared AI' : 'My own key'}</button>)}
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-row-copy">
          <label htmlFor="leaf-gemini-key" className="settings-label">Your Gemini key</label>
          <p className="settings-description">{s?.keyHint ? `Saved (${s.keyHint}), encrypted on this computer. Leaf sends it only to Google.` : 'Stored encrypted on this computer. Leaf sends it only to Google.'}</p>
          {error && <p role="alert" className="settings-description text-red-600">{error}</p>}
        </div>
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void saveKey(key) }}>
          <input id="leaf-gemini-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={s?.keyHint || 'Paste key'} className="settings-name-field" />
          <button className="workspace-button primary" disabled={busy || !key.trim()}>Save</button>
          {s?.keyHint && <button type="button" className="workspace-button" disabled={busy} onClick={() => void saveKey(null)}>Remove</button>}
        </form>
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
      <div className="settings-row">
        <div className="settings-row-copy">
          <span className="settings-label">Model</span>
          <p className="settings-description" data-testid="leaf-ai-status">{s ? `${s.model}${s.problem ? ` · ${s.problem}` : ' · ready'}` : '…'}</p>
        </div>
      </div>
    </div>
  </>
}
