import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { NoteCover } from './LeafHero'
import { LeafShare } from './LeafShare'
import { SendTo } from './LeafConnectors'
import type { Actions, CarryOver, Diagram, DiagramKind, FeatureRequest, FeatureResult, Focus, LeafResult, Source, StoredAction, Study, StudyKind, Zoom } from '../../../shared/leaf'

/**
 * Leaf's panel on a note: summary zoom, focus lens, diagrams, study mode and action items (PRD 4, 10).
 * Every line the AI wrote shows where it came from; clicking a source opens the transcript there (R11).
 * Plain styling for now: the nature / manuscript design pass comes last (C7b).
 */

type Tab = 'zoom' | 'focus' | 'diagrams' | 'study' | 'actions' | 'share'
const TABS: Array<[Tab, string]> = [['zoom', 'Summary zoom'], ['focus', 'Focus'], ['diagrams', 'Diagrams'], ['study', 'Study'], ['actions', 'Actions'], ['share', 'Share']]
const clock = (ms: number) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

export function LeafPanel({ meetingId, onCite }: { meetingId: string; onCite: (ms: number) => void }) {
  const [tab, setTab] = useState<Tab>('zoom')
  const [carry, setCarry] = useState<CarryOver[]>([])
  useEffect(() => { let live = true; void window.yogurt.leaf.carryOver(meetingId).then((c) => { if (live) setCarry(c) }); return () => { live = false } }, [meetingId])
  return (
    <section data-testid="leaf-panel" className="note-content leaf-panel" aria-label="Leaf">
      <NoteCover seed={meetingId} title="this note" />
      {carry.length > 0 && <CarryOverBox groups={carry} onChange={() => void window.yogurt.leaf.carryOver(meetingId).then(setCarry)} />}
      <div role="tablist" aria-label="Leaf tools" className="leaf-tabs mb-4 flex flex-wrap gap-1.5">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} data-testid={`leaf-tab-${k}`} className={`workspace-button ${tab === k ? 'primary' : ''}`} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      <div role="tabpanel">
        {tab === 'zoom' && <ZoomView meetingId={meetingId} onCite={onCite} />}
        {tab === 'focus' && <FocusView meetingId={meetingId} onCite={onCite} />}
        {tab === 'diagrams' && <DiagramView meetingId={meetingId} />}
        {tab === 'study' && <StudyView meetingId={meetingId} onCite={onCite} />}
        {tab === 'actions' && <ActionsView meetingId={meetingId} onCite={onCite} />}
        {tab === 'share' && <><SendTo meetingId={meetingId} /><div className="mt-6"><h3 className="mb-2 text-[13px] font-medium">Share with friends</h3><LeafShare meetingId={meetingId} /></div></>}
      </div>
    </section>
  )
}

// ---- shared bits ----------------------------------------------------------------------------------------------

/** a feature's answer for this note, asked for when the view opens (cached by main when nothing changed) */
function useFeature<T extends FeatureResult>(meetingId: string, req: FeatureRequest | null) {
  const [state, setState] = useState<{ loading: boolean; result?: LeafResult<FeatureResult> }>({ loading: false })
  const key = JSON.stringify(req)
  const run = (fresh = false) => {
    if (!req) return
    setState({ loading: true })
    void window.yogurt.leaf.feature(meetingId, req, { fresh }).then((r) => setState({ loading: false, result: r }), (e) => setState({ loading: false, result: { ok: false, error: String(e) } }))
  }
  useEffect(() => { run() }, [meetingId, key])
  const value = state.result?.ok ? state.result.value as T : undefined
  return { ...state, value, again: () => run(true) }
}

function Status({ loading, result, again, children, label }: { loading: boolean; result?: LeafResult<FeatureResult>; again: () => void; children: ReactNode; label: string }) {
  if (loading) return <p className="text-[13px] text-muted" role="status">{label}…</p>
  if (result && !result.ok) return (
    <div role="alert" className="text-[13px]">
      <p>{result.error}</p>
      {result.cap ? <p className="text-muted">Add your own Gemini key in Settings → AI to keep going today.</p> : <button className="workspace-button mt-2" onClick={again}>Try again</button>}
    </div>
  )
  return <>{children}</>
}

