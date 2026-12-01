/**
 * Leaf (PRD R13): is the recording still hearing what it should? Fed the live levels (0..1) of the mic ("me") and the
 * call audio ("them"); says what looks wrong, or nothing. Pure, so it is tested without audio.
 * In a room there is no call audio at all, which is normal: call audio only counts as lost after it was heard.
 */

/** above this, a channel is hearing something (speech or room noise) */
export const ACTIVE = 0.02
/** below this, a mic is digitally silent: unplugged, blocked or muted at the system level (a quiet room is louder) */
export const DEAD = 0.0005
export const MIC_DEAD_MS = 30_000
export const CALL_LOST_MS = 90_000
export const NOTHING_MS = 120_000

export type HealthIssue = { kind: 'mic-dead' | 'call-lost' | 'nothing'; since: number }
export type HealthState = { start: number; lastMeAlive: number; lastMeActive: number; lastThemActive: number | null }

export const startHealth = (now: number): HealthState => ({ start: now, lastMeAlive: now, lastMeActive: now, lastThemActive: null })

export function feedHealth(s: HealthState, level: { me: number; them: number }, now: number): HealthState {
  return {
    start: s.start,
    lastMeAlive: level.me > DEAD ? now : s.lastMeAlive,
    lastMeActive: level.me > ACTIVE ? now : s.lastMeActive,
    lastThemActive: level.them > ACTIVE ? now : s.lastThemActive,
  }
}

/** the one issue to show now, most serious first; none while the person muted the mic themselves */
export function healthIssue(s: HealthState, now: number, o: { micMuted?: boolean; paused?: boolean } = {}): HealthIssue | null {
  if (o.paused) return null
  const lastAny = Math.max(s.lastMeActive, s.lastThemActive ?? 0)
  if (now - lastAny >= NOTHING_MS && !o.micMuted) return { kind: 'nothing', since: lastAny }
  if (!o.micMuted && now - s.lastMeAlive >= MIC_DEAD_MS) return { kind: 'mic-dead', since: s.lastMeAlive }
  if (s.lastThemActive !== null && now - s.lastThemActive >= CALL_LOST_MS && now - s.lastMeActive < CALL_LOST_MS) return { kind: 'call-lost', since: s.lastThemActive }
  return null
}

export const healthMessage: Record<HealthIssue['kind'], string> = {
  'mic-dead': "Your microphone has gone silent. Check it isn't unplugged or muted in Windows; Leaf is still recording.",
  'call-lost': "Leaf stopped hearing the call. If the meeting is still going, check the call app's audio output; Leaf is still recording.",
  nothing: "Leaf hasn't heard anything for 2 minutes. If the meeting is still going, check your microphone and call audio.",
}

/** R12: what to paste into the meeting chat; Leaf never posts it */
export const CONSENT_NOTICE = "Heads up: I'm taking AI notes with Leaf so I can focus. The transcript stays on my computer. Tell me if you'd rather I didn't."
