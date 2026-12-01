import { safeStorage } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { listAnthropicModels } from './ai/anthropic'
import { DEFAULT_MODELS, label, listHttpModels, OPENAI_BASE, PROVIDERS, type AiProvider, type AiRoute } from './ai/providers'
import { loadSettings, updateSettings, type Settings } from './settings'

/**
 * Leaf's AI settings (PRD R3, R4): which provider writes the notes, each provider's key kept encrypted by the
 * operating system (safeStorage, never plain text on disk), the model, and for OpenAI-compatible services the base URL.
 * Leaf 1.0's single Gemini key (`geminiKey`, `aiMode`) still works and is read as the Gemini key.
 * Development only: GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY in app/.env.local stand in for pasted keys.
 */

export type { AiProvider }
/** Leaf 1.0's word for "my own Gemini key" */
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

const ENV: Partial<Record<AiProvider, string>> = { gemini: 'GEMINI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY' }
const isProvider = (p: unknown): p is AiProvider => PROVIDERS.includes(p as AiProvider)

const decrypt = (enc: string | undefined): string | undefined => {
  if (!enc) return undefined
  try { return safeStorage.decryptString(Buffer.from(enc, 'base64')) } catch (e) { console.warn('a saved AI key could not be read', e); return undefined }
}

export function readKey(settingsFile: string, p: AiProvider): string | undefined {
  if (p === 'shared') return undefined
  const s = loadSettings(settingsFile)
  return decrypt(s.aiKeys?.[p]) ?? (p === 'gemini' ? decrypt(s.geminiKey) : undefined) ?? (ENV[p] ? process.env[ENV[p]!] || undefined : undefined)
}

export function saveKey(settingsFile: string, p: AiProvider, key: string | null) {
  if (p === 'shared') return
  const s = loadSettings(settingsFile)
  const keys = { ...s.aiKeys }
  const k = key?.trim()
  if (!k) {
    delete keys[p]
    updateSettings(settingsFile, { aiKeys: keys, ...(p === 'gemini' ? { geminiKey: undefined } : {}) })
    return
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error("This computer can't store the key securely")
  keys[p] = safeStorage.encryptString(k).toString('base64')
  updateSettings(settingsFile, { aiKeys: keys })
}

/** the provider in use: the one picked, else Leaf 1.0's choice, else the first with a key, else the shared AI */
export function provider(settingsFile: string): AiProvider {
  const s = loadSettings(settingsFile)
  if (isProvider(s.aiProvider)) return s.aiProvider
  if (s.aiMode === 'own') return 'gemini'
  if (s.aiMode === 'shared') return 'shared'
  return (['anthropic', 'gemini', 'openai'] as AiProvider[]).find((p) => readKey(settingsFile, p)) ?? 'shared'
}

export function modelFor(s: Settings, p: AiProvider): string {
  return s.aiModels?.[p] || (p === 'gemini' ? s.geminiModel : undefined) || (p === 'gemini' || p === 'shared' ? process.env.LEAF_GEMINI_MODEL : undefined) || DEFAULT_MODELS[p]
}

export const baseUrlOf = (s: Settings) => s.openaiBaseUrl?.trim() || OPENAI_BASE
/** a service on this computer (Ollama, LM Studio) needs no key */
export const isLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(url + '/')

/** only the last 4 characters, for Settings ("•••• Wkq9") */
export const keyHint = (key: string | undefined) => key ? `•••• ${key.slice(-4)}` : ''

export function aiRoute(settingsFile: string, shared: () => { url: string; token: string } | undefined): AiRoute {
  const s = loadSettings(settingsFile)
  const p = provider(settingsFile)
  const model = modelFor(s, p)
  const fix = 'Open Settings → AI to connect Claude, Gemini, OpenAI or another AI.'
  if (p === 'shared') {
    const sh = shared()
    return sh ? { kind: 'shared', ...sh, model } : { kind: 'none', reason: `No AI is connected yet. Sign in to use Leaf's shared AI, or connect your own. ${fix}` }
  }
  const key = readKey(settingsFile, p)
  if (p === 'openai') {
    const baseUrl = baseUrlOf(s)
    if (!key && !isLocal(baseUrl)) return { kind: 'none', reason: `Add your key for ${baseUrl}. ${fix}` }
    if (!model) return { kind: 'none', reason: `Pick a model for ${baseUrl}. ${fix}` }
    return { kind: 'openai', key: key ?? '', model, baseUrl }
  }
  if (!key) return { kind: 'none', reason: `Add your ${label(p)} key. ${fix}` }
  return p === 'anthropic' ? { kind: 'anthropic', key, model } : { kind: 'gemini', key, model }
}
/** Leaf 1.0's name for it */
export const geminiRoute = aiRoute

/** Settings → AI → Test connection: the key works, and the models it can use */
export async function testProvider(p: AiProvider, key: string | undefined, baseUrl?: string): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> {
  try {
    if (p === 'shared') return { ok: true, models: [DEFAULT_MODELS.shared] }
    if (p === 'anthropic') {
      if (!key) return { ok: false, error: 'Paste your Claude key first (console.anthropic.com → API keys).' }
      return { ok: true, models: (await listAnthropicModels(key)).filter((m) => m.startsWith('claude')) }
    }
    if (p === 'gemini') {
      if (!key) return { ok: false, error: 'Paste your Gemini key first (aistudio.google.com → Get API key).' }
      return { ok: true, models: await listHttpModels('gemini', key) }
    }
    const url = baseUrl?.trim() || OPENAI_BASE
    if (!key && !isLocal(url)) return { ok: false, error: `Paste your key for ${url} first.` }
    return { ok: true, models: await listHttpModels('openai', key ?? '', url) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
