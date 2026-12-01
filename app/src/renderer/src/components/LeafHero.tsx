import { useEffect, useMemo, useState } from 'react'
import type { AiStatus } from '../../../shared/leaf'
import { ConnectAiSheet } from './LeafAiSettings'

/**
 * Leaf's front page: a living scene that follows the time of day (dawn, day, dusk, monsoon night), a peepal leaf
 * swaying on its branch and shedding a raindrop from its drip tip, the person's greeting and counts, which AI writes
 * their notes, and quick ways in. Every motion stops when the computer asks for reduced motion.
 * Also: NoteGlyph / NoteCover, a small generated leaf for each note (shape, colour, veins from the note itself).
 */

const LEAF = 'M50 22 C44 13 30 11 19 17 C7 24 5 40 10 53 C15 67 28 78 38 88 C44 94 48 101 50 113 C52 101 56 94 62 88 C72 78 85 67 90 53 C95 40 93 24 81 17 C70 11 56 13 50 22 Z'
const VEINS = 'M50 22 C50 48 50 80 50 108 M50 32 C42 28 30 27 20 31 M50 32 C58 28 70 27 80 31 M50 44 C41 41 28 42 17 47 M50 44 C59 41 72 42 83 47 M50 57 C42 55 31 58 22 64 M50 57 C58 55 69 58 78 64 M50 70 C44 69 37 73 31 79 M50 70 C56 69 63 73 69 79'

type Phase = 'dawn' | 'day' | 'dusk' | 'night'
const phaseAt = (h: number): Phase => h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night'
const SKY: Record<Phase, { top: string; bottom: string; far: string; mid: string; near: string; sun: string; ink: string; sub: string; leaf: string; vein: string }> = {
  dawn: { top: '#F2C99A', bottom: '#F7EBD3', far: '#B9C7A4', mid: '#7FA07D', near: '#3F6B4E', sun: '#F7E0B0', ink: '#2B2418', sub: '#5C4A2E', leaf: '#2F6B4F', vein: '#F3EBD8' },
  day: { top: '#DCE7E2', bottom: '#F7F1E3', far: '#C3D3B8', mid: '#8DAE88', near: '#4A7A58', sun: '#FFF6DC', ink: '#2B2418', sub: '#5C4A2E', leaf: '#2F6B4F', vein: '#F3EBD8' },
  dusk: { top: '#C98A64', bottom: '#EBC79B', far: '#9A8E78', mid: '#6F7B5E', near: '#3A4E3C', sun: '#F4C27A', ink: '#241A10', sub: '#4A3420', leaf: '#2A5A42', vein: '#F0DDB8' },
  night: { top: '#0C1411', bottom: '#1B2A22', far: '#22352B', mid: '#1A2A22', near: '#121D17', sun: '#E8E1CF', ink: '#EFE8D6', sub: '#C9C0A8', leaf: '#6FA581', vein: '#121A16' },
}
const GREETING: Record<Phase, string> = { dawn: 'Good morning', day: 'Good afternoon', dusk: 'Good evening', night: 'Good evening' }

/** the animated peepal leaf: the front page's, and anywhere Leaf wants to feel alive */
export function LivingLeaf({ size = 120, fill = '#2F6B4F', vein = '#F3EBD8', drop = '#5E7480' }: { size?: number; fill?: string; vein?: string; drop?: string }) {
  return <svg className="leaf-living" width={size} height={size * 1.24} viewBox="0 0 100 124" aria-hidden="true">
    <g className="leaf-living-sway">
      <path d="M50 22 C50 14 52 8 57 3" stroke={fill} strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d={LEAF} fill={fill} />
      <path d={VEINS} stroke={vein} strokeWidth="1.3" fill="none" strokeLinecap="round" opacity=".9" />
      <path className="leaf-living-drop" d="M50 114.5 C47.8 118 47 119.6 47 120.6 A3 3 0 0 0 53 120.6 C53 119.6 52.2 118 50 114.5 Z" fill={drop} />
    </g>
  </svg>
}

