import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { buildLinks, checkFlow, fakeFlow, graphMermaid, runFlow, type NoteNode } from '../src/main/leaf/connections'
import { checkResult, numberLines, type Topics } from '../src/main/leaf/features'
import { LeafStore } from '../src/main/leaf/store'

const s = (n: number) => ({ n, segmentId: n, startMs: n * 1000 })
const node = (id: string, day: number, people: string[], topics: Array<[string, number[]]>, lineCount = 20): NoteNode =>
  ({ meetingId: id, title: `Meeting ${id}`, startedAt: Date.UTC(2026, 11, day), people, topics: topics.map(([name, ns]) => ({ name, sources: ns.map(s) })), lineCount })

const A = node('a', 1, ['Priya'], [['pricing deck', [3]], ['venue booking', [5]]])
const B = node('b', 8, ['Priya', 'Arjun'], [['Pricing Deck', [2]], ['hiring', [9]]])
const C = node('c', 15, ['Neha'], [['price sheet', [4]]])

describe('links (R16)', () => {
  it('links shared people and same-name topics, case-insensitive', () => {
    const links = buildLinks([A, B, C])
    expect(links.map((l) => `${l.a}-${l.b}:${l.kind}`).sort()).toEqual(['a-b:people', 'a-b:topic'])
  })
  it('links near-names only above the similarity threshold', () => {
    const similar = (x: string, y: string) => (/pric/i.test(x) && /pric/i.test(y) ? 0.9 : 0.1)
    expect(buildLinks([A, C], { similar }).map((l) => l.label)).toEqual(['pricing deck ≈ price sheet'])
    expect(buildLinks([A, C], { similar: () => 0.5 })).toEqual([])
  })
  it('adds links the person drew, ignoring ones to notes not on the map', () => {
    const links = buildLinks([A, C], { manual: [{ a: 'c', b: 'a', label: 'same project' }, { a: 'a', b: 'zzz' }] })
    expect(links).toEqual([{ a: 'a', b: 'c', kind: 'manual', label: 'same project', strength: 2 }])
  })
  it('draws a graph that never has unquoted labels', () => {
    const m = graphMermaid([{ ...A, title: 'Q3 "plan" [draft]' }, B], buildLinks([A, B]))
    expect(m.startsWith('flowchart LR')).toBe(true)
    expect(m).not.toMatch(/\[draft\]|"plan"/)
  })
})

describe('flow summary (K10)', () => {
  const nodes = [A, B]
  it('keeps steps with real citations and drops invented ones', () => {
    const f = checkFlow({ summary: 'Pricing moved forward.', steps: [
      { text: 'Pricing deck first raised', cites: [{ m: 'M1', line: 3 }] },
      { text: 'Invented step', cites: [{ m: 'M1', line: 99 }, { m: 'M7', line: 2 }] },
      { text: 'Line exists but was never listed', cites: [{ m: 'M2', line: 15 }] },
    ], links: [{ a: 'M1', b: 'M2', why: 'pricing' }, { a: 'M1', b: 'M9', why: 'x' }] }, nodes)
    expect(f.steps.map((x) => x.text)).toEqual(['Pricing deck first raised'])
    expect(f.steps[0].cites).toEqual([{ meetingId: 'a', line: 3 }])
    expect(f.dropped).toBe(2)
    expect(f.links).toEqual([{ a: 'a', b: 'b', why: 'pricing' }])
  })
  it('needs two notes', async () => {
    await expect(runFlow({ chat: async () => '{}' }, [A], [], 'en')).rejects.toThrow(/two notes/)
  })
  it('fake mode cites real topic lines', () => {
    const f = fakeFlow(nodes, buildLinks(nodes))
    expect(checkFlow({ summary: f.summary, steps: f.steps.map((x) => ({ text: x.text, cites: x.cites.map((c) => ({ m: c.meetingId === 'a' ? 'M1' : 'M2', line: c.line })) })) }, nodes).steps).toHaveLength(2)
  })
})

describe('topics and the map store', () => {
  it('drops uncited and duplicate topics', () => {
    const lines = numberLines([{ id: 1, meetingId: 'x', track: 'me', startMs: 0, endMs: 1, text: 'We discussed the pricing deck.', speaker: null }])
    const t = checkResult({ feature: 'topics' }, { topics: [{ name: 'Pricing deck', lines: [1] }, { name: 'pricing deck', lines: [1] }, { name: 'Ghost', lines: [40] }] }, lines, []) as Topics
    expect(t.topics.map((x) => x.name)).toEqual(['Pricing deck'])
  })
  it('keeps card places, links in either direction, and removes a card with its links', () => {
    const leaf = new LeafStore(new DatabaseSync(':memory:'))
    leaf.placeCard('a', 10, 20); leaf.placeCard('b', 300, 20); leaf.placeCard('a', 50, 60)
    leaf.link('b', 'a', 'pricing'); leaf.link('a', 'b', 'pricing again')
    expect(leaf.cards().find((c) => c.meetingId === 'a')).toEqual({ meetingId: 'a', x: 50, y: 60 })
    expect(leaf.links()).toEqual([{ a: 'a', b: 'b', label: 'pricing again' }])
    leaf.removeCard('a')
    expect(leaf.links()).toEqual([])
    expect(leaf.saveFlow(['b', 'a'], undefined, { summary: 'x' })).toBe(1)
    expect(leaf.flows()[0].meetingIds).toEqual(['a', 'b'])
  })
})
