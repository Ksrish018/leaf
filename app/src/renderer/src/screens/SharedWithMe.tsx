import { useEffect, useState } from 'react'
import type { SharedNote } from '../../../shared/cloud'
import { SignIn, useCloudStatus } from '../components/LeafAccount'

/** Notes friends shared with you: read-only (R8) */
export function SharedWithMe() {
  const s = useCloudStatus()
  const [notes, setNotes] = useState<SharedNote[] | { error: string }>()
  const [open, setOpen] = useState<SharedNote>()
  const [view, setView] = useState<'notes' | 'transcript'>('notes')
  useEffect(() => { if (s?.email) void window.yogurt.cloud.sharedWithMe().then(setNotes) }, [s?.email])
  const clock = (ms: number) => { const x = Math.floor(ms / 1000); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}` }

  return <div data-testid="leaf-shared" className="mx-auto w-full max-w-[860px] overflow-auto px-6 py-8">
    <h1 className="text-[24px] font-semibold">Shared with me</h1>
    {!s ? null : !s.configured ? <p className="mt-3 text-muted">Sharing needs Leaf's cloud, which isn't set up in this build yet.</p>
      : !s.email ? <div className="mt-4 max-w-[420px]"><p className="mb-3">Sign in to see notes friends shared with you.</p><SignIn /></div>
        : !notes ? <p className="mt-3 text-muted" role="status">Loading…</p>
          : 'error' in notes ? <p role="alert" className="mt-3">{notes.error}</p>
            : open ? <article className="mt-4">
              <button className="ghost-btn text-[13px]" onClick={() => setOpen(undefined)}>← All shared notes</button>
              <h2 className="mt-2 text-[20px] font-semibold">{open.title}</h2>
              <p className="text-[12px] text-muted">From {open.from} · {new Date(open.startedAt).toLocaleString()} · read-only</p>
              <div role="tablist" className="mt-4 flex gap-1.5">{(['notes', 'transcript'] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} className={`workspace-button ${view === v ? 'primary' : ''}`} onClick={() => setView(v)}>{v === 'notes' ? 'Notes' : 'Transcript'}</button>)}</div>
              {view === 'notes' ? <div className="mt-4 whitespace-pre-wrap text-[15px] leading-relaxed">{open.notesMd || 'No notes yet.'}</div>
                : <ol className="mt-4 space-y-1.5 text-[14px]">{open.transcript.map((l, i) => <li key={i}><span className="me-2 text-[11px] text-muted">{clock(l.t)}</span><b>{l.who}:</b> {l.text}</li>)}</ol>}
            </article>
              : notes.length ? <ul className="mt-4 space-y-2">{notes.map((n) => <li key={n.id}>
                <button className="w-full rounded-xl border border-line p-3 text-start hover:bg-float" onClick={() => { setOpen(n); setView('notes') }}>
                  <div className="font-medium">{n.title || 'Untitled'}</div>
                  <div className="text-[12px] text-muted">From {n.from} · {new Date(n.startedAt).toLocaleDateString()}</div>
                </button></li>)}</ul>
                : <p className="mt-3 text-muted">Nothing yet. When a friend shares a note with {s.email}, it shows up here.</p>}
  </div>
}