/** where a line came from: [0:42] chips that open the transcript there */
export function Sources({ sources, onCite }: { sources: Source[]; onCite: (ms: number) => void }) {
  if (!sources.length) return null
  return <span className="leaf-sources ms-1.5 inline-flex gap-1">{sources.map((s) => (
    <button key={s.segmentId} type="button" data-testid="leaf-source" className="leaf-source rounded border border-line px-1 text-[11px] text-muted hover:text-ink" title={`Line ${s.n}: open the transcript at ${clock(s.startMs)}`} onClick={() => onCite(s.startMs)}>{clock(s.startMs)}</button>
  ))}</span>
}

const Dropped = ({ n, what }: { n: number; what: string }) => n > 0 ? <p className="mt-3 text-[12px] text-muted">{n} {what} left out: the quote wasn't found in the transcript.</p> : null

function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return <button type="button" className="workspace-button" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}>{done ? 'Copied' : label}</button>
}

// ---- summary zoom ---------------------------------------------------------------------------------------------

function ZoomView({ meetingId, onCite }: { meetingId: string; onCite: (ms: number) => void }) {
  const f = useFeature<Zoom>(meetingId, { feature: 'zoom' })
  const [level, setLevel] = useState(1)
  return (
    <Status {...f} label="Summarising">
      {f.value && <div data-testid="leaf-zoom">
        <label className="flex items-center gap-3 text-[13px]">
          <span>Detail</span>
          <input type="range" min={0} max={2} step={1} value={level} onChange={(e) => setLevel(Number(e.target.value))} aria-valuetext={['One line', 'Key points', 'Full summary'][level]} />
          <span className="text-muted">{['One line', 'Key points', 'Full summary'][level]}</span>
        </label>
        <p className="mt-4 text-[17px] leading-relaxed">{f.value.tldr}</p>
        {level >= 1 && <ul className="mt-3 list-disc ps-5">{f.value.keyPoints.map((p, i) => <li key={i} className="mb-1.5">{p.text}<Sources sources={p.sources} onCite={onCite} /></li>)}</ul>}
        {level >= 2 && <p className="mt-4 text-[13px] text-muted">The full summary is in the Summary tab.</p>}
        <button className="workspace-button mt-4" onClick={f.again}>Write again</button>
      </div>}
    </Status>
  )
}

// ---- focus lens -----------------------------------------------------------------------------------------------

function FocusView({ meetingId, onCite }: { meetingId: string; onCite: (ms: number) => void }) {
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState<string | null>(null)
  const f = useFeature<Focus>(meetingId, query ? { feature: 'focus', query } : null)
  return (
    <div data-testid="leaf-focus">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) setQuery(draft.trim()) }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="A person, topic or word: “pricing”, “Priya”, “deadline”" aria-label="Focus on" className="flex-1 rounded-lg border border-line bg-transparent px-3 py-1.5 text-[14px]" />
        <button className="workspace-button primary" disabled={!draft.trim()}>Focus</button>
      </form>
      {query && <Status {...f} label={`Finding everything about “${query}”`}>
        {f.value && (f.value.items.length ? <ol className="mt-4 space-y-3">{f.value.items.map((it, i) => (
          <li key={i} className="border-s-2 border-line ps-3">
            <blockquote className="text-[15px]">“{it.quote}”</blockquote>
            <div className="mt-1 text-[12px] text-muted">{it.who}{it.note ? ` · ${it.note}` : ''}<Sources sources={it.sources} onCite={onCite} /></div>
          </li>))}</ol> : <p className="mt-4 text-[14px] text-muted">Nothing in this meeting is about “{query}”.</p>)}
        {f.value && <Dropped n={f.value.dropped} what="quotes" />}
      </Status>}
    </div>
  )
}

// ---- diagrams -------------------------------------------------------------------------------------------------

