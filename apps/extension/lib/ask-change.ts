/**
 * "What changed after we switched to weekly requests?" Answered with the same result the practice
 * review shows for a change being measured, and never with a figure of its own.
 */
import { type Answer, answer, type Months, NO_CONTEXT, type Operation } from './ask.ts';
import type { MirrorDB } from './db.ts';
import { clientText } from './explore.ts';
import { CAVEAT_TEXT, impactLine, type Measurement, measurements, STOP_TEXT } from './impact.ts';
import { clientsIn, eachClient, interpret } from './interpret.ts';
import { practiceHistory } from './metrics.ts';
import { practiceKeys } from './practice.ts';
import { CHANGE_LABELS } from './taking-part-words.ts';

/** Asks after a decision someone took, rather than after a month or a client. */
const AFTER_WE =
  /\b(after|since|when|once) (we|i) (\w+ed|began|brought|chose|cut|got|let|made|put|ran|set|sent|stopped|swapped|switched|took|went)\b/i;
const OF_A_CHANGE =
  /\b(did|has|have) .+\b(help(ed)?|pa(y|id) off|ma[dk]e (a|any) difference)\b|\b(impact|effect|result) of\b/i;
/** "Did the weekly requests work out?", and not "Which clients have we worked on?" */
const DID_IT_WORK =
  /(^|\bhow )(did|has|have) (?!.*\b(needs?|needed|take|taken|do|done|requires?|required|want|get|got|give|given|have|had)\b).+\bwork(ed)?( out)?\W*$/i;
