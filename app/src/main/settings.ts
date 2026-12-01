import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isLocale } from '../shared/i18n'
import { spokenOf, type Spoken } from '../shared/spoken'
import type { TranscriptionTiming, SummaryTiming } from '../shared/types'

/** theme: light or dark regardless of the system; follows the system when left out. language: the interface's, the computer's when left out */
export type Settings = { theme?: 'light' | 'dark'; language?: string; /** what the person is called in their meetings; their Mac's full name when left out */ myName?: string
  /** the first-run questions were shown (answered or put off): never asked again */
  welcomed?: boolean
  /** Windows and Linux: private calendar addresses (iCal), sealed with the system's keychain where it has one (calendarLink) */
  calendarLinks?: Array<{ id: string; name: string; host: string; url: string }>
  granolaPromptHidden?: boolean
  /** Ciphertext from Electron safeStorage. Never returned to the renderer. */
  granolaKey?: string
  granolaConnection?: string
  /** An unfinished connected import. Zero means it can resume immediately. */
  granolaResumeAt?: number
  /** the intro screens were read or skipped (kept apart, so a restart halfway through goes on with the permissions) */
  introSeen?: boolean
  /** The optional bigger notes model stays off until explicitly downloaded again. */
  notesUpgradeSkipped?: boolean
  /** no screen sets this: "whisper" turns Parakeet off and transcribes as before it existed (also YOGURT_ASR=whisper) */
  asr?: string
  /** a meeting was in a language Parakeet doesn't cover: the bigger whisper for this computer is kept (and fetched where it is missing) */
  asrWhisperWanted?: boolean
  /** meetings the small whisper read while the bigger one was still downloading: read again from their recordings once it is in (asr/reread.ts) */
  asrReread?: string[]
  /** Windows and Linux: the notes engine found the graphics card with Vulkan, not its default (CUDA) build (#32) */
  notesGpuBackend?: 'vulkan'
  /** Windows and Linux: the most layers this notes model may put on the graphics card, after it ran out of memory with more (#165); 0: the processor */
  notesGpuLayers?: { model: string; layers: number }
  /** home's Finish setup was put away while these were missing; it comes back only when something else is */
  setupDismissed?: import('./permissions').PermissionKind[]
  /** opens when the Mac starts; off unless the person said yes */
  openAtLogin?: boolean
  /** the native menu bar icon; on unless turned off */
  showInMenuBar?: boolean
  /** Show a meeting title beside the icon or in its tooltip. Defaults on. */
  showNextMeeting?: boolean
  /** the floating recording control; on by default */
  showRecordingPill?: boolean
  /** the Dock icon; on unless turned off */
  showInDock?: boolean
  /** Legacy flag, ignored: it may have come from a different app bundle. Removed after a confirmed post. */
  notificationsAsked?: boolean
  /** Designated requirements of app identities that successfully posted the registering notification. Not authorization. */
  notificationsAskedFor?: string[]
  /** Accessibility was asked for once (the Mac's prompt shows only the first time; after it, only System Settings) */
  axAsked?: boolean
  /** AI apps on this Mac (Claude, Cursor, …) may read meetings through MCP; off unless the person turned it on */
  aiApps?: boolean
  /** those AI apps may also change meetings, notes and a few settings (never delete for good); off unless turned on */
  aiAppChanges?: boolean
  /** a recording stops by itself when its call ends; on unless turned off (false: ask first) */
  stopWhenCallEnds?: boolean
  detectMeetingsAutomatically?: boolean
  /** a quiet reminder to ask everyone before recording; on unless turned off */
  recordingReminder?: boolean
  liveTranscript?: boolean
  transcriptionTiming?: TranscriptionTiming
  summaryTiming?: SummaryTiming
  /** Credit on copied summaries and saved Markdown; on unless turned off. */
  includeRecordingCredit?: boolean
  /** keep audio after its transcript and summary are saved; on unless turned off */
  keepRecordings?: boolean
  /** Only meetings ending after this opt-out may lose their audio automatically. */
  recordingsOffAt?: number
  /** the mic to record with (its Core Audio UID); Auto, the Mac's own input, when left out or not plugged in */
  mic?: string
  /** Calendars excluded from Leaf's agenda and meeting detection. Others stay visible. */
  hiddenCalendarIds?: string[]
  /** Hide events without a call link; off unless enabled. */
  hideEventsWithoutCallLink?: boolean
  /** names, products and acronyms to spell right in transcripts and notes (shared/jargon.ts) */
  jargon?: string[]
  /** the language people speak in meetings: English only unless 'multi' (shared/spoken.ts) */
  spoken?: Spoken
  /** the default for newly written summaries; the meeting's language when left out */
  summaryLanguage?: string
  /** a copy of each meeting goes to autoExportFolder as Markdown (autoExport.ts); off unless turned on */
  autoExport?: boolean
  autoExportFolder?: string
  /** the folder whose "Also save your earlier meetings?" was answered: asked again only for a new folder */
  autoExportAsked?: string
  /** new versions download by themselves; on unless turned off */
  autoUpdate?: boolean
  /** when the updater last fetched latest*.yml (ms): checks happen about once a day (updates.ts) */
  lastUpdateCheck?: number
  /** Leaf: the person's own Gemini key, encrypted with safeStorage (base64) */
  geminiKey?: string
  /** Leaf: own key, or the shared AI with a daily limit */
  aiMode?: 'own' | 'shared'
  /** Leaf: the Gemini model for notes (default gemini-3.8-flash) */
  geminiModel?: string
  /** Leaf: the language Leaf writes in (R14): English, Hindi or Hinglish */
  notesLanguage?: 'en' | 'hi' | 'hinglish'
  /** Leaf: connectors (Notion token and webhook addresses encrypted with safeStorage) */
  connectors?: { notionToken?: string; notionParent?: string; slackUrl?: string; webhookUrl?: string }
  /** Leaf: the summary style (meeting, lecture, interview, one-on-one, sales, standup, brainstorm) */
  summaryStyle?: 'meeting' | 'lecture' | 'interview' | 'one-on-one' | 'sales' | 'standup' | 'brainstorm'
  /** Leaf: which AI writes the notes: Leaf's shared AI, Gemini, Claude, or OpenAI / any compatible service */
  aiProvider?: 'shared' | 'gemini' | 'anthropic' | 'openai'
  /** Leaf: each provider's key, encrypted with safeStorage (base64) */
  aiKeys?: Partial<Record<'gemini' | 'anthropic' | 'openai', string>>
  /** Leaf: the model picked for each provider */
  aiModels?: Partial<Record<'shared' | 'gemini' | 'anthropic' | 'openai', string>>
  /** Leaf: an OpenAI-compatible service's address (OpenRouter, Groq, Ollama…); OpenAI itself when empty */
  openaiBaseUrl?: string
  /** Leaf: the cloud sign-in session, each value encrypted with safeStorage (base64) */
  cloudSession?: Record<string, string> }

