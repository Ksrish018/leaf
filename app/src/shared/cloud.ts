/** Leaf's cloud account, as the screens see it (main/cloud.ts) */
export type CloudStatus = { configured: boolean; email: string | null }
export type ShareResult = { ok: true; sharedWith: string[] } | { ok: false; error: string }
export type SharedNote = { id: string; title: string; startedAt: number; notesMd: string; transcript: Array<{ t: number; who: string; text: string }>; from: string }

export type CloudApi = {
  status(): Promise<CloudStatus>
  onStatus(cb: (s: CloudStatus) => void): () => void
  sendCode(email: string): Promise<{ ok: true } | { ok: false; error: string }>
  verify(email: string, code: string): Promise<{ ok: true; status: CloudStatus } | { ok: false; error: string }>
  signOut(): Promise<void>
  share(meetingId: string, emails: string[]): Promise<ShareResult>
  unshare(meetingId: string, email: string): Promise<void>
  sharedWith(meetingId: string): Promise<string[]>
  sharedWithMe(): Promise<SharedNote[] | { error: string }>
  usage(): Promise<{ calls: number; tokens: number; limitCalls: number } | null>
}