const KINDS: Array<[DiagramKind, string]> = [['flowchart', 'Flowchart'], ['mindmap', 'Mind map'], ['timeline', 'Timeline'], ['sequence', 'Who did what'], ['decision', 'Decision tree']]

function DiagramView({ meetingId }: { meetingId: string }) {
  const [kind, setKind] = useState<DiagramKind>('flowchart')
  const [repair, setRepair] = useState<{ error: string; previous: string } | null>(null)
  const req: FeatureRequest = repair ? { feature: 'diagram', kind, repairError: repair.error, previous: repair.previous } : { feature: 'diagram', kind }
  const f = useFeature<Diagram>(meetingId, req)
  return (
    <div data-testid="leaf-diagrams">
      <div className="flex flex-wrap gap-1.5">{KINDS.map(([k, label]) => <button key={k} className={`workspace-button ${kind === k ? 'primary' : ''}`} onClick={() => { setRepair(null); setKind(k) }}>{label}</button>)}</div>
      <Status {...f} label="Drawing">
        {/* R9: one repair with the parser's error; after that the source is shown, never a broken picture */}
        {f.value && <MermaidView key={f.value.mermaid} diagram={f.value} onBroken={(error) => { if (!repair) setRepair({ error, previous: f.value!.mermaid }) }} gaveUp={!!repair} again={() => { setRepair(null); f.again() }} />}
      </Status>
    </div>
  )
}

let mermaidReady: Promise<typeof import('mermaid').default> | undefined
const loadMermaid = () => mermaidReady ??= import('mermaid').then((m) => {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  // strict: no script, no click handlers, labels as text (K7)
  m.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'neutral',
    // measured and drawn in the same font, so labels are never cut off
    fontFamily: 'Mukta, "Segoe UI", sans-serif', themeVariables: { fontFamily: 'Mukta, "Segoe UI", sans-serif', fontSize: '14px' },
    // SVG text labels: the app's page styles can't resize them after Mermaid measured them (HTML labels got cut off)
    htmlLabels: false, flowchart: { htmlLabels: false, wrappingWidth: 200 } })
  return m.default
})

export function MermaidView({ diagram, onBroken, gaveUp, again }: { diagram: Pick<Diagram, 'mermaid' | 'title'>; onBroken?: (error: string) => void; gaveUp?: boolean; again?: () => void }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const host = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let live = true
    void loadMermaid().then(async (mermaid) => {
      try {
        await mermaid.parse(diagram.mermaid)
        const { svg } = await mermaid.render(`leaf-d-${id}`, diagram.mermaid)
        if (live) { setSvg(svg); setError(null) }
      } catch (e) {
        if (!live) return
        const msg = e instanceof Error ? e.message : String(e)
        setError(msg)
        if (!gaveUp) onBroken?.(msg)
      }
    })
    return () => { live = false }
  }, [diagram.mermaid])
  const download = () => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `${(diagram.title || 'diagram').replace(/[^\w -]/g, '')}.svg` })
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  if (error) return (
    <div className="mt-4" data-testid="leaf-diagram-source">
      <p className="text-[13px]">{gaveUp ? "This diagram didn't come out right. Here is its source, which you can fix and paste into any Mermaid editor." : 'Fixing the diagram…'}</p>
      {gaveUp && <><pre className="mt-2 overflow-auto rounded-lg border border-line p-3 text-[12px]">{diagram.mermaid}</pre><div className="mt-2 flex gap-2"><Copy text={diagram.mermaid} label="Copy source" />{again && <button className="workspace-button" onClick={again}>Draw again</button>}</div></>}
    </div>
  )
  return (
    <figure className="mt-4" data-testid="leaf-diagram">
      {diagram.title && <figcaption className="mb-2 text-[14px] font-medium">{diagram.title}</figcaption>}
      {/* rendered by mermaid in strict mode from checked source */}
      <div ref={host} className="leaf-diagram overflow-auto" dangerouslySetInnerHTML={{ __html: svg }} />
      {svg && <div className="mt-3 flex gap-2"><button className="workspace-button" onClick={download}>Save as SVG</button><Copy text={diagram.mermaid} label="Copy source" />{again && <button className="workspace-button" onClick={again}>Draw again</button>}</div>}
    </figure>
  )
}

