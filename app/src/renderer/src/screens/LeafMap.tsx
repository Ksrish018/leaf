import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { NoteGlyph } from '../components/LeafHero'
import { addEdge, Background, Controls, Handle, MiniMap, Position, ReactFlow, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Connection, type Edge, type Node, type NodeProps, type OnSelectionChangeParams } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { Flow, MapCard, MapState } from '../../../shared/leaf'

/**
 * The Map (PRD R16): notes as cards you drag around, links you draw by dragging from one card to another, links Leaf
 * suggests (shared people or topics, dashed: click to keep), and "Make sense of this" for the cards you select.
 * Plain styling for now; the nature / manuscript design pass comes last (C7b).
 */

type CardData = { card: MapCard; open: (id: string) => void }
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

function NoteCard({ data, selected }: NodeProps<Node<CardData>>) {
  const { card, open } = data
  return (
    <div data-testid="leaf-map-card" className={`leaf-map-card w-[220px] rounded-xl border bg-float p-3 text-[13px] shadow-[var(--shadow)] ${selected ? 'border-fg' : 'border-line'}`}>
      <Handle type="target" position={Position.Left} />
      <NoteGlyph seed={card.meetingId} size={30} />
      <div className="text-[11px] text-muted">{day(card.startedAt)}</div>
      <button type="button" className="nodrag mt-0.5 block text-start font-medium hover:underline" onClick={() => open(card.meetingId)}>{card.title}</button>
      {card.topics.length > 0
        ? <div className="mt-2 flex flex-wrap gap-1">{card.topics.slice(0, 5).map((t) => <span key={t} className="rounded-full border border-line px-1.5 text-[11px]">{t}</span>)}</div>
        : <div className="mt-2 text-[11px] text-muted">Finding topics…</div>}
      <Handle type="source" position={Position.Right} />
    </div>
  )
}
const nodeTypes = { note: NoteCard }

export function LeafMap({ go }: { go: (route: string) => void }) {
  return <ReactFlowProvider><MapInner go={go} /></ReactFlowProvider>
}