/** Asks about a change whether or not one is found, so that saying none is measured answers it. */
const ONLY_A_CHANGE =
  /\bwhat(['’]s| has| have)? (changed|happened)\b|\bdid (it|this|that) help\b|\bany difference\b|\b(impact|effect|result) of\b/i;

const PLAIN = new Set(
  'the and was were are has have had did does what how much many that this with from into for our your after since when once changed change happened happen help helped work worked make made difference any impact effect result results clients client them they ask asked asking switched switch moved move started start stopped stop using used use new done time times day days week weeks month months quarter quarters year years long longer every last'.split(
    ' ',
  ),
);
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '').replace(/e$/, '');
/** Words that say which change is meant, without endings: "requests" and "request" are one. */
const words = (text: string) =>
  new Set((text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((w) => !PLAIN.has(w)).map(stem));

/** The question without the words of the changes themselves, so that any other name is left. */
const without = (text: string, decisions: readonly string[]) => {
  const own = new Set(
    decisions.flatMap((d) => (d.toLowerCase().match(/\p{L}{3,}/gu) ?? []).map(stem)),
  );
  return text
    .replace(AFTER_WE, '$1')
    .replace(/\p{L}{3,}/gu, (w) => (own.has(stem(w.toLowerCase())) ? '' : w));
};

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const monthName = (key: string | undefined) =>
  key ? MONTH.format(new Date(`${key}-15T12:00:00Z`)) : '';
const span = (keys: readonly string[]) =>
  keys.length > 1 ? `${monthName(keys[0])} to ${monthName(keys.at(-1))}` : monthName(keys[0]);

export const asksAfterChange = (text: string): boolean =>
  AFTER_WE.test(text) || OF_A_CHANGE.test(text) || DID_IT_WORK.test(text);

/** Asks how things moved, rather than how much there was. */
const MOVED =
  /\b(chang\w*|differen\w*|(less|more|fewer)(?! than ((their|its|the|our|a) )?(fees?|cost|charge|£|\d))|quicker|faster|slower|longer|shorter|better|worse|help\w*|work(ed)?( out)?(?=\W*$)|improv\w*|sav(e|ed|ing)|cut|reduc\w*|drop\w*|fall|fell|fallen|rise|rose|risen|up|down|impact|effect|result|(pay|paid) off)\b/i;
/** Operations with a figure of their own. */
const AMOUNTS = new Set<Operation['op']>(['figure', 'rank', 'part', 'both', 'pairs']);

const MONEY = /\b(profit\w*|margins?|contribut\w*|income|revenue|money)\b|£/i;
/** A question, and not a command. */
const ASKING = /^\W*((and|so|ok) )*(what|how|did|has|have|is|was|were|after|since|when|once)\b/i;

/** The answer from the changes being measured, or null when the question is about something else. */
export function changeAnswer(
  text: string,
  measured: readonly Measurement[],
  /** What the question is read as without them. A refusal, or a figure of its own, comes first. */
  read?: Operation,
  /** The months shown, and the key a client has in the practice's total. */
  at?: { months: Months; key: (client: string) => string },
): Answer | null {
  if (!asksAfterChange(text)) return null;
  // The verb of "since we cut" says what was changed, and not that a movement is asked for.
  const moved = MOVED.test(text.replace(AFTER_WE, ' '));
  // "Did it help to send a weekly email?" asks Mirror to send nothing.
  const sending = read?.op === 'refuse' && read.about === 'action';
  if (read?.op === 'refuse' && !(sending && moved && ASKING.test(text))) return null;
  const asked = words(text);
  const scored = measured
    .map((m) => ({
      m,
      n: [...words(`${m.action.decision} ${CHANGE_LABELS[m.action.measure.change]}`)].filter((w) =>
        asked.has(w),
      ).length,
    }))
    .sort((a, b) => b.n - a.n);
  const best = scored.filter((s) => s.n > 0 && s.n === scored[0]?.n).map((s) => s.m);
  const base = { slice: null, next: [], scope: 'The practice total' };
  const [only] = best;
  if (sending && !only) return null;
  if (at) {
    const rest = interpret(
      without(
        text,
        best.map((m) => m.action.decision),
      ),
      NO_CONTEXT,
      at.months.now,
    );
    // Someone Mirror does not know, and not part of the change: "since we moved to BrightPay".
    if (rest.op === 'no-client')
      return read?.op === 'no-client' && read.text !== rest.text ? answer(rest, at.months) : null;
    // A list, an amount of money or an amount of time has an answer of its own.
    if (rest.op === 'rank' || rest.op === 'pairs') return null;
    if (rest.op === 'figure' && MONEY.test(text)) return null;
    if (AMOUNTS.has(rest.op) && !moved) return null;
  }
  if (read && AMOUNTS.has(read.op) && !moved) return null;
  if (!only) {
    // "How much time has gone on Acme since we started?" has an answer of its own.
    if (!ONLY_A_CHANGE.test(text)) return null;
    return {
      ...base,
      kind: 'unknown',
      lead: 'Mirror is not measuring a change like that.',
      support: [
        measured.length
          ? `It is measuring: ${measured.map((m) => `“${m.action.decision}”`).join(', ')}.`
          : 'Write it down as an action in the practice review, then choose “Measure the impact”.',
      ],
      caution: null,
    };
  }
  if (best.length > 1)
    return {
      ...base,
      kind: 'clarify',
      lead: 'Which change do you mean?',
      support: best.map((m) => `“${m.action.decision}”`),
      caution: null,
    };
  const { action, result: r } = only;
  const plan = action.measure;
  const known = r.verdict !== 'insufficient';
  const asks = at ? clientsIn(eachClient(text), at.months.now).found : [];
  const [one] = asks;
  const single = plan.clients !== 'all' && plan.clients.length === 1 && asks.length === 1;
  if (at && one !== undefined && !(single && plan.clients[0] === at.key(one))) {
    const whom =
      plan.clients === 'all'
        ? 'the whole practice'
        : `${plan.clients.length} client${plan.clients.length === 1 ? '' : 's'}`;
    return {
      ...base,
      kind: 'unknown',
      lead: `Mirror measured “${action.decision}” for ${whom}, not for ${asks.length === 1 ? clientText(at.months.now, one) : 'each client'}.`,
      support: known ? [`For all of that work together: ${impactLine(plan, r)}`] : [],
      caution: null,
    };
  }
  return {
    ...base,
    kind: known ? 'answer' : 'unknown',
    lead: impactLine(plan, r),
    support: [
      `“${action.decision}”, ${span(r.months.before)} against ${span(r.months.after)}.`,
      ...(known ? r.caveats.map((c) => CAVEAT_TEXT[c]) : r.stops.map((s) => STOP_TEXT[s])),
    ],
    caution: known
      ? 'This is what was measured. It does not show that the change was the reason.'
      : null,
  };
}

/** The same, reading the changes from this Mirror. Null outside a practice owner's. */
export async function answerAboutChange(
  db: MirrorDB,
  text: string,
  now: number,
  read: Operation,
  months: Months,
): Promise<Answer | null> {
  if (!asksAfterChange(text)) return null;
  const history = await practiceHistory(db, now);
  if (!history) return null;
  const keys = await practiceKeys(db);
  const key = (client: string) => {
    const own = keys.get(client) ?? client;
    return history.joined.get(own) ?? own;
  };
  return changeAnswer(text, await measurements(db, history, now), read, { months, key });
}
