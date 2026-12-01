import { useEffect, useState } from 'react'

/**
 * Leaf connectors: Settings → Connectors (set them up) and "Send to" on a note (with a confirm step naming exactly where
 * it goes: Leaf never sends on its own). Email opens the person's own mail app with the summary filled in.
 */

type Id = 'notion' | 'slack' | 'webhook'
type Status = Record<Id, { connected: boolean; where?: string }>
const NAMES: Record<Id, string> = { notion: 'Notion', slack: 'Slack', webhook: 'Webhook (Zapier, Make, n8n)' }

export function LeafConnectorsSettings() {
  const [s, setS] = useState<Status>()
  const [open, setOpen] = useState<Id | null>(null)
  const [f, setF] = useState({ token: '', parent: '', url: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>()
  useEffect(() => { void window.yogurt.connectors.status().then(setS) }, [])
  const save = async (id: Id, v: typeof f | null) => {
    setMsg(undefined)
    const r = await window.yogurt.connectors.save(id, v)
    if (r.ok) { setS(r.value); setOpen(null); setF({ token: '', parent: '', url: '' }); setMsg({ ok: true, text: v ? `${NAMES[id]} connected.` : `${NAMES[id]} disconnected.` }) }
    else setMsg({ ok: false, text: r.error })
  }
  return <>
    <h2 className="settings-section-heading">Connectors</h2>
    <div data-testid="settings-leaf-connectors" className="settings-group">
      {(['notion', 'slack', 'webhook'] as Id[]).map((id) => <div key={id} className="settings-row" style={{ display: 'block' }}>
        <div className="flex items-center justify-between gap-3">
          <div className="settings-row-copy">
            <span className="settings-label">{NAMES[id]}</span>
            <p className="settings-description">{s?.[id].connected ? `Connected · ${s[id].where}` : id === 'notion' ? 'Save a note as a Notion page.' : id === 'slack' ? 'Post a note to a Slack channel.' : 'Send a note as JSON to any automation.'}</p>
          </div>
          <div className="flex gap-1.5">
            {s?.[id].connected && <button type="button" className="workspace-button" onClick={() => void save(id, null)}>Disconnect</button>}
            <button type="button" className="workspace-button" onClick={() => { setOpen(open === id ? null : id); setMsg(undefined) }}>{s?.[id].connected ? 'Change' : 'Connect'}</button>
          </div>
        </div>
        {open === id && <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void save(id, f) }}>
          {id === 'notion' ? <>
            <p className="text-[12px] text-muted">1. Create an internal integration at <a href="https://www.notion.so/my-integrations" target="_blank" rel="noreferrer">notion.so/my-integrations</a> and copy its token. 2. Open the page to save notes under, ••• → Connections → add the integration. 3. Paste both here.</p>
            <input type="password" autoComplete="off" placeholder="Integration token (ntn_…)" aria-label="Notion integration token" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} className="settings-name-field" />
            <input placeholder="Link of the parent page" aria-label="Notion parent page link" value={f.parent} onChange={(e) => setF({ ...f, parent: e.target.value })} className="settings-name-field" />
          </> : <>
            <p className="text-[12px] text-muted">{id === 'slack' ? <>Create an incoming webhook for the channel at <a href="https://api.slack.com/messaging/webhooks" target="_blank" rel="noreferrer">api.slack.com/messaging/webhooks</a>, then paste its address.</> : 'Paste the webhook address from your automation tool. Leaf sends the title, date, summary, action items and transcript as JSON.'}</p>
            <input type="password" autoComplete="off" placeholder={id === 'slack' ? 'https://hooks.slack.com/services/…' : 'https://…'} aria-label={`${NAMES[id]} address`} value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} className="settings-name-field" />
          </>}
          <div><button className="workspace-button primary">Save</button></div>
        </form>}
      </div>)}
      {msg && <div className="settings-row"><span role={msg.ok ? 'status' : 'alert'} className={`text-[13px] ${msg.ok ? 'text-[var(--accent)]' : 'text-[var(--danger)]'}`}>{msg.text}</span></div>}
    </div>
  </>
}

/** "Send to" on a note: Notion, Slack, webhook (each after a confirm), and email through the person's own mail app */
export function SendTo({ meetingId }: { meetingId: string }) {
  const [s, setS] = useState<Status>()
  const [confirm, setConfirm] = useState<Id | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string; link?: string }>()
  useEffect(() => { void window.yogurt.connectors.status().then(setS) }, [])
  const send = async (id: Id) => {
    setBusy(true); setMsg(undefined)
    const r = await window.yogurt.connectors.send(id, meetingId)
    setBusy(false); setConfirm(null)
    setMsg(r.ok ? { ok: true, text: `Sent to ${NAMES[id].split(' ')[0]}.`, ...(/^https:/.test(r.where) ? { link: r.where } : {}) } : { ok: false, text: r.error })
  }
  const email = async () => {
    const p = await window.yogurt.connectors.payload(meetingId)
    if (!p) return
    const body = `${p.summaryMd.replace(/\*\*/g, '').replace(/^#{1,3}\s+/gm, '')}\n\n— Notes by Leaf`
    window.open(`mailto:?subject=${encodeURIComponent(`Notes: ${p.title} (${p.date})`)}&body=${encodeURIComponent(body.slice(0, 1800))}`)
  }
  const connected = (['notion', 'slack', 'webhook'] as Id[]).filter((id) => s?.[id].connected)
  return <div data-testid="leaf-send-to" className="mt-6">
    <h3 className="text-[13px] font-medium">Send to</h3>
    <div className="mt-2 flex flex-wrap gap-1.5">
      {connected.map((id) => <button key={id} type="button" className="workspace-button" disabled={busy} onClick={() => setConfirm(id)}>{NAMES[id].split(' ')[0]}</button>)}
      <button type="button" className="workspace-button" onClick={() => void email()}>Email…</button>
    </div>
    {!connected.length && <p className="mt-1.5 text-[12px] text-muted">Connect Notion, Slack or a webhook in Settings → Connectors.</p>}
    {confirm && <div role="dialog" aria-label="Confirm sending" className="mt-3 rounded-xl border border-line p-3 text-[14px]">
      <p>Send this note's summary and action items to <b>{s?.[confirm].where ?? NAMES[confirm]}</b>?</p>
      <div className="mt-2 flex gap-2"><button className="workspace-button primary" disabled={busy} onClick={() => void send(confirm)}>{busy ? 'Sending…' : 'Send'}</button><button className="workspace-button" onClick={() => setConfirm(null)}>Cancel</button></div>
    </div>}
    {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-2 text-[13px] ${msg.ok ? 'text-[var(--accent)]' : 'text-[var(--danger)]'}`}>{msg.text} {msg.link && <a href={msg.link} target="_blank" rel="noreferrer">Open</a>}</p>}
  </div>
}
