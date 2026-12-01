import { ipcMain } from 'electron'
import { SUMMARY_STYLES, type SummaryStyle } from '../notes/enhance'
import type { AiStatus, LeafResult, MapState } from '../../shared/leaf'
import type { NotesModel } from '../notes/model'
import type { Queue } from '../notes/queue'
import { loadSettings, updateSettings } from '../settings'
import type { Store } from '../store'
import { GeminiCapError } from '../gemini'
import { failKind, label, PROVIDERS, type AiProvider } from '../ai/providers'
import { aiRoute, baseUrlOf, keyHint, modelFor, provider, readKey, saveKey, testProvider } from '../leafAi'
import { buildLinks, fakeFlow, runFlow, type NoteNode } from './connections'
import { cacheKey, fakeFeature, numberLines, runFeature, type FeatureRequest, type FeatureResult, type NotesLanguage, type Topics, type Zoom, type Actions } from './features'
import { carryOver, LeafStore } from './store'

/**
 * Leaf's IPC: the features on one note, the Map, and the AI settings. Every model call goes through the notes queue
 * (one job at a time, recording first), and every answer is checked by features.ts / connections.ts before it is kept.
 */

const LANGS: NotesLanguage[] = ['en', 'hi', 'hinglish']
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,80}$/.test(v)
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)

