import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ safeStorage: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() } }))
const { notionBlocks, notionId, richText, send, slackText } = await import('../src/main/connectors')

const note = { title: 'Launch plan', date: '1 Dec 2026', summaryMd: '**In short:** Monthly plan at ₹99.\n## Pricing\n- Decided: **₹99** a month\n  - 14-day trial\n## Next steps\n- **Ananya:** onboarding screens, by 10 Jan', actions: [{ task: 'Onboarding screens', owner: 'Ananya', due: '10 Jan', done: false }], transcript: 'You: hi' }

describe('connectors', () => {
  it('turns the summary into Notion blocks, bold kept', () => {
    const b = notionBlocks(note.summaryMd)
    expect(b.map((x) => x.type)).toEqual(['paragraph', 'heading_2', 'bulleted_list_item', 'bulleted_list_item', 'heading_2', 'bulleted_list_item'])
    expect(richText('Decided: **₹99** a month')).toEqual([{ type: 'text', text: { content: 'Decided: ' } }, { type: 'text', text: { content: '₹99' }, annotations: { bold: true } }, { type: 'text', text: { content: ' a month' } }])
  })
  it('splits long text into 2,000-character pieces', () => {
    expect(richText('x'.repeat(4500)).map((r) => r.text.content.length)).toEqual([2000, 2000, 500])
  })
  it('reads a Notion page id from a link', () => {
    expect(notionId('https://www.notion.so/team/Meeting-notes-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d?pvs=4')).toBe('1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d')
    expect(notionId('1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d')).toBe('1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d')
    expect(notionId('not a page')).toBeNull()
  })
  it('formats Slack messages with bold headings and bullets', () => {
    const t = slackText(note)
    expect(t).toContain('*Launch plan* · 1 Dec 2026')
    expect(t).toContain('*Pricing*')
    expect(t).toContain('• Decided: *₹99* a month')
  })
  it('sends to Notion with the token, version and parent, and returns the page link', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = []
    const r = await send('notion', { notion: { token: 'ntn_x', parent: 'p1' } }, note, (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ id: 'pg', url: 'https://notion.so/pg' }), { status: 200 }) }) as typeof fetch)
    expect(r).toEqual({ ok: true, where: 'https://notion.so/pg' })
    const h = calls[0].init.headers as Record<string, string>
    expect(h.Authorization).toBe('Bearer ntn_x')
    expect(h['Notion-Version']).toBe('2022-06-28')
    expect(JSON.parse(String(calls[0].init.body)).parent).toEqual({ page_id: 'p1' })
  })
  it('explains a Notion page the integration cannot see', async () => {
    const r = await send('notion', { notion: { token: 't', parent: 'p' } }, note, (async () => new Response('{"message":"Could not find page"}', { status: 404 })) as typeof fetch)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/Connections/)
  })
  it('refuses to send to something not connected', async () => {
    expect(await send('slack', {}, note)).toEqual({ ok: false, error: expect.stringMatching(/isn’t connected/) })
  })
  it('posts JSON to a webhook', async () => {
    let body: Record<string, unknown> = {}
    const r = await send('webhook', { webhook: { url: 'https://hooks.zapier.com/x' } }, note, (async (_u: string, init: RequestInit) => { body = JSON.parse(String(init.body)); return new Response('ok') }) as typeof fetch)
    expect(r).toEqual({ ok: true, where: 'hooks.zapier.com' })
    expect(body.source).toBe('leaf')
    expect(body.actions).toHaveLength(1)
  })
})
