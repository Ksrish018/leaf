import type { DatabaseSync } from 'node:sqlite'
import type { ActionItem, FeatureResult } from './features'
import type { Meeting, Person } from '../store'
import { norm } from './features'

/**
 * Leaf's own tables, next to Leaf's in the same local database:
 * - leaf_artifacts: a feature's checked answer, by cache key (same transcript + request + prompt version = reuse)
 * - leaf_actions: action items, open until ticked, carried over to the next related meeting (R15)
 */

export type StoredAction = ActionItem & { id: number; meetingId: string; done: boolean }
export type CarryOver = { meetingId: string; title: string; startedAt: number; items: StoredAction[] }

type Db = Pick<DatabaseSync, 'exec' | 'prepare'>

export class LeafStore {
  constructor(private db: Db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS leaf_artifacts (meeting_id TEXT NOT NULL, key TEXT NOT NULL, json TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (meeting_id, key));
      CREATE TABLE IF NOT EXISTS leaf_actions (id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id TEXT NOT NULL, task TEXT NOT NULL, owner TEXT, due TEXT, quote TEXT NOT NULL, sources TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS leaf_actions_meeting ON leaf_actions(meeting_id);
      CREATE TABLE IF NOT EXISTS leaf_map_cards (meeting_id TEXT PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS leaf_links (a TEXT NOT NULL, b TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, PRIMARY KEY (a, b));
      CREATE TABLE IF NOT EXISTS leaf_flows (id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_ids TEXT NOT NULL, focus TEXT, json TEXT NOT NULL, created_at INTEGER NOT NULL);
    `)
  }

  // ---- the Map (R16): where each card sits, the links the person drew, flow summaries kept ----
  cards(): Array<{ meetingId: string; x: number; y: number }> {
    return (this.db.prepare('SELECT meeting_id, x, y FROM leaf_map_cards').all() as Row[]).map((r) => ({ meetingId: String(r.meeting_id), x: Number(r.x), y: Number(r.y) }))
  }
  placeCard(meetingId: string, x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    this.db.prepare('INSERT OR REPLACE INTO leaf_map_cards (meeting_id, x, y) VALUES (?, ?, ?)').run(meetingId, x, y)
  }
  removeCard(meetingId: string) {
    this.db.prepare('DELETE FROM leaf_map_cards WHERE meeting_id = ?').run(meetingId)
    this.db.prepare('DELETE FROM leaf_links WHERE a = ? OR b = ?').run(meetingId, meetingId)
  }
  links(): Array<{ a: string; b: string; label: string }> {
    return (this.db.prepare('SELECT a, b, label FROM leaf_links ORDER BY created_at').all() as Row[]).map((r) => ({ a: String(r.a), b: String(r.b), label: String(r.label) }))
  }
  link(a: string, b: string, label = '') {
    if (a === b) return
    const [x, y] = [a, b].sort()
    this.db.prepare('INSERT OR REPLACE INTO leaf_links (a, b, label, created_at) VALUES (?, ?, ?, ?)').run(x, y, label.slice(0, 120), Date.now())
  }
  unlink(a: string, b: string) {
    const [x, y] = [a, b].sort()
    this.db.prepare('DELETE FROM leaf_links WHERE a = ? AND b = ?').run(x, y)
  }
  saveFlow(meetingIds: string[], focus: string | undefined, flow: unknown): number {
    const r = this.db.prepare('INSERT INTO leaf_flows (meeting_ids, focus, json, created_at) VALUES (?, ?, ?, ?)').run(JSON.stringify([...meetingIds].sort()), focus ?? null, JSON.stringify(flow), Date.now())
    return Number(r.lastInsertRowid)
  }
  flows(): Array<{ id: number; meetingIds: string[]; focus: string | null; flow: unknown; createdAt: number }> {
    return (this.db.prepare('SELECT * FROM leaf_flows ORDER BY created_at DESC LIMIT 50').all() as Row[]).map((r) => ({ id: Number(r.id), meetingIds: JSON.parse(String(r.meeting_ids)), focus: r.focus == null ? null : String(r.focus), flow: JSON.parse(String(r.json)), createdAt: Number(r.created_at) }))
  }

  artifact<T extends FeatureResult>(meetingId: string, key: string): T | undefined {
    const r = this.db.prepare('SELECT json FROM leaf_artifacts WHERE meeting_id = ? AND key = ?').get(meetingId, key) as { json: string } | undefined
    return r ? JSON.parse(r.json) as T : undefined
  }
  saveArtifact(meetingId: string, key: string, value: FeatureResult) {
    this.db.prepare('INSERT OR REPLACE INTO leaf_artifacts (meeting_id, key, json, created_at) VALUES (?, ?, ?, ?)').run(meetingId, key, JSON.stringify(value), Date.now())
  }

  /** a meeting's items, replaced by a fresh extraction; items already ticked stay ticked when the same task comes back */
  replaceActions(meetingId: string, items: ActionItem[]) {
    const ticked = new Set((this.db.prepare('SELECT task FROM leaf_actions WHERE meeting_id = ? AND done = 1').all(meetingId) as Array<{ task: string }>).map((r) => norm(r.task)))
    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM leaf_actions WHERE meeting_id = ?').run(meetingId)
      const ins = this.db.prepare('INSERT INTO leaf_actions (meeting_id, task, owner, due, quote, sources, done, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      for (const i of items) ins.run(meetingId, i.task, i.owner, i.due, i.quote, JSON.stringify(i.sources), ticked.has(norm(i.task)) ? 1 : 0, Date.now())
      this.db.exec('COMMIT')
    } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }
  actions(meetingId: string): StoredAction[] {
    return (this.db.prepare('SELECT * FROM leaf_actions WHERE meeting_id = ? ORDER BY id').all(meetingId) as Row[]).map(toAction)
  }
  setDone(id: number, done: boolean) { this.db.prepare('UPDATE leaf_actions SET done = ? WHERE id = ?').run(done ? 1 : 0, id) }
  /** meetings with open items, newest first */
  openByMeeting(): Map<string, StoredAction[]> {
    const m = new Map<string, StoredAction[]>()
    for (const r of this.db.prepare('SELECT * FROM leaf_actions WHERE done = 0 ORDER BY id').all() as Row[]) {
      const a = toAction(r)
      m.set(a.meetingId, [...(m.get(a.meetingId) ?? []), a])
    }
    return m
  }
}

type Row = Record<string, unknown>
const toAction = (r: Row): StoredAction => ({ id: Number(r.id), meetingId: String(r.meeting_id), task: String(r.task), owner: r.owner == null ? null : String(r.owner), due: r.due == null ? null : String(r.due), quote: String(r.quote), sources: JSON.parse(String(r.sources)), done: !!r.done })

// ---- carry-over (R15): code decides, never the model ----------------------------------------------------------------

/** a title without dates, numbers and "weekly/sync" noise, so "Design sync 3 Dec" matches "Design sync 26 Nov" */
export function titleCore(t: string): string {
  return norm(t).replace(/\b(\d+(st|nd|rd|th)?|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\w*\b/g, ' ').replace(/\s+/g, ' ').trim()
}
const personKeys = (people: Person[], me: string) => new Set(people.flatMap((p) => [p.email ? `e:${p.email.toLowerCase()}` : '', p.name && norm(p.name) !== norm(me) ? `n:${norm(p.name)}` : '']).filter(Boolean))

/** related: at least one invitee in common (not counting the recorder), or the same title once dates are taken out */
export function related(a: Pick<Meeting, 'title' | 'attendees'>, b: Pick<Meeting, 'title' | 'attendees'>, me = ''): boolean {
  const ka = personKeys(a.attendees ?? [], me), kb = personKeys(b.attendees ?? [], me)
  for (const k of ka) if (kb.has(k)) return true
  const ta = titleCore(a.title), tb = titleCore(b.title)
  return ta.length >= 4 && ta === tb && !/^(untitled|meeting|call|new note)$/.test(ta)
}

/** open items from earlier related meetings, newest meeting first, at most 3 meetings (K9: never an unrelated one) */
export function carryOver(current: Meeting, open: Map<string, StoredAction[]>, meetingOf: (id: string) => Meeting | undefined, me = ''): CarryOver[] {
  const out: CarryOver[] = []
  for (const [id, items] of open) {
    if (id === current.id) continue
    const m = meetingOf(id)
    if (!m || m.startedAt >= current.startedAt || !related(current, m, me)) continue
    out.push({ meetingId: id, title: m.title, startedAt: m.startedAt, items })
  }
  return out.sort((x, y) => y.startedAt - x.startedAt).slice(0, 3)
}