// ---- study mode -----------------------------------------------------------------------------------------------

function StudyView({ meetingId, onCite }: { meetingId: string; onCite: (ms: number) => void }) {
  const [kind, setKind] = useState<StudyKind>('flashcards')
  const f = useFeature<Study>(meetingId, { feature: 'study', kind })
  return (
    <div data-testid="leaf-study">
      <div className="flex gap-1.5">{([['flashcards', 'Flashcards'], ['quiz', 'Quiz'], ['guide', 'Study guide']] as Array<[StudyKind, string]>).map(([k, l]) => <button key={k} className={`workspace-button ${kind === k ? 'primary' : ''}`} onClick={() => setKind(k)}>{l}</button>)}</div>
      <Status {...f} label="Making study material">
        {f.value?.kind === 'flashcards' && <Flashcards study={f.value} onCite={onCite} />}
        {f.value?.kind === 'quiz' && <Quiz study={f.value} onCite={onCite} />}
        {f.value?.kind === 'guide' && <div className="mt-4 whitespace-pre-wrap text-[14px] leading-relaxed">{f.value.markdown}<div className="mt-2"><Sources sources={f.value.sources} onCite={onCite} /></div><div className="mt-3"><Copy text={f.value.markdown} /></div></div>}
      </Status>
    </div>
  )
}

function Flashcards({ study, onCite }: { study: Extract<Study, { kind: 'flashcards' }>; onCite: (ms: number) => void }) {
  const [i, setI] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const c = study.cards[i]
  if (!c) return <p className="mt-4 text-muted">No flashcards could be made from this transcript.</p>
  // tab-separated: imports straight into Anki or Quizlet
  const tsv = study.cards.map((x) => `${x.q.replace(/\t|\n/g, ' ')}\t${x.a.replace(/\t|\n/g, ' ')}`).join('\n')
  return (
    <div className="mt-4" data-testid="leaf-flashcards">
      <button type="button" className="block min-h-[140px] w-full rounded-xl border border-line p-5 text-start text-[16px]" onClick={() => setFlipped(!flipped)} aria-label={flipped ? 'Answer. Click to see the question' : 'Question. Click to see the answer'}>
        <span className="text-[11px] uppercase tracking-wide text-muted">{flipped ? 'Answer' : 'Question'} · {i + 1} of {study.cards.length}</span>
        <span className="mt-2 block">{flipped ? c.a : c.q}</span>
      </button>
      <div className="mt-3 flex items-center gap-2">
        <button className="workspace-button" disabled={i === 0} onClick={() => { setI(i - 1); setFlipped(false) }}>Previous</button>
        <button className="workspace-button primary" disabled={i === study.cards.length - 1} onClick={() => { setI(i + 1); setFlipped(false) }}>Next</button>
        <Sources sources={c.sources} onCite={onCite} />
        <span className="ms-auto"><Copy text={tsv} label="Copy for Anki" /></span>
      </div>
      <Dropped n={study.dropped} what="cards" />
    </div>
  )
}

function Quiz({ study, onCite }: { study: Extract<Study, { kind: 'quiz' }>; onCite: (ms: number) => void }) {
  const [picked, setPicked] = useState<Record<number, number>>({})
  const answered = Object.keys(picked).length
  const right = study.items.filter((q, i) => picked[i] === q.answer).length
  return (
    <ol className="mt-4 space-y-5" data-testid="leaf-quiz">
      {study.items.map((q, i) => (
        <li key={i}>
          <p className="font-medium">{i + 1}. {q.q}</p>
          <div className="mt-2 grid gap-1.5">{q.options.map((o, j) => {
            const chosen = picked[i] === j, shown = picked[i] !== undefined
            return <button key={j} type="button" disabled={shown} onClick={() => setPicked({ ...picked, [i]: j })}
              className={`rounded-lg border px-3 py-1.5 text-start text-[14px] ${shown && j === q.answer ? 'border-green-600' : chosen ? 'border-red-600' : 'border-line'}`}>
              {o}{shown && j === q.answer ? ' — correct' : chosen ? ' — not this one' : ''}
            </button>
          })}</div>
          {picked[i] !== undefined && <p className="mt-1.5 text-[13px] text-muted">{q.explain}<Sources sources={q.sources} onCite={onCite} /></p>}
        </li>
      ))}
      {answered === study.items.length && answered > 0 && <p role="status" className="font-medium">Score: {right} of {study.items.length}</p>}
    </ol>
  )
}