export function LeafHero() {
  const [now, setNow] = useState(() => new Date())
  const [ai, setAi] = useState<AiStatus>()
  const [o, setO] = useState<{ notes: number; openActions: number; onMap: number; links: number; me: string }>()
  const [connect, setConnect] = useState(false)
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000)
    void window.yogurt.leaf.ai.status().then((s) => {
      setAi(s)
      // a fresh install: offer to connect an AI once per launch, so the first summary doesn't fail
      try { if (!s.ready && sessionStorage.getItem('leaf-connect-offered') !== '1') { sessionStorage.setItem('leaf-connect-offered', '1'); setConnect(true) } } catch { /* private storage: the banner still shows */ }
    })
    void window.yogurt.leaf.overview().then(setO)
    return () => clearInterval(t)
  }, [])
  const phase = phaseAt(now.getHours())
  const c = SKY[phase]
  const first = (o?.me ?? '').split(' ')[0]
  const rain = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ x: (i * 53) % 1000, d: 1.1 + ((i * 7) % 9) / 10, delay: ((i * 13) % 20) / 10 })), [])
  const flies = useMemo(() => Array.from({ length: 9 }, (_, i) => ({ x: 120 + ((i * 97) % 640), y: 120 + ((i * 41) % 60), delay: (i % 5) * 0.7 })), [])
  const providerName = ai?.providers.find((p) => p.id === ai.provider)?.label
  return <section data-testid="leaf-hero" data-phase={phase} className="leaf-hero" aria-label="Welcome">
    <svg className="leaf-hero-scene" viewBox="0 0 1000 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="leaf-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c.top} /><stop offset="1" stopColor={c.bottom} /></linearGradient></defs>
      <rect width="1000" height="220" fill="url(#leaf-sky)" />
      <circle cx="820" cy={phase === 'night' ? 52 : phase === 'dawn' || phase === 'dusk' ? 120 : 60} r={phase === 'night' ? 16 : 28} fill={c.sun} opacity={phase === 'night' ? 0.9 : 0.85} />
      {phase === 'night' && [[90, 30], [240, 52], [400, 24], [560, 60], [680, 28], [930, 46]].map(([x, y]) => <circle key={x} className="leaf-star" cx={x} cy={y} r="1.3" fill="#E8E1CF" />)}
      <path d="M0 150 C120 120 220 130 330 142 C460 156 560 118 690 126 C820 134 900 118 1000 128 L1000 220 L0 220 Z" fill={c.far} />
      <path d="M0 172 C140 150 260 168 380 160 C520 150 600 176 740 166 C860 158 940 170 1000 164 L1000 220 L0 220 Z" fill={c.mid} />
      <path d="M0 196 C160 182 300 200 460 192 C620 184 760 204 1000 190 L1000 220 L0 220 Z" fill={c.near} />
      <g className="leaf-rain">{rain.map((r, i) => <line key={i} x1={r.x} y1="-20" x2={r.x - 8} y2="6" stroke={phase === 'night' ? '#A0B8C4' : '#5E7480'} strokeWidth="1" opacity=".35" style={{ animationDuration: `${r.d}s`, animationDelay: `${r.delay}s` }} />)}</g>
      {phase === 'night' && flies.map((f, i) => <circle key={i} className="leaf-firefly" cx={f.x} cy={f.y} r="2" fill="#E9D3A1" style={{ animationDelay: `${f.delay}s` }} />)}
      <path d="M1000 0 C930 18 880 26 812 30" stroke={phase === 'night' ? '#2A3A30' : '#5A4630'} strokeWidth="5" fill="none" strokeLinecap="round" />
    </svg>
    <div className="leaf-hero-branch"><LivingLeaf size={96} fill={c.leaf} vein={c.vein} drop={phase === 'night' ? '#A0B8C4' : '#5E7480'} /></div>
    <div className="leaf-hero-copy" style={{ color: c.ink }}>
      <h2 className="leaf-hero-title">{GREETING[phase]}{first ? `, ${first}` : ''}</h2>
      <p className="leaf-hero-sub" style={{ color: c.sub }}>{o ? `${o.notes} ${o.notes === 1 ? 'note' : 'notes'} · ${o.openActions} open ${o.openActions === 1 ? 'action' : 'actions'} · ${o.onMap} on your Map` : ' '}</p>
      <div className="leaf-hero-actions">
        {ai && (ai.ready
          ? <button type="button" data-testid="leaf-hero-ai" className="leaf-hero-pill" onClick={() => window.yogurt.nav.go('/settings')}><span aria-hidden="true" className="leaf-hero-dot" />Notes by {providerName} · {ai.model}</button>
          : <button type="button" data-testid="leaf-hero-connect" className="leaf-hero-pill leaf-hero-pill-warn" onClick={() => setConnect(true)}>Connect an AI to get summaries</button>)}
        <button type="button" className="leaf-hero-link" onClick={() => window.yogurt.nav.go('/map')}>Open your Map</button>
        <button type="button" className="leaf-hero-link" onClick={() => window.yogurt.nav.go('/chat')}>Ask your notes</button>
      </div>
    </div>
    {connect && <ConnectAiSheet onClose={() => { setConnect(false); void window.yogurt.leaf.ai.status().then(setAi) }} />}
  </section>
}

