import { BrowserWindow, ipcMain } from 'electron'
import type { Cloud, NoteForCloud } from './cloud'
import type { Store } from './store'

/** IPC for the cloud account (shared/cloud.ts). Notes leave the computer only when the person shares one (R8). */
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,80}$/.test(v)
const text = (e: unknown) => e instanceof Error ? e.message : String(e)

export function hookCloud(o: { cloud: Cloud; store: Store; note: (id: string) => NoteForCloud | undefined }) {
  const { cloud } = o
  ipcMain.handle('cloud:status', () => cloud.status())
  ipcMain.handle('cloud:send-code', (_e, email: unknown) => typeof email === 'string' ? cloud.sendCode(email) : { ok: false, error: 'Type your email' })
  ipcMain.handle('cloud:verify', (_e, email: unknown, code: unknown) => typeof email === 'string' && typeof code === 'string' ? cloud.verify(email, code) : { ok: false, error: 'Type the code' })
  ipcMain.handle('cloud:sign-out', () => cloud.signOut())
  ipcMain.handle('cloud:share', async (_e, id: unknown, emails: unknown) => {
    const n = isId(id) ? o.note(id) : undefined
    if (!n || !Array.isArray(emails)) return { ok: false, error: 'That note is gone' }
    try { return await cloud.share(n, emails.filter((x): x is string => typeof x === 'string')) } catch (e) { return { ok: false, error: text(e) } }
  })
  ipcMain.handle('cloud:unshare', async (_e, id: unknown, email: unknown) => { if (isId(id) && typeof email === 'string') await cloud.unshare(id, email) })
  ipcMain.handle('cloud:shared-with', async (_e, id: unknown) => isId(id) ? cloud.sharedWith(id).catch(() => []) : [])
  ipcMain.handle('cloud:shared-with-me', async () => { try { return await cloud.sharedWithMe() } catch (e) { return { error: text(e) } } })
  ipcMain.handle('cloud:usage', async () => { const u = await cloud.usage().catch(() => null); return u ? { ...u, limitCalls: 40 } : null })
  return {
    /** tell every window the sign-in changed */
    broadcast: () => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('cloud:status', cloud.status()) },
  }
}