// ---- action items ---------------------------------------------------------------------------------------------

function ActionsView({ meetingId, onCite }: { meetingId: string; onCite: (ms: number) => void }) {
  const f = useFeature<Actions>(meetingId, { feature: 'actions' })
  const [stored, setStored] = useState<StoredAction[]>([])
  useEffect(() => { if (f.value) void window.yogurt.leaf.actions(meetingId).then(setStored) }, [f.value, meetingId])
  const toggle = (a: StoredAction) => void window.yogurt.leaf.setActionDone(a.id, !a.done).then(() => window.yogurt.leaf.actions(meetingId).then(setStored))
  return (
    <Status {...f} label="Finding action items">
      {f.value && <div data-testid="leaf-actions">
        {stored.length ? <ul className="space-y-2">{stored.map((a) => (
          <li key={a.id} className="flex items-start gap-2.5">
            <input type="checkbox" checked={a.done} onChange={() => toggle(a)} aria-label={`Done: ${a.task}`} className="mt-1" />
            <div className={a.done ? 'text-muted line-through' : ''}>
              <div>{a.task}</div>
              <div className="text-[12px] text-muted">{a.owner ?? 'Unassigned'} · {a.due ?? 'No date'}<Sources sources={a.sources} onCite={onCite} /></div>
            </div>
          </li>))}</ul> : <p className="text-muted">No action items were agreed in this meeting.</p>}
        <Dropped n={f.value.dropped} what="items" />
        {f.value.followUp && <div className="mt-6">
          <h3 className="text-[14px] font-medium">Follow-up draft</h3>
          <p className="text-[12px] text-muted">Leaf never sends anything. Read it, edit it, then copy it into your email or chat.</p>
          <FollowUp text={f.value.followUp} />
        </div>}
      </div>}
    </Status>
  )
}

function FollowUp({ text }: { text: string }) {
  const [draft, setDraft] = useState(text)
  useEffect(() => setDraft(text), [text])
  return <>
    <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8} aria-label="Follow-up draft" className="mt-2 w-full rounded-lg border border-line bg-transparent p-3 text-[14px]" />
    <Copy text={draft} />
  </>
}

// ---- carry-over (R15) -----------------------------------------------------------------------------------------

function CarryOverBox({ groups, onChange }: { groups: CarryOver[]; onChange: () => void }) {
  return (
    <aside data-testid="leaf-carry-over" className="mb-5 rounded-xl border border-line p-4">
      <h3 className="text-[14px] font-medium">Still open from earlier meetings</h3>
      {groups.map((g) => (
        <div key={g.meetingId} className="mt-2">
          <div className="text-[12px] text-muted">{g.title} · {new Date(g.startedAt).toLocaleDateString()}</div>
          <ul className="mt-1 space-y-1">{g.items.map((a) => (
            <li key={a.id} className="flex items-center gap-2 text-[14px]">
              <input type="checkbox" aria-label={`Done: ${a.task}`} onChange={() => void window.yogurt.leaf.setActionDone(a.id, true).then(onChange)} />
              <span>{a.task}</span><span className="text-[12px] text-muted">{a.owner ?? 'Unassigned'}{a.due ? ` · ${a.due}` : ''}</span>
            </li>))}</ul>
        </div>
      ))}
    </aside>
  )
}
