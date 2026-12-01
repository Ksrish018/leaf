import { useEffect, useState } from 'react'
import type { CloudStatus } from '../../../shared/cloud'

/** the signed-in state, kept current across screens */
export function useCloudStatus() {
  const [s, setS] = useState<CloudStatus>()
  useEffect(() => { void window.yogurt.cloud.status().then(setS); return window.yogurt.cloud.onStatus(setS) }, [])
  return s
}

/** Sign in with a code sent by email (no password). Used in Settings and wherever sign-in is needed. */
export function SignIn({ onDone }: { onDone?: () => void }) {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const send = async () => {
    setBusy(true); setError('')
    const r = await window.yogurt.cloud.sendCode(email)
    setBusy(false)
    if (r.ok) setSent(true); else setError(r.error)
  }
  const verify = async () => {
    setBusy(true); setError('')
    const r = await window.yogurt.cloud.verify(email, code)
    setBusy(false)
    if (r.ok) onDone?.(); else setError(r.error)
  }
  return <form data-testid="leaf-sign-in" className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void (sent ? verify() : send()) }}>
    {!sent ? <>
      <label htmlFor="leaf-email" className="settings-label">Email</label>
      <div className="flex gap-1.5">
        <input id="leaf-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="settings-name-field flex-1" />
        <button className="workspace-button primary" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Send code'}</button>
      </div>
      <p className="settings-description">We'll email you a 6-digit code. No password needed.</p>
    </> : <>
      <label htmlFor="leaf-code" className="settings-label">Code sent to {email}</label>
      <div className="flex gap-1.5">
        <input id="leaf-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" maxLength={8} className="settings-name-field flex-1" />
        <button className="workspace-button primary" disabled={busy || code.replace(/\D/g, '').length < 6}>{busy ? 'Checking…' : 'Sign in'}</button>
      </div>
      <button type="button" className="ghost-btn self-start text-[12px]" onClick={() => { setSent(false); setCode('') }}>Use a different email or send again</button>
    </>}
    {error && <p role="alert" className="settings-description text-red-600">{error}</p>}
  </form>
}

/** Settings → Account */
export function LeafAccountSettings() {
  const s = useCloudStatus()
  const [usage, setUsage] = useState<{ calls: number; limitCalls: number } | null>(null)
  useEffect(() => { if (s?.email) void window.yogurt.cloud.usage().then(setUsage) }, [s?.email])
  return <>
    <h2 className="settings-section-heading">Account</h2>
    <div data-testid="settings-leaf-account" className="settings-group">
      <div className="settings-row">
        {!s ? <span className="settings-description">…</span>
          : !s.configured ? <p className="settings-description">Leaf's cloud isn't set up in this build yet. Everything still works on this computer.</p>
            : s.email ? <>
              <div className="settings-row-copy">
                <span className="settings-label">Signed in as {s.email}</span>
                <p className="settings-description">Notes stay on this computer unless you share one. {usage ? `Shared AI today: ${usage.calls} of ${usage.limitCalls} requests.` : ''}</p>
              </div>
              <button className="workspace-button" onClick={() => void window.yogurt.cloud.signOut()}>Sign out</button>
            </> : <div className="w-full">
              <p className="settings-description mb-3">Sign in to share notes with friends and use Leaf's shared AI.</p>
              <SignIn />
            </div>}
      </div>
    </div>
  </>
}
