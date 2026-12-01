import type { FeatureRequest, FeatureResult, NotesLanguage } from '../main/leaf/features'
import type { Flow, Link } from '../main/leaf/connections'
import type { CarryOver, StoredAction } from '../main/leaf/store'

export type { Actions, ActionItem, Diagram, DiagramKind, FeatureRequest, FeatureResult, Flashcard, Focus, FocusItem, NotesLanguage, QuizItem, Source, Study, StudyKind, Topic, Topics, Zoom } from '../main/leaf/features'
export type { Flow, FlowStep, Link, LinkKind } from '../main/leaf/connections'
export type { CarryOver, StoredAction } from '../main/leaf/store'

export type LeafResult<T> = { ok: true; value: T; cached?: boolean } | { ok: false; error: string; /** the shared AI's daily limit was reached */ cap?: boolean }

export type AiStatus = {
  mode: 'own' | 'shared'
  /** "•••• Wkq9" when a key is saved */
  keyHint: string
  model: string
  language: NotesLanguage
  /** why notes can't be written right now, if they can't */
  problem?: string
  signedIn: boolean
}

export type MapCard = { meetingId: string; title: string; startedAt: number; x: number | null; y: number | null; topics: string[]; people: string[] }
export type MapState = { cards: MapCard[]; links: Array<{ a: string; b: string; label: string }>; suggested: Link[]; flows: Array<{ id: number; meetingIds: string[]; focus: string | null; flow: Flow; createdAt: number }> }

/** Leaf's additions to the app's bridge (window.yogurt.leaf) */
export type LeafApi = {
  feature(meetingId: string, req: FeatureRequest, o?: { fresh?: boolean }): Promise<LeafResult<FeatureResult>>
  actions(meetingId: string): Promise<StoredAction[]>
  setActionDone(id: number, done: boolean): Promise<void>
  carryOver(meetingId: string): Promise<CarryOver[]>
  map(): Promise<MapState>
  /** puts a note on the map (or moves it) */
  placeCard(meetingId: string, x: number, y: number): Promise<void>
  removeCard(meetingId: string): Promise<void>
  link(a: string, b: string, label?: string): Promise<void>
  unlink(a: string, b: string): Promise<void>
  /** "Make sense of this": the flow summary across these notes, saved with the map */
  flow(meetingIds: string[], focus?: string): Promise<LeafResult<Flow>>
  ai: {
    status(): Promise<AiStatus>
    setKey(key: string | null): Promise<LeafResult<AiStatus>>
    setMode(mode: 'own' | 'shared'): Promise<AiStatus>
    setLanguage(language: NotesLanguage): Promise<AiStatus>
  }
}