/** "English only" unless Multi-language was picked */
export const spokenSetting = (s: Settings): Spoken => spokenOf(s.spoken)

export const transcriptionTimingSetting = (s: Settings): TranscriptionTiming =>
  s.transcriptionTiming === 'manual' || s.transcriptionTiming === 'after-call' || s.transcriptionTiming === 'live' ? s.transcriptionTiming : s.liveTranscript === false ? 'after-call' : 'live'
export const summaryTimingSetting = (s: Settings): SummaryTiming => s.summaryTiming === 'manual' ? 'manual' : 'after-call'

export const summaryLanguageSetting = (s: Settings): string => isLocale(s.summaryLanguage) ? s.summaryLanguage : ''

/** "Stop recording when the call ends": on by default */
export const stopsWhenCallEnds = (s: Settings): boolean => s.stopWhenCallEnds !== false
export const detectsMeetings = (s: Settings): boolean => s.detectMeetingsAutomatically !== false
export const includesRecordingCredit = (s: Settings): boolean => s.includeRecordingCredit !== false
export const recordingReminderOn = (s: Settings): boolean => s.recordingReminder !== false
/** Old recordings stay, even if their summaries are saved or rewritten after opting out. */
export const keepsRecording = (s: Settings, endedAt: number | null): boolean =>
  s.keepRecordings !== false || typeof s.recordingsOffAt !== 'number' || !Number.isFinite(s.recordingsOffAt) || endedAt == null || endedAt <= s.recordingsOffAt

export const autoUpdateOn = (s: Settings): boolean => s.autoUpdate !== false

/** The Dock icon and the menu bar icon, as the person sees them: at least one stays visible, so the app always has an entry point. */
export type Visibility = { showInMenuBar: boolean; showInDock: boolean; showRecordingPill: boolean }
/** Restore the Dock if both entry points are hidden. Only the Mac menu bar can replace the recording pill. */
export function visibilityOf(s: Settings, os: string = process.platform): Visibility {
  const showInMenuBar = s.showInMenuBar !== false
  return { showInMenuBar, showInDock: !showInMenuBar || s.showInDock !== false,
    showRecordingPill: os !== 'darwin' || !showInMenuBar || s.showRecordingPill !== false }
}

export function loadSettings(path: string): Settings {
  try { return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {} } catch { return {} }
}
export function saveSettings(path: string, s: Settings) {
  // write-then-rename so a crash mid-save never leaves a half-written file
  writeFileSync(path + '.tmp', JSON.stringify(s, null, 2))
  renameSync(path + '.tmp', path)
}

/** Merge a patch into the saved settings; undefined values remove a key. */
export function updateSettings(path: string, patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(path), ...patch }
  saveSettings(path, next)
  return next
}

/** The language picked in Settings; the computer's when none (or one Leaf no longer has) */
export const localeOf = (s: Settings, system: string): string => (isLocale(s.language) ? s.language : system)
