import { useEffect, useState } from 'react'
import { SignIn, useCloudStatus } from './LeafAccount'

/**
 * Share one note with friends, read-only (PRD R8): a confirm step names exactly who will see it and what they get.
 * Nothing leaves the computer until "Share" is confirmed; access can be removed any time.
 */
export function LeafShare({ meetingId }: { meetingId: string }) {
  const s = useCloudStatus()
  const [who, setWho] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [confirm, setConfirm] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (s?.email) void window.yogurt.cloud.sharedWith(meetingId).then(setWho) }, [s?.email, meetingId])

  if (!s) return null
  if (!s.configured) return <p className="text-[13px] text-muted">Sharing needs Leaf's cloud, which isn't set up in this build yet.</p>
  if (!s.email) return <div data-testid="leaf-share"><p className="mb-3 text-[14px]">Sign in to share this note with friends.</p><SignIn /></div>

  const emails = draft.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean)
  const share = async () => {
    setBusy(true); setError('')
    const r = await window.yogurt.cloud.share(meetingId, confirm ?? [])
    setBusy(false); setConfirm(null)
    if (r.ok) { setWho(r.sharedWith); setDraft('') } else setError(r.error)
  }
  return <div data-testid="leaf-share">
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (emails.length) setConfirm(emails) }}>
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="friend@example.com, another@example.com" aria-label="Share with (emails)" className="flex-1 rounded-lg border border-line bg-transparent px-3 py-1.5 text-[14px]" />
      <button className="workspace-button primary" disabled={!emails.length}>Share…</button>
    </form>
    {confirm && <div role="dialog" aria-label="Confirm sharing" data-testid="leaf-share-confirm" className="mt-3 rounded-xl border border-line p-4 text-[14px]">
      <p className="font-medium">Share this note with {confirm.join(', ')}?</p>
      <p className="mt-1 text-[13px] text-muted">They'll be able to read the notes and transcript after signing in to Leaf with that email. They can't edit it, and you can remove them any time. The audio stays on your computer.</p>
      <div className="mt-3 flex gap-2"><button className="workspace-button primary" disabled={busy} onClick={() => void share()}>{busy ? 'Sharing…' : 'Share'}</button><button className="workspace-button" onClick={() => setConfirm(null)}>Cancel</button></div>
    </div>}
    {error && <p role="alert" className="mt-2 text-[13px] text-red-600">{error}</p>}
    <h3 className="mt-5 text-[13px] font-medium">Who can read this note</h3>
    {who.length ? <ul className="mt-1 space-y-1">{who.map((e) => <li key={e} className="flex items-center justify-between text-[14px]"><span>{e}</span>
      <button className="ghost-btn text-[12px]" onClick={() => void window.yogurt.cloud.unshare(meetingId, e).then(() => window.yogurt.cloud.sharedWith(meetingId)).then(setWho)}>Remove</button></li>)}</ul>
      : <p className="mt-1 text-[13px] text-muted">Only you. This note hasn't been shared.</p>}
  </div>
}
