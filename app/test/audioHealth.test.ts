import { describe, expect, it } from 'vitest'
import { feedHealth, healthIssue, startHealth, type HealthState } from '../src/shared/audioHealth'

/** feed one level per second for `secs` seconds */
const run = (s: HealthState, from: number, secs: number, level: { me: number; them: number }) => {
  for (let i = 1; i <= secs; i++) s = feedHealth(s, level, from + i * 1000)
  return s
}
const ROOM = { me: 0.005, them: 0 }   // a quiet room: mic hears a little noise, no call audio
const TALK = { me: 0.2, them: 0 }

describe('audio health (R13)', () => {
  it('stays quiet through a long in-person lecture with no call audio', () => {
    let s = startHealth(0)
    s = run(s, 0, 600, TALK)
    expect(healthIssue(s, 600_000)).toBeNull()
  })
  it('flags a mic that goes digitally silent for 30 s', () => {
    let s = run(startHealth(0), 0, 10, TALK)
    s = run(s, 10_000, 29, { me: 0, them: 0 })
    expect(healthIssue(s, 39_000)).toBeNull()
    s = run(s, 39_000, 2, { me: 0, them: 0 })
    expect(healthIssue(s, 41_000)?.kind).toBe('mic-dead')
  })
  it('does not flag a quiet room (room noise is above the dead floor) until nothing is heard for 2 minutes', () => {
    const s = run(startHealth(0), 0, 100, ROOM)
    expect(healthIssue(s, 100_000)).toBeNull()
    expect(healthIssue(run(s, 100_000, 30, ROOM), 130_000)?.kind).toBe('nothing')
  })
  it('flags call audio lost only after it was heard', () => {
    let s = run(startHealth(0), 0, 30, { me: 0.1, them: 0.3 })
    s = run(s, 30_000, 95, TALK)
    expect(healthIssue(s, 125_000)?.kind).toBe('call-lost')
  })
  it('says nothing while muted by the person or paused', () => {
    const s = run(run(startHealth(0), 0, 5, TALK), 5_000, 200, { me: 0, them: 0 })
    expect(healthIssue(s, 205_000, { micMuted: true })).toBeNull()
    expect(healthIssue(s, 205_000, { paused: true })).toBeNull()
  })
})
