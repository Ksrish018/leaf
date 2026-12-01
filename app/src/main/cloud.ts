import { safeStorage } from 'electron'
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../shared/cloudConfig'
import type { CloudStatus, SharedNote, ShareResult } from '../shared/cloud'
import { loadSettings, updateSettings } from './settings'
import type { Segment } from './store'

/**
 * Leaf's cloud account (PRD C4, C5): sign in with an emailed code, back up your own notes, share one read-only with
 * friends by email (R8), and the shared AI's address + sign-in token for gemini.ts. Everything else stays local.
 * The session is kept encrypted with safeStorage. Row-level security on the server decides who reads what (K3).
 */

export type NoteForCloud = { localId: string; title: string; startedAt: number; notesMd: string; segments: Segment[]; artefacts: Record<string, unknown> }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function cloudConfig() {
  return { url: process.env.LEAF_SUPABASE_URL || SUPABASE_URL, anonKey: process.env.LEAF_SUPABASE_ANON_KEY || SUPABASE_ANON_KEY }
}

export function createCloud(o: { settingsFile: string; onChange?: () => void }) {
  const { url, anonKey } = cloudConfig()
  let session: Session | null = null
  let client: SupabaseClient | undefined
  if (url && anonKey) {
    client = createClient(url, anonKey, {
      auth: {
        flowType: 'implicit', autoRefreshToken: true, persistSession: true, detectSessionInUrl: false,
        // the session, encrypted by the operating system, in Leaf's settings file (never plain text on disk)
        storage: {
          getItem: (k) => { const v = loadSettings(o.settingsFile).cloudSession?.[k]; if (!v) return null; try { return safeStorage.decryptString(Buffer.from(v, 'base64')) } catch { return null } },
          setItem: (k, v) => { if (!safeStorage.isEncryptionAvailable()) return; updateSettings(o.settingsFile, { cloudSession: { ...loadSettings(o.settingsFile).cloudSession, [k]: safeStorage.encryptString(v).toString('base64') } }) },
          removeItem: (k) => { const s = { ...loadSettings(o.settingsFile).cloudSession }; delete s[k]; updateSettings(o.settingsFile, { cloudSession: s }) },
        },
      },
    })
    void client.auth.getSession().then(({ data }) => { session = data.session; o.onChange?.() })
    client.auth.onAuthStateChange((_e, s) => { session = s; o.onChange?.() })
  }
  const need = () => { if (!client) throw new Error("Leaf's cloud isn't set up in this build yet."); return client }
  const signedIn = () => !!session?.user

  const status = (): CloudStatus => ({ configured: !!client, email: session?.user.email ?? null })

  return {
    status,
    signedIn,
    /** for gemini.ts: Leaf's shared AI, only while signed in */
    sharedAi: (): { url: string; token: string } | undefined => session?.access_token && url ? { url: `${url}/functions/v1/gemini-proxy`, token: session.access_token } : undefined,

    async sendCode(email: string): Promise<{ ok: true } | { ok: false; error: string }> {
      const e = email.trim().toLowerCase()
      if (!EMAIL.test(e)) return { ok: false, error: 'That email address doesn’t look right.' }
      const { error } = await need().auth.signInWithOtp({ email: e, options: { shouldCreateUser: true } })
      return error ? { ok: false, error: /rate|seconds/i.test(error.message) ? 'Too many codes were sent just now. Wait a minute and try again.' : error.message } : { ok: true }
    },
    async verify(email: string, code: string): Promise<{ ok: true; status: CloudStatus } | { ok: false; error: string }> {
      const { data, error } = await need().auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.replace(/\D/g, ''), type: 'email' })
      if (error || !data.session) return { ok: false, error: error?.message.includes('expired') ? 'That code has expired. Send a new one.' : 'That code isn’t right. Check the latest email from Leaf.' }
      session = data.session
      return { ok: true, status: status() }
    },
    async signOut() { await client?.auth.signOut(); session = null },

    /** your own note, up or updated (by its local id); returns the cloud id */
    async backUp(n: NoteForCloud): Promise<string> {
      const c = need()
      if (!signedIn()) throw new Error('Sign in first')
      const transcript = n.segments.filter((s) => !s.hidden).map((s) => ({ t: s.startMs, who: s.track === 'me' ? 'You' : s.speaker || 'Them', text: s.text }))
      const { data, error } = await c.from('notes').upsert({
        owner: session!.user.id, local_id: n.localId, title: n.title, started_at: new Date(n.startedAt).toISOString(),
        notes_md: n.notesMd, transcript, artefacts: n.artefacts, updated_at: new Date().toISOString(),
      }, { onConflict: 'owner,local_id' }).select('id').single()
      if (error) throw new Error(error.message)
      return String(data.id)
    },
    /** read-only access for these emails (R8); the note is backed up first so they see the latest */
    async share(n: NoteForCloud, emails: string[]): Promise<ShareResult> {
      const list = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]
      const bad = list.filter((e) => !EMAIL.test(e))
      if (bad.length) return { ok: false, error: `Check ${bad.join(', ')}` }
      const id = await this.backUp(n)
      const { error } = await need().from('shares').upsert(list.map((e) => ({ note_id: id, shared_with_email: e })), { onConflict: 'note_id,shared_with_email' })
      if (error) return { ok: false, error: error.message }
      return { ok: true, sharedWith: await this.sharedWith(n.localId) }
    },
    async unshare(localId: string, email: string) {
      const id = await this.cloudId(localId)
      if (id) await need().from('shares').delete().eq('note_id', id).eq('shared_with_email', email.toLowerCase())
    },
    async sharedWith(localId: string): Promise<string[]> {
      const id = await this.cloudId(localId)
      if (!id) return []
      const { data } = await need().from('shares').select('shared_with_email').eq('note_id', id)
      return (data ?? []).map((r) => String(r.shared_with_email))
    },
    async cloudId(localId: string): Promise<string | undefined> {
      if (!signedIn()) return undefined
      const { data } = await need().from('notes').select('id').eq('owner', session!.user.id).eq('local_id', localId).maybeSingle()
      return data?.id ? String(data.id) : undefined
    },
    /** notes friends shared with you (not your own) */
    async sharedWithMe(): Promise<SharedNote[]> {
      if (!signedIn()) return []
      const { data, error } = await need().from('notes').select('id, title, started_at, notes_md, transcript, owner, profiles:owner(email, display_name)').neq('owner', session!.user.id).order('updated_at', { ascending: false }).limit(100)
      if (error) throw new Error(error.message)
      return (data ?? []).map((r) => {
        const p = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { email?: string; display_name?: string } | null
        return { id: String(r.id), title: String(r.title), startedAt: r.started_at ? Date.parse(String(r.started_at)) : 0, notesMd: String(r.notes_md), transcript: (r.transcript as SharedNote['transcript']) ?? [], from: p?.display_name || p?.email || 'A friend' }
      })
    },
    async usage(): Promise<{ calls: number; tokens: number } | null> {
      if (!signedIn()) return null
      const { data } = await need().from('usage_daily').select('calls, tokens').eq('user_id', session!.user.id).eq('day', new Date().toISOString().slice(0, 10)).maybeSingle()
      return { calls: Number(data?.calls ?? 0), tokens: Number(data?.tokens ?? 0) }
    },
  }
}
export type Cloud = ReturnType<typeof createCloud>
