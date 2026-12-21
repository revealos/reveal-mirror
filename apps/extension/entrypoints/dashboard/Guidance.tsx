import { useState } from 'react';
import { FINDINGS_NEED, type FindingCard, reminderIcs, weekdaysAfter } from '../../lib/findings.ts';
import { dayOfRecording } from '../../lib/invitations.ts';
import { REPLIER } from '../../lib/links.ts';
import type { RequestMode } from '../../lib/net/requests.ts';
import { CloseIcon } from '../../lib/PageChrome.tsx';
import type { Report } from '../../lib/report.ts';
import { download } from './FeeImport.tsx';

const LONG_DATE = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/**
 * Says why per-hour figures are still thin and roughly when they will firm up. With `remind`, it
 * also offers a calendar file for that day, once.
 */
export function ProgressLine({
  report,
  firstRecordedAt,
  remind,
  onReminderClosed,
}: {
  report: Report;
  firstRecordedAt: number | null;
  remind: boolean;
  onReminderClosed: (saved: boolean) => void;
}) {
  const [outcome, setOutcome] = useState<'saved' | 'closed' | null>(null);
  const now = report.to;
  const need = FINDINGS_NEED.workingDays;
  const done = Math.min(report.workingDaysRecorded, need);
  const firmUp = weekdaysAfter(now, need - done);
  const day = dayOfRecording(firstRecordedAt, now, report.zone);
  const startedThisMonth = firstRecordedAt !== null && firstRecordedAt >= report.from;

  return (
    <section className="card progress" aria-label="How firm the figures are">
      <div className="progress-text">
        <strong>{startedThisMonth ? `Day ${day} of measuring` : 'Early in the month'}</strong>
        <span>
          {remind || outcome
            ? `Per-hour figures should firm up around ${LONG_DATE.format(firmUp)}.`
            : 'Per-hour figures firm up after about ten working days. Until then they are early.'}
        </span>
      </div>
      <div
        className="progress-meter"
        role="img"
        aria-label={`${done} of ${need} working days measured`}
      >
        <div className="track">
          <div style={{ width: `${Math.max(4, (done / need) * 100)}%` }} />
        </div>
        <span className="hint">
          {done} of {need} working days
        </span>
      </div>
      {remind && outcome === null && (
        <div className="reminder">
          <span>Want a nudge to look again then?</span>
          <button
            type="button"
            className="small-button dark"
            onClick={() => {
              download(
                'Review Mirror figures.ics',
                reminderIcs(firmUp, Date.now()),
                'text/calendar',
              );
              setOutcome('saved');
              onReminderClosed(true);
            }}
          >
            Add to my calendar
          </button>
          <button
            type="button"
            className="x"
            aria-label="Not now"
            onClick={() => {
              setOutcome('closed');
              onReminderClosed(false);
            }}
          >
            <CloseIcon />
          </button>
        </div>
      )}
      {outcome && (
        <div className="reminder" role="status">
          {outcome === 'saved'
            ? `Saved “Review Mirror figures.ics”. Open it to add ${LONG_DATE.format(firmUp)} to your calendar. Nothing was sent.`
            : 'Fine. Mirror won’t offer this again.'}
        </div>
      )}
    </section>
  );
}

export function FindingCards({ cards }: { cards: FindingCard[] }) {
  if (cards.length === 0) return null;
  return (
    <section className="findings" aria-label="Findings">
      {cards.map((c) => (
        <div key={c.label} className="card finding">
          <span className="label">{c.label}</span>
          <strong>{c.title}</strong>
          <span>{c.detail}</span>
        </div>
      ))}
    </section>
  );
}

/** The free review, offered in the page between the figures and the findings. */
export function ReviewInvite({
  onChoose,
  onClose,
}: {
  onChoose: (mode: RequestMode) => void;
  onClose: () => void;
}) {
  return (
    <section className="card invite" aria-label="Invitation from Reveal">
      <div className="invite-body">
        <span className="label" style={{ color: 'var(--mute)' }}>
          Free · 15 minutes · optional
        </span>
        <strong>Want a second pair of eyes on your results?</strong>
        <p>
          Book a free 15-minute review with {REPLIER.name}, {REPLIER.role}. We’ll identify where
          your practice could recover capacity and what to investigate first.
        </p>
        <div className="actions">
          <button type="button" className="button" onClick={() => onChoose('video')}>
            Book a review
          </button>
          <button
            type="button"
            className="button quiet-button"
            onClick={() => onChoose('callback')}
          >
            Request a callback
          </button>
          <button type="button" className="button quiet-button" onClick={() => onChoose('email')}>
            Discuss by email
          </button>
        </div>
        <span className="hint">
          Your figures stay on this computer. You choose what to talk about; nothing is attached.
        </span>
      </div>
      <button type="button" className="x" aria-label="Not now" onClick={onClose}>
        <CloseIcon />
      </button>
    </section>
  );
}
