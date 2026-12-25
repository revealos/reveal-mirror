import { describe, expect, it } from 'vitest';
import {
  afterMention,
  afterVisit,
  chooseInvitation,
  closeReminder,
  closeReview,
  dayOfRecording,
  INITIAL_STATE,
  type InvitationState,
  mayMention,
  reviewRequested,
  showBand,
  type VisitFacts,
} from './invitations.ts';

const DAY = 86_400_000;
const START = new Date(2027, 0, 4, 9).getTime(); // a Monday

function facts(day: number, extra: Partial<VisitFacts> = {}): VisitFacts {
  return {
    now: START + (day - 1) * DAY + 3_600_000,
    firstRecordedAt: START,
    figuresEarly: true,
    findingsReady: false,
    hasClientData: true,
    ...extra,
  };
}

const ready = { figuresEarly: false, findingsReady: true };

/** Visits on the given days, returning what each showed and the final state. */
function visits(days: [number, Partial<VisitFacts>?][], start = INITIAL_STATE) {
  let state: InvitationState = start;
  const shown: (string | null)[] = [];
  for (const [day, extra] of days) {
    const f = facts(day, extra);
    const invitation = chooseInvitation(state, f);
    shown.push(invitation);
    state = afterVisit(state, f, invitation);
  }
  return { shown, state };
}

describe('dayOfRecording', () => {
  it('counts the first day as day 1', () => {
    expect(dayOfRecording(START, START + 1000)).toBe(1);
    expect(dayOfRecording(START, START + 3 * DAY)).toBe(4);
    expect(dayOfRecording(null, START)).toBe(0);
  });

  it('counts calendar days in the practice zone', () => {
    // 23:30 and 00:30 London time on either side of midnight, an hour apart.
    const late = Date.UTC(2026, 6, 1, 22, 30);
    expect(dayOfRecording(late, late + 3_600_000)).toBe(2);
    expect(dayOfRecording(late, late + 3_600_000, 'America/New_York')).toBe(1);
    // The 25-hour day the clocks go back is still one day.
    const before = Date.UTC(2026, 9, 24, 23, 30);
    expect(dayOfRecording(before, before + 25 * 3_600_000)).toBe(2);
  });
});

describe('chooseInvitation', () => {
  it('shows nothing in the first three days of recording', () => {
    expect(visits([[1], [2], [3]]).shown).toEqual([null, null, null]);
  });

  it('offers the reminder once, from day 4, while figures are early', () => {
    const { shown } = visits([[4], [12], [20]]);
    expect(shown).toEqual(['reminder', null, null]);
  });

  it('keeps today’s invitation through reloads on the same day', () => {
    const f = facts(4);
    const first = afterVisit(INITIAL_STATE, f, chooseInvitation(INITIAL_STATE, f));
    const later = { ...f, now: f.now + 2 * 3_600_000 };
    expect(chooseInvitation(first, later)).toBe('reminder');
  });

  it('does not offer the reminder once figures are reliable', () => {
    expect(visits([[5, ready]]).shown).toEqual([null]);
  });

  it('leaves the visit where findings first appear alone, then offers the review', () => {
    const { shown } = visits(
      [
        [11, ready],
        [12, ready],
      ],
      { ...INITIAL_STATE, reminder: 'ended' },
    );
    expect(shown).toEqual([null, 'review']);
  });

  it('keeps at least a week between invitations', () => {
    const { shown } = visits([[4], [11, ready], [12, ready], [13, ready]]);
    expect(shown).toEqual(['reminder', null, 'review', null]);
  });

  it('hides the review for 30 days when closed, and ends it the second time', () => {
    const base = visits(
      [
        [10, ready],
        [11, ready],
      ],
      { ...INITIAL_STATE, reminder: 'ended' },
    );
    expect(base.shown).toEqual([null, 'review']);
    const once = closeReview(base.state, facts(11).now);
    expect(chooseInvitation(once, facts(11, ready))).toBeNull();
    expect(chooseInvitation(once, facts(30, ready))).toBeNull();
    expect(chooseInvitation(once, facts(42, ready))).toBe('review');
    const twice = closeReview(afterVisit(once, facts(42, ready), 'review'), facts(42).now);
    expect(twice.review.ended).toBe(true);
    expect(chooseInvitation(twice, facts(400, ready))).toBeNull();
  });

  it('stops the review after three days shown without a reply', () => {
    const { shown } = visits(
      [
        [10, ready],
        [11, ready],
        [18, ready],
        [25, ready],
        [32, ready],
      ],
      { ...INITIAL_STATE, reminder: 'ended' },
    );
    expect(shown).toEqual([null, 'review', 'review', 'review', null]);
  });

  it('ends the review once a request is sent', () => {
    const base = visits(
      [
        [10, ready],
        [11, ready],
      ],
      { ...INITIAL_STATE, reminder: 'ended' },
    );
    expect(chooseInvitation(reviewRequested(base.state), facts(30, ready))).toBeNull();
  });

  it('shows nothing when invitations are turned off', () => {
    expect(visits([[4], [12, ready]], { ...INITIAL_STATE, on: false }).shown).toEqual([null, null]);
  });

  it('ends the reminder when closed or saved', () => {
    expect(closeReminder(INITIAL_STATE, false).reminder).toBe('ended');
    expect(closeReminder(INITIAL_STATE, true).reminder).toBe('saved');
    expect(chooseInvitation(closeReminder(INITIAL_STATE, false), facts(4))).toBeNull();
  });
});

describe('mayMention', () => {
  const may = (s: Partial<InvitationState>, day = 4) =>
    mayMention({ ...INITIAL_STATE, ...s }, facts(day));

  it('waits out the first three days, and says nothing before any time is measured', () => {
    expect([1, 2, 3, 4].map((day) => may({}, day))).toEqual([false, false, false, true]);
    expect(mayMention(INITIAL_STATE, facts(9, { firstRecordedAt: null }))).toBe(false);
  });

  it('keeps a week from any invitation, and the next one a week from it', () => {
    const invited = visits([[4]]).state;
    expect(mayMention(invited, facts(4))).toBe(false);
    expect(mayMention(invited, facts(10))).toBe(false);
    expect(mayMention(invited, facts(11))).toBe(true);
    const said = afterMention({ ...INITIAL_STATE, reminder: 'ended' }, facts(11).now);
    expect(mayMention(said, facts(17))).toBe(false);
    expect(
      visits(
        [
          [11, ready],
          [17, ready],
          [18, ready],
        ],
        said,
      ).shown,
    ).toEqual([null, null, 'review']);
  });

  it('follows Settings and an invitation that was closed', () => {
    expect(may({ on: false })).toBe(false);
    expect(may({ bandHidden: true })).toBe(false);
    const once = closeReview(INITIAL_STATE, facts(4).now);
    expect(mayMention(once, facts(30))).toBe(false);
    expect(mayMention(once, facts(40))).toBe(true);
    expect(mayMention(closeReview(once, facts(40).now), facts(400))).toBe(false);
    expect(mayMention(reviewRequested(INITIAL_STATE), facts(400))).toBe(false);
  });
});

describe('showBand', () => {
  it('shows with client data and no invitation, unless hidden', () => {
    expect(showBand(INITIAL_STATE, facts(2), null)).toBe(true);
    expect(showBand(INITIAL_STATE, facts(2), 'reminder')).toBe(false);
    expect(showBand(INITIAL_STATE, facts(2, { hasClientData: false }), null)).toBe(false);
    expect(showBand({ ...INITIAL_STATE, bandHidden: true }, facts(2), null)).toBe(false);
  });
});
