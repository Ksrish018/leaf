import { useEffect, useRef, useState } from 'react'
import { CONSENT_NOTICE, feedHealth, healthIssue, healthMessage, startHealth, type HealthIssue } from '../../../shared/audioHealth'

/**
 * While a meeting records (PRD R12, R13): a consent notice to paste into the meeting chat (copy only; Leaf never posts),
 * and an alert when the recording stops hearing what it should. Neither stops or changes the recording.
 */
export function LeafRecordingAids({ meetingId, paused, micMuted }: { meetingId: string; paused: boolean; micMuted: boolean }) {
  const consentKey = `leaf-consent-dismissed:${meetingId}`
  const [showConsent, setShowConsent] = useState(() => { try { return sessionStorage.getItem(consentKey) !== '1' } catch { return true } })
  const [copied, setCopied] = useState(false)
  const [issue, setIssue] = useState<HealthIssue | null>(null)
  const [dismissedKind, setDismissedKind] = useState<string | null>(null)
  const health = useRef(startHealth(Date.now()))
  const flags = useRef({ paused, micMuted })
  flags.current = { paused, micMuted }

  useEffect(() => {
    health.current = startHealth(Date.now())
    const off = window.yogurt.widget.onLevel((lv) => { health.current = feedHealth(health.current, lv, Date.now()) })
    const tick = setInterval(() => setIssue(healthIssue(health.current, Date.now(), flags.current)), 2000)
    return () => { off(); clearInterval(tick) }
  }, [meetingId])
  // resuming or unmuting starts the clocks again, so the alert doesn't fire the moment recording goes on
  useEffect(() => { if (!paused && !micMuted) health.current = startHealth(Date.now()) }, [paused, micMuted])

  const dismissConsent = () => { setShowConsent(false); try { sessionStorage.setItem(consentKey, '1') } catch { /* private mode: shown again next time */ } }
  const shownIssue = issue && issue.kind !== dismissedKind ? issue : null

  return <div className="leaf-recording-aids mx-auto mt-2 flex w-full max-w-[720px] flex-col gap-2 px-4">
    {shownIssue && <div role="alert" data-testid="leaf-audio-health" data-kind={shownIssue.kind} className="flex items-start gap-3 rounded-xl border border-amber-500 bg-float px-4 py-2.5 text-[13px]">
      <span className="flex-1">{healthMessage[shownIssue.kind]}</span>
      <button type="button" className="ghost-btn" aria-label="Dismiss" onClick={() => setDismissedKind(shownIssue.kind)}>×</button>
    </div>}
    {showConsent && <div data-testid="leaf-consent" className="flex items-start gap-3 rounded-xl border border-line bg-float px-4 py-2.5 text-[13px]">
      <div className="flex-1">
        <div className="font-medium">Let people know you're taking notes</div>
        <div className="mt-0.5 text-muted">{CONSENT_NOTICE}</div>
      </div>
      <button type="button" className="workspace-button" onClick={() => void navigator.clipboard.writeText(CONSENT_NOTICE).then(() => { setCopied(true); setTimeout(dismissConsent, 1200) })}>{copied ? 'Copied' : 'Copy'}</button>
      <button type="button" className="ghost-btn" aria-label="Dismiss" onClick={dismissConsent}>×</button>
    </div>}
  </div>
}