// ---- a generated leaf for each note ----------------------------------------------------------------------------

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
/** four Indian leaves: peepal, mango, banyan, neem */
const SHAPES = [
  LEAF,
  'M50 6 C66 24 72 48 70 72 C68 96 58 110 50 118 C42 110 32 96 30 72 C28 48 34 24 50 6 Z',
  'M50 10 C74 12 86 36 86 62 C86 92 68 114 50 116 C32 114 14 92 14 62 C14 36 26 12 50 10 Z',
  'M50 6 L56 16 L60 14 L62 28 L67 27 L67 42 L72 43 L69 58 L73 61 L67 74 L69 79 L60 90 L60 96 L50 116 L40 96 L40 90 L31 79 L33 74 L27 61 L31 58 L28 43 L33 42 L33 27 L38 28 L40 14 L44 16 Z',
]

export function NoteGlyph({ seed, size = 28 }: { seed: string; size?: number }) {
  const h = hash(seed)
  const shape = SHAPES[h % SHAPES.length]
  const hue = [148, 138, 120, 96, 42][(h >>> 3) % 5]
  const tilt = ((h >>> 7) % 41) - 20
  const veins = 3 + ((h >>> 11) % 4)
  const fill = `hsl(${hue} ${hue === 42 ? 55 : 38}% ${hue === 42 ? 52 : 34}%)`
  return <svg width={size} height={size} viewBox="-10 -6 120 132" aria-hidden="true" className="leaf-glyph">
    <g transform={`rotate(${tilt} 50 62)`}>
      <path d={shape} fill={fill} />
      <path d={`M50 14 L50 110 ${Array.from({ length: veins }, (_, i) => { const y = 30 + i * (70 / veins); return `M50 ${y} L${26 + i * 2} ${y - 9} M50 ${y} L${74 - i * 2} ${y - 9}` }).join(' ')}`} stroke="rgba(247,241,227,.85)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </g>
  </svg>
}

/** a wide cover for a note: its leaf, scattered and drifting, in its colour */
export function NoteCover({ seed, title }: { seed: string; title: string }) {
  const h = hash(seed)
  const leaves = Array.from({ length: 7 }, (_, i) => ({ x: 6 + ((h >>> i) % 88), y: 10 + ((h >>> (i + 5)) % 50), s: 22 + ((h >>> (i + 9)) % 26), k: `${seed}:${i}` }))
  return <div data-testid="leaf-note-cover" className="leaf-note-cover" aria-label={`Cover for ${title}`} role="img">
    {leaves.map((l) => <span key={l.k} className="leaf-note-cover-leaf" style={{ left: `${l.x}%`, top: `${l.y}%` }}><NoteGlyph seed={l.k} size={l.s} /></span>)}
    <span className="leaf-note-cover-main"><NoteGlyph seed={seed} size={54} /></span>
  </div>
}
