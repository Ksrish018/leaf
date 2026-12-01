import { safeStorage } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_GEMINI_MODEL, type GeminiRoute } from './gemini'
import { loadSettings, updateSettings } from './settings'

/**
 * Leaf's AI settings: which way Gemini is reached (PRD R3, R4).
 * - own: the person's Gemini key, kept encrypted by the operating system (safeStorage), never in plain text on disk
 * - shared: Leaf's key behind the Supabase function, with a daily limit; needs the person signed in
 * Development only: GEMINI_API_KEY from app/.env.local (git-ignored) stands in for a pasted key.
 */

export type AiMode = 'own' | 'shared'

/** app/.env.local into process.env, for `pnpm dev` only (a packaged app never reads it) */
export function loadDevEnv(appDir: string, packaged: boolean) {
  if (packaged) return
  const file = join(appDir, '.env.local')
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '')
  }
}

export function saveGeminiKey(settingsFile: string, key: string | null) {
  const k = key?.trim()
  if (!k) { updateSettings(settingsFile, { geminiKey: undefined }); return }
  if (!safeStorage.isEncryptionAvailable()) throw new Error("This computer can't store the key securely")
  updateSettings(settingsFile, { geminiKey: safeStorage.encryptString(k).toString('base64'), aiMode: 'own' })
}

export function readGeminiKey(settingsFile: string): string | undefined {
  const enc = loadSettings(settingsFile).geminiKey
  if (enc) { try { return safeStorage.decryptString(Buffer.from(enc, 'base64')) } catch (e) { console.warn('the saved Gemini key could not be read', e) } }
  return process.env.GEMINI_API_KEY || undefined
}

/** only the last 4 characters, for Settings ("•••• Wkq9") */
export const keyHint = (key: string | undefined) => key ? `•••• ${key.slice(-4)}` : ''

export function geminiRoute(settingsFile: string, shared: () => { url: string; token: string } | undefined): GeminiRoute {
  const s = loadSettings(settingsFile)
  const model = s.geminiModel || process.env.LEAF_GEMINI_MODEL || DEFAULT_GEMINI_MODEL
  const own = readGeminiKey(settingsFile)
  const mode: AiMode = s.aiMode ?? (own ? 'own' : 'shared')
  if (mode === 'own') return own ? { kind: 'own', key: own, model } : { kind: 'none', reason: 'Add your Gemini key in Settings → AI, or switch to Leaf’s shared AI.' }
  const sh = shared()
  if (sh) return { kind: 'shared', ...sh, model }
  if (own) return { kind: 'own', key: own, model }
  return { kind: 'none', reason: 'Sign in to use Leaf’s shared AI, or add your own Gemini key in Settings → AI.' }
}