export function hookLeaf(o: {
  store: Store
  model: NotesModel
  queue: Queue
  settingsFile: string
  fake: boolean
  /** the local embedding model: topic names that mean the same thing link on the Map */
  embed?: (text: string) => Promise<ArrayLike<number> | undefined>
  shared: () => { url: string; token: string } | undefined
  me: () => string
}) {
  const leaf = new LeafStore(o.store.db)
  const language = (): NotesLanguage => { const l = loadSettings(o.settingsFile).notesLanguage; return LANGS.includes(l as NotesLanguage) ? l as NotesLanguage : 'en' }

  /** one feature on one note: from the cache when nothing changed, else one queued model call, checked */
  async function feature(meetingId: string, req: FeatureRequest, fresh = false): Promise<LeafResult<FeatureResult>> {
    const m = o.store.meeting(meetingId)
    if (!m) return { ok: false, error: 'That note is gone' }
    const segments = o.store.segments(meetingId)
    if (!numberLines(segments).length) return { ok: false, error: 'This note has no transcript yet' }
    const key = cacheKey(req, numberLines(segments), language())
    if (!fresh) { const hit = leaf.artifact(meetingId, key); if (hit) return { ok: true, value: hit, cached: true } }
    try {
      let value: FeatureResult | undefined
      if (o.fake) value = fakeFeature(req, segments, m.attendees)
      else await o.queue.enqueue(async (signal) => {
        value = await runFeature(await o.model.llm(signal), req, segments, { title: m.title, attendees: m.attendees, language: language() })
      }, 'chat', meetingId)
      if (!value) return { ok: false, error: 'Stopped' }
      leaf.saveArtifact(meetingId, key, value)
      // the latest of each, under a fixed key, for the Map and carry-over
      if (req.feature === 'topics' || req.feature === 'zoom') leaf.saveArtifact(meetingId, `${req.feature}:latest`, value)
      if (req.feature === 'actions') leaf.replaceActions(meetingId, (value as Actions).items)
      return { ok: true, value }
    } catch (e) {
      console.warn('LEAF', `${req.feature} failed`, errorText(e))
      return { ok: false, error: errorText(e), cap: e instanceof GeminiCapError, kind: failKind(e) }
    }
  }

  // ---- the Map ----
  const vectors = new Map<string, ArrayLike<number> | undefined>()
  async function similarity(names: string[]): Promise<((a: string, b: string) => number) | undefined> {
    if (!o.embed) return undefined
    try {
      for (const n of names) if (!vectors.has(n)) vectors.set(n, await o.embed(n))
    } catch (e) { console.warn('LEAF', 'topic embeddings unavailable; links use exact names only', errorText(e)); return undefined }
    return (a, b) => {
      const x = vectors.get(a), y = vectors.get(b)
      if (!x || !y || x.length !== y.length) return 0
      let dot = 0, nx = 0, ny = 0
      for (let i = 0; i < x.length; i++) { dot += x[i] * y[i]; nx += x[i] ** 2; ny += y[i] ** 2 }
      return nx && ny ? dot / Math.sqrt(nx * ny) : 0
    }
  }
  const node = (meetingId: string): NoteNode | undefined => {
    const m = o.store.meeting(meetingId)
    if (!m) return undefined
    const lines = numberLines(o.store.segments(meetingId))
    const me = o.me()
    const people = [...new Set([...m.attendees.map((a) => a.name), ...lines.map((l) => l.who)].filter((p) => p && !/^(you|them|audio)$/i.test(p) && p !== me))]
    return { meetingId, title: m.title || 'Untitled', startedAt: m.startedAt, people, topics: leaf.artifact<Topics>(meetingId, 'topics:latest')?.topics ?? [], zoom: leaf.artifact<Zoom>(meetingId, 'zoom:latest'), lineCount: lines.length }
  }
  async function mapState(): Promise<MapState> {
    const placed = new Map(leaf.cards().map((c) => [c.meetingId, c]))
    const recent = o.store.meetings({ limit: 200 })
    const ids = [...new Set([...placed.keys(), ...recent.map((m) => m.id)])]
    const nodes = ids.map(node).filter((n): n is NoteNode => !!n)
    const onMap = nodes.filter((n) => placed.has(n.meetingId))
    const manual = leaf.links()
    const similar = await similarity(onMap.flatMap((n) => n.topics.map((t) => t.name)))
    const drawn = new Set(manual.map((l) => [l.a, l.b].sort().join('|')))
    const suggested = buildLinks(onMap, { similar }).filter((l) => l.kind !== 'manual' && !drawn.has([l.a, l.b].sort().join('|')))
    return {
      cards: nodes.map((n) => ({ meetingId: n.meetingId, title: n.title, startedAt: n.startedAt, x: placed.get(n.meetingId)?.x ?? null, y: placed.get(n.meetingId)?.y ?? null, topics: n.topics.map((t) => t.name), people: n.people })),
      links: manual, suggested,
      flows: leaf.flows() as MapState['flows'],
    }
  }
  async function flow(meetingIds: string[], focus?: string) {
    const ids = [...new Set(meetingIds.filter(isId))].slice(0, 12)
    // each note's topics and summary first (cached after the first time), then the story across them
    for (const id of ids) {
      for (const req of [{ feature: 'topics' }, { feature: 'zoom' }] as FeatureRequest[]) {
        if (leaf.artifact(id, `${req.feature}:latest`)) continue
        const r = await feature(id, req)
        if (!r.ok && r.cap) return r
      }
    }
    const nodes = ids.map(node).filter((n): n is NoteNode => !!n && n.lineCount > 0)
    if (nodes.length < 2) return { ok: false as const, error: 'Pick at least two notes that have transcripts' }
    const links = buildLinks(nodes, { similar: await similarity(nodes.flatMap((n) => n.topics.map((t) => t.name))), manual: leaf.links() })
    try {
      let value = o.fake ? fakeFlow(nodes, links) : undefined
      if (!value) await o.queue.enqueue(async (signal) => { value = await runFlow(await o.model.llm(signal), nodes, links, language(), focus) }, 'chat')
      if (!value) return { ok: false as const, error: 'Stopped' }
      leaf.saveFlow(ids, focus, value)
      return { ok: true as const, value }
    } catch (e) { return { ok: false as const, error: errorText(e), cap: e instanceof GeminiCapError, kind: failKind(e) } }
  }

  // ---- AI settings ----
  const status = (): AiStatus => {
    const s = loadSettings(o.settingsFile)
    const r = aiRoute(o.settingsFile, o.shared)
    const p = provider(o.settingsFile)
    return {
      provider: p,
      providers: PROVIDERS.map((id) => ({ id, label: label(id), keyHint: keyHint(readKey(o.settingsFile, id)), model: modelFor(s, id) })),
      baseUrl: baseUrlOf(s),
      model: modelFor(s, p),
      // demo mode writes with its own stand-in model, so it counts as connected
      ready: o.fake || r.kind !== 'none',
      language: language(), signedIn: !!o.shared(),
      style: s.summaryStyle ?? 'meeting',
      ...(r.kind === 'none' && !o.fake ? { problem: r.reason } : {}),
    }
  }
  const isProv = (v: unknown): v is AiProvider => PROVIDERS.includes(v as AiProvider)

  ipcMain.handle('leaf:feature', (_e, id: unknown, req: unknown, opts: unknown) => isId(id) && req && typeof req === 'object' ? feature(id, req as FeatureRequest, !!(opts as { fresh?: boolean } | undefined)?.fresh) : { ok: false, error: 'Bad request' })
  ipcMain.handle('leaf:actions', (_e, id: unknown) => isId(id) ? leaf.actions(id) : [])
  ipcMain.handle('leaf:action-done', (_e, id: unknown, done: unknown) => { if (Number.isInteger(id)) leaf.setDone(Number(id), !!done) })
  ipcMain.handle('leaf:carry-over', (_e, id: unknown) => { const m = isId(id) ? o.store.meeting(id) : undefined; return m ? carryOver(m, leaf.openByMeeting(), (x) => o.store.meeting(x), o.me()) : [] })
  ipcMain.handle('leaf:map', () => mapState())
  /** the front page's counts: notes, open action items, notes on the Map */
  ipcMain.handle('leaf:overview', () => {
    const notes = (o.store.db.prepare('SELECT count(*) AS n FROM meetings WHERE trashed_at IS NULL').get() as { n: number }).n
    const open = [...leaf.openByMeeting().values()].reduce((n, xs) => n + xs.length, 0)
    return { notes, openActions: open, onMap: leaf.cards().length, links: leaf.links().length, me: o.me() }
  })
  ipcMain.handle('leaf:place-card', async (_e, id: unknown, x: unknown, y: unknown) => {
    if (!isId(id)) return
    const first = !leaf.cards().some((c) => c.meetingId === id)
    leaf.placeCard(id, Number(x), Number(y))
    // a note new on the map gets its topics in the background, so suggested links appear
    if (first && !leaf.artifact(id, 'topics:latest')) void feature(id, { feature: 'topics' })
  })
  ipcMain.handle('leaf:remove-card', (_e, id: unknown) => { if (isId(id)) leaf.removeCard(id) })
  ipcMain.handle('leaf:link', (_e, a: unknown, b: unknown, label: unknown) => { if (isId(a) && isId(b)) leaf.link(a, b, typeof label === 'string' ? label : '') })
  ipcMain.handle('leaf:unlink', (_e, a: unknown, b: unknown) => { if (isId(a) && isId(b)) leaf.unlink(a, b) })
  ipcMain.handle('leaf:flow', (_e, ids: unknown, focus: unknown) => Array.isArray(ids) ? flow(ids, typeof focus === 'string' && focus.trim() ? focus.trim() : undefined) : { ok: false, error: 'Bad request' })
  ipcMain.handle('leaf:ai-status', () => status())
  ipcMain.handle('leaf:ai-set-key', (_e, p: unknown, key: unknown) => {
    if (!isProv(p)) return { ok: false, error: 'Unknown AI' }
    try { saveKey(o.settingsFile, p, typeof key === 'string' ? key : null); return { ok: true, value: status() } } catch (e) { return { ok: false, error: errorText(e) } }
  })
  ipcMain.handle('leaf:ai-set-provider', (_e, p: unknown) => { if (isProv(p)) updateSettings(o.settingsFile, { aiProvider: p, aiMode: undefined }); return status() })
  ipcMain.handle('leaf:ai-set-model', (_e, p: unknown, model: unknown) => {
    if (isProv(p) && typeof model === 'string') updateSettings(o.settingsFile, { aiModels: { ...loadSettings(o.settingsFile).aiModels, [p]: model.trim().slice(0, 120) } })
    return status()
  })
  ipcMain.handle('leaf:ai-set-base-url', (_e, url: unknown) => {
    if (typeof url === 'string' && (!url.trim() || /^https?:\/\/[^\s]+$/i.test(url.trim()))) updateSettings(o.settingsFile, { openaiBaseUrl: url.trim() || undefined })
    return status()
  })
  /** checks a key (pasted, or the saved one) and lists the models it can use */
  ipcMain.handle('leaf:ai-test', async (_e, p: unknown, key: unknown, url: unknown) => {
    if (!isProv(p)) return { ok: false, error: 'Unknown AI' }
    const k = typeof key === 'string' && key.trim() ? key.trim() : readKey(o.settingsFile, p)
    return testProvider(p, k, typeof url === 'string' ? url : baseUrlOf(loadSettings(o.settingsFile)))
  })
  ipcMain.handle('leaf:ai-set-style', (_e, st: unknown) => { if (SUMMARY_STYLES.includes(st as SummaryStyle)) updateSettings(o.settingsFile, { summaryStyle: st as SummaryStyle }); return status() })
  ipcMain.handle('leaf:ai-set-language', (_e, l: unknown) => { if (LANGS.includes(l as NotesLanguage)) updateSettings(o.settingsFile, { notesLanguage: l as NotesLanguage }); return status() })

  return { leaf }
}
