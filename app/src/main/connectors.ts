import { safeStorage } from 'electron'
import { loadSettings, updateSettings } from './settings'

/**
 * Leaf connectors: send a finished note where the person works. Each send is a deliberate click after a confirm step
 * that names the destination (PRD R7: Leaf never sends on its own). Tokens and webhook addresses are stored encrypted.
 * - notion: a page under a parent page the integration can see (Notion API)
 * - slack: a message through an incoming webhook
 * - webhook: JSON to any URL (Zapier, Make, n8n…)
 * Email needs no connector: the screen opens the person's mail app with the summary filled in.
 */

export type ConnectorId = 'notion' | 'slack' | 'webhook'
export type ConnectorConfig = { notion?: { token: string; parent: string }; slack?: { url: string }; webhook?: { url: string } }
export type NotePayload = { title: string; date: string; summaryMd: string; actions: Array<{ task: string; owner: string | null; due: string | null; done: boolean }>; transcript: string }

const NOTION_VERSION = '2022-06-28'

const enc = (v: string) => safeStorage.encryptString(v).toString('base64')
const dec = (v?: string) => { if (!v) return undefined; try { return safeStorage.decryptString(Buffer.from(v, 'base64')) } catch { return undefined } }

export function readConnectors(settingsFile: string): ConnectorConfig {
  const c = loadSettings(settingsFile).connectors ?? {}
  const out: ConnectorConfig = {}
  const nt = dec(c.notionToken), np = c.notionParent
  if (nt && np) out.notion = { token: nt, parent: np }
  const sl = dec(c.slackUrl); if (sl) out.slack = { url: sl }
  const wh = dec(c.webhookUrl); if (wh) out.webhook = { url: wh }
  return out
}

/** what Settings may show: which are connected, and where they send (never the secrets) */
export function connectorSummary(settingsFile: string) {
  const c = readConnectors(settingsFile)
  return {
    notion: c.notion ? { connected: true, where: `Notion page ${c.notion.parent.slice(0, 8)}…` } : { connected: false },
    slack: c.slack ? { connected: true, where: 'Slack channel (webhook)' } : { connected: false },
    webhook: c.webhook ? { connected: true, where: new URL(c.webhook.url).host } : { connected: false },
  }
}