function MapInner({ go }: { go: (route: string) => void }) {
  const [state, setState] = useState<MapState>()
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<CardData>>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  const [selected, setSelected] = useState<string[]>([])
  const [focus, setFocus] = useState('')
  const [flow, setFlow] = useState<{ loading: boolean; value?: Flow; error?: string; ids?: string[] }>({ loading: false })
  const [filter, setFilter] = useState('')
  const rf = useReactFlow()
  // the parent's go can change every render: kept in a ref so loading never loops (React error 185)
  const goRef = useRef(go)
  goRef.current = go
  const open = useCallback((id: string) => goRef.current(`/note/${id}`), [])
  // React Flow calls this on every selection change; it must be stable, and only a real change updates state
  const onSelectionChange = useCallback(({ nodes: ns }: OnSelectionChangeParams) => {
    const ids = ns.map((n) => n.id)
    setSelected((prev) => prev.length === ids.length && prev.every((x, i) => x === ids[i]) ? prev : ids)
  }, [])

  const load = useCallback(async () => {
    const s = await window.yogurt.leaf.map()
    setState(s)
    setNodes((prev) => {
      const sel = new Set(prev.filter((n) => n.selected).map((n) => n.id))
      return s.cards.filter((c) => c.x !== null).map((c) => ({ id: c.meetingId, type: 'note', position: { x: c.x!, y: c.y! }, data: { card: c, open }, selected: sel.has(c.meetingId) }))
    })
    setEdges([
      ...s.links.map((l): Edge => ({ id: `m:${l.a}|${l.b}`, source: l.a, target: l.b, label: l.label || undefined, data: { manual: true }, style: { strokeWidth: 2 } })),
      ...s.suggested.map((l): Edge => ({ id: `s:${l.a}|${l.b}|${l.kind}`, source: l.a, target: l.b, label: `${l.kind === 'people' ? '👤' : '#'} ${l.label}`, data: { suggested: true, label: l.label }, animated: true, style: { strokeDasharray: '6 4', opacity: 0.6 }, deletable: false })),
    ])
  }, [open, setNodes, setEdges])
  useEffect(() => { void load() }, [load])
  // topics arrive in the background after a card is placed: look again a few times so suggested links appear
  useEffect(() => {
    if (!state?.cards.some((c) => c.x !== null && !c.topics.length)) return
    const t = setTimeout(() => void load(), 4000)
    return () => clearTimeout(t)
  }, [state, load])

  const place = async (id: string, x: number, y: number) => { await window.yogurt.leaf.placeCard(id, x, y); await load() }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    const id = e.dataTransfer.getData('application/leaf-note')
    if (!id) return
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
    void place(id, p.x - 110, p.y - 30)
  }
  const onConnect = (c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return
    setEdges((es) => addEdge({ ...c, style: { strokeWidth: 2 } }, es))
    void window.yogurt.leaf.link(c.source, c.target).then(load)
  }

  const off = (state?.cards ?? []).filter((c) => c.x === null && (!filter || c.title.toLowerCase().includes(filter.toLowerCase())))
  const onMapCount = nodes.length
  const pick = selected.length >= 2 ? selected : []
  const titleOf = useMemo(() => new Map((state?.cards ?? []).map((c) => [c.meetingId, c.title])), [state])

  const makeSense = async () => {
    const ids = pick.length ? pick : nodes.map((n) => n.id)
    setFlow({ loading: true, ids })
    const r = await window.yogurt.leaf.flow(ids, focus)
    setFlow(r.ok ? { loading: false, value: r.value, ids } : { loading: false, error: r.error, ids })
    void load()
  }

  return (
    <div data-testid="leaf-map" className="leaf-map flex h-full min-h-0">
      <aside className="w-[240px] shrink-0 overflow-auto border-e border-line p-3">
        <h2 className="text-[15px] font-medium">Notes</h2>
        <p className="mt-1 text-[12px] text-muted">Drag a note onto the map. Drag from one card's right dot to another card to link them.</p>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter notes" className="mt-3 w-full rounded-lg border border-line bg-transparent px-2 py-1 text-[13px]" />
        <ul className="mt-2 space-y-1">{off.slice(0, 100).map((c) => (
          <li key={c.meetingId} draggable data-testid="leaf-map-note" onDragStart={(e) => { e.dataTransfer.setData('application/leaf-note', c.meetingId); e.dataTransfer.effectAllowed = 'move' }}
            className="flex cursor-grab items-center justify-between gap-2 rounded-lg border border-line px-2 py-1.5 text-[13px]">
            <span className="min-w-0 truncate">{c.title}<span className="ms-1 text-[11px] text-muted">{day(c.startedAt)}</span></span>
            {/* the keyboard way in: no drag needed */}
            <button type="button" className="ghost-btn text-[11px]" aria-label={`Add ${c.title} to the map`} onClick={() => { const v = rf.getViewport(); void place(c.meetingId, (-v.x + 80 + onMapCount * 40) / v.zoom, (-v.y + 80 + onMapCount * 30) / v.zoom) }}>Add</button>
          </li>))}</ul>
      </aside>

      <div className="relative min-w-0 flex-1" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }} onDrop={onDrop}>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
          onNodeDragStop={(_e, n) => void window.yogurt.leaf.placeCard(n.id, n.position.x, n.position.y)}
          onSelectionChange={onSelectionChange}
          onEdgeClick={(_e, edge) => { const d = edge.data as { suggested?: boolean; label?: string } | undefined; if (d?.suggested) void window.yogurt.leaf.link(edge.source, edge.target, d.label).then(load) }}
          onEdgesDelete={(es) => { for (const e of es) if ((e.data as { manual?: boolean } | undefined)?.manual) void window.yogurt.leaf.unlink(e.source, e.target) }}
          onNodesDelete={(ns) => { for (const n of ns) void window.yogurt.leaf.removeCard(n.id).then(load) }}
          fitView fitViewOptions={{ maxZoom: 1, padding: 0.3 }} minZoom={0.2} deleteKeyCode={['Backspace', 'Delete']} multiSelectionKeyCode={['Shift', 'Control', 'Meta']} proOptions={{ hideAttribution: false }}>
          <Background gap={24} />
          <Controls />
          <MiniMap pannable zoomable />
        </ReactFlow>
        {onMapCount === 0 && <div className="pointer-events-none absolute inset-0 grid place-items-center text-[14px] text-muted">Drag notes here to start your map.</div>}
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-line bg-float p-2 shadow-[var(--shadow)]">
          <input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Focus (optional): “pricing”, “Q3 plan”" aria-label="Focus the summary on" className="w-[220px] rounded-lg border border-line bg-transparent px-2 py-1 text-[13px]" />
          <button data-testid="leaf-make-sense" className="workspace-button primary" disabled={flow.loading || (pick.length < 2 && onMapCount < 2)} onClick={() => void makeSense()}>
            {flow.loading ? 'Connecting…' : pick.length >= 2 ? `Make sense of these ${pick.length}` : 'Make sense of the map'}
          </button>
        </div>
        <p className="absolute left-3 top-3 text-[11px] text-muted">Dashed lines are suggestions: click one to keep it. Select a line you drew and press Delete to remove it. Shift-click cards to select several.</p>
      </div>

      {(flow.loading || flow.value || flow.error) && (
        <aside data-testid="leaf-flow" className="w-[340px] shrink-0 overflow-auto border-s border-line p-4" aria-live="polite">
          <div className="flex items-center justify-between"><h2 className="text-[15px] font-medium">How these connect</h2><button className="ghost-btn" aria-label="Close" onClick={() => setFlow({ loading: false })}>×</button></div>
          {flow.loading && <p className="mt-3 text-[13px] text-muted">Reading {flow.ids?.length} notes…</p>}
          {flow.error && <p role="alert" className="mt-3 text-[13px]">{flow.error}</p>}
          {flow.value && <>
            <p className="mt-3 text-[14px] leading-relaxed">{flow.value.summary}</p>
            <ol className="mt-4 space-y-3 border-s border-line ps-4">{flow.value.steps.map((s, i) => (
              <li key={i} className="text-[14px]">{s.text}
                <span className="ms-1 inline-flex flex-wrap gap-1">{s.cites.map((c) => (
                  <button key={`${c.meetingId}:${c.line}`} type="button" className="rounded border border-line px-1 text-[11px] text-muted hover:text-ink" title={`Open “${titleOf.get(c.meetingId)}”, line ${c.line}`} onClick={() => open(c.meetingId)}>
                    {(titleOf.get(c.meetingId) ?? 'note').slice(0, 18)} · {c.line}
                  </button>))}</span>
              </li>))}</ol>
            {flow.value.links.length > 0 && <><h3 className="mt-5 text-[13px] font-medium">Links</h3><ul className="mt-1 space-y-1.5 text-[13px]">{flow.value.links.map((l, i) => <li key={i}><b>{titleOf.get(l.a)}</b> ↔ <b>{titleOf.get(l.b)}</b>: {l.why}</li>)}</ul></>}
            {flow.value.dropped > 0 && <p className="mt-3 text-[12px] text-muted">{flow.value.dropped} steps left out: their sources weren't found in the notes.</p>}
          </>}
        </aside>
      )}
    </div>
  )
}