/** a Notion page id from a pasted link or id */
export function notionId(s: string): string | null {
  const m = /([0-9a-f]{32})(?:[?#].*)?$/i.exec(s.replace(/-/g, '')) ?? /([0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})/i.exec(s)
  return m ? m[1].replace(/-/g, '') : null
}

export function saveConnector(settingsFile: string, id: ConnectorId, v: { token?: string; parent?: string; url?: string } | null) {
  if (v && !safeStorage.isEncryptionAvailable()) throw new Error("This computer can't store the connection securely")
  const c = { ...loadSettings(settingsFile).connectors }
  if (id === 'notion') {
    if (!v) { delete c.notionToken; delete c.notionParent }
    else {
      const parent = notionId(v.parent ?? '')
      if (!v.token?.trim() || !parent) throw new Error('Paste the Notion integration token and the link of the page to save notes under.')
      c.notionToken = enc(v.token.trim()); c.notionParent = parent
    }
  } else {
    const key = id === 'slack' ? 'slackUrl' : 'webhookUrl'
    if (!v) delete c[key]
    else {
      const url = v.url?.trim() ?? ''
      if (!/^https:\/\//i.test(url)) throw new Error('The address must start with https://')
      if (id === 'slack' && !/^https:\/\/hooks\.slack\.com\//i.test(url)) throw new Error('A Slack incoming webhook starts with https://hooks.slack.com/')
      c[key] = enc(url)
    }
  }
  updateSettings(settingsFile, { connectors: c })
}

// ---- Markdown → Notion blocks --------------------------------------------------------------------------------

type RichText = { type: 'text'; text: { content: string }; annotations?: { bold?: boolean } }
/** "**bold** text" as Notion rich text (2,000 characters per piece) */
export function richText(s: string): RichText[] {
  const out: RichText[] = []
  for (const [i, part] of s.split(/\*\*/).entries()) {
    for (let k = 0; k < part.length; k += 2000) {
      const content = part.slice(k, k + 2000)
      if (content) out.push({ type: 'text', text: { content }, ...(i % 2 ? { annotations: { bold: true } } : {}) })
    }
  }
  return out
}
export function notionBlocks(md: string) {
  const blocks: Array<Record<string, unknown>> = []
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) continue
    const h = /^(#{1,3})\s+(.*)$/.exec(line)
    const b = /^(\s*)[-*]\s+(.*)$/.exec(line)
    const n = /^(\s*)\d+[.)]\s+(.*)$/.exec(line)
    if (h) { const t = `heading_${h[1].length}`; blocks.push({ object: 'block', type: t, [t]: { rich_text: richText(h[2]) } }) }
    else if (b) blocks.push({ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: richText((b[1].length >= 2 ? '– ' : '') + b[2]) } })
    else if (n) blocks.push({ object: 'block', type: 'numbered_list_item', numbered_list_item: { rich_text: richText(n[2]) } })
    else blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: richText(line) } })
  }
  return blocks
}
/** a note as Slack mrkdwn: headings bold, bullets kept */
export function slackText(p: NotePayload): string {
  const body = p.summaryMd.replace(/^#{1,3}\s+(.*)$/gm, '*$1*').replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/^(\s*)[-*]\s+/gm, '$1• ')
  return `*${p.title}* · ${p.date}\n\n${body}`.slice(0, 39_000)
}

const failText = async (r: Response) => { const t = await r.text().catch(() => ''); try { return (JSON.parse(t) as { message?: string }).message ?? t.slice(0, 200) } catch { return t.slice(0, 200) } }

/** sends one note; returns where it went (a Notion link, or a short description) */
export async function send(id: ConnectorId, cfg: ConnectorConfig, p: NotePayload, f: typeof fetch = fetch): Promise<{ ok: true; where: string } | { ok: false; error: string }> {
  try {
    if (id === 'notion') {
      if (!cfg.notion) return { ok: false, error: 'Notion isn’t connected yet (Settings → Connectors).' }
      const headers = { Authorization: `Bearer ${cfg.notion.token}`, 'Notion-Version': NOTION_VERSION, 'Content-Type': 'application/json' }
      const blocks = notionBlocks(p.summaryMd)
      const res = await f('https://api.notion.com/v1/pages', { method: 'POST', headers, body: JSON.stringify({
        parent: { page_id: cfg.notion.parent },
        properties: { title: { title: richText(`${p.title} · ${p.date}`) } },
        children: blocks.slice(0, 100),
      }) })
      if (!res.ok) return { ok: false, error: `Notion: ${await failText(res)}${res.status === 404 ? ' (share the page with your integration: ••• → Connections)' : ''}` }
      const page = await res.json() as { id: string; url?: string }
      for (let i = 100; i < blocks.length; i += 100) {
        const more = await f(`https://api.notion.com/v1/blocks/${page.id}/children`, { method: 'PATCH', headers, body: JSON.stringify({ children: blocks.slice(i, i + 100) }) })
        if (!more.ok) return { ok: false, error: `Notion saved the start of the note but not all of it: ${await failText(more)}` }
      }
      return { ok: true, where: page.url ?? 'Notion' }
    }
    if (id === 'slack') {
      if (!cfg.slack) return { ok: false, error: 'Slack isn’t connected yet (Settings → Connectors).' }
      const res = await f(cfg.slack.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: slackText(p) }) })
      return res.ok ? { ok: true, where: 'Slack' } : { ok: false, error: `Slack: ${await failText(res)}` }
    }
    if (!cfg.webhook) return { ok: false, error: 'No webhook is set up yet (Settings → Connectors).' }
    const res = await f(cfg.webhook.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'leaf', ...p }) })
    return res.ok ? { ok: true, where: new URL(cfg.webhook.url).host } : { ok: false, error: `Webhook: ${res.status} ${await failText(res)}` }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
