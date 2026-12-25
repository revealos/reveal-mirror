import type { Selection } from '@mirror/core';
import type { Against, Context, Months, Operation, Period } from './ask.ts';
import { questionFor } from './did-you-mean.ts';
import { type Measure, phraseFor } from './explore.ts';

/**
 * What a typed question was taken to mean, in plain words, and the likeliest things it might have
 * meant instead. Pressing one answers that in its place, so a wrong reading is seen and put right
 * with one press, and what is asked next follows from the right one.
 */
export interface Understood {
  /** The question that was answered. */
  text: string;
  changes: { text: string; operation: Operation }[];
}

const MOST = 3;

/** What each measure is most often mistaken for. */
const MISTAKEN: Record<Measure, Measure> = {
  hours: 'labour',
  labour: 'hours',
  fees: 'contribution',
  rate: 'contribution',
  contribution: 'hours',
  margin: 'contribution',
};
const INSTEAD: Record<Measure, string> = {
  hours: 'Time',
  labour: 'Cost of the time',
  fees: 'Fees',
  rate: 'Fee per hour',
  contribution: 'Profit after labour',
  margin: 'Margin',
};
const AGAINST: Record<Against, string> = {
  before: 'Against the month before',
  year: 'Against last year',
  usual: 'Against a usual month',
};

/** The same question of something else. What was taken for granted no longer holds. */
function over(o: Operation, change: Record<string, unknown>): Operation {
  const { premise: _, assumed: __, ...rest } = o as Record<string, unknown>;
  return { ...rest, ...change } as unknown as Operation;
}

const same = (a: Selection, b: Selection) =>
  a.client === b.client && a.service === b.service && a.activity === b.activity;
const isAll = (w: Selection) => Object.keys(w).length === 0;

/** Null where there is nothing useful to say, such as when the question was not followed. */
export function understood(
  question: string,
  o: Operation,
  before: Context,
  months: Months,
): Understood | null {
  const month = months.now;
  const text = questionFor(o, month);
  if (!text) return null;
  const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const changes: Understood['changes'] = [];
  const add = (label: string, operation: Operation) => {
    const says = questionFor(operation, month);
    if (says && says !== text && !changes.some((c) => c.text === label))
      changes.push({ text: label, operation });
  };
  // What it is about is what is most often taken wrongly, and mostly in a question that follows on.
  if ('where' in o) {
    const { where } = o;
    const { client, ...part } = where;
    const spoken = before.focus && !isAll(before.focus) ? before.focus : before.where;
    if (isAll(where)) {
      if (!isAll(spoken)) add(capital(phraseFor(month, spoken)), over(o, { where: spoken }));
    } else {
      if (client !== undefined && !isAll(part))
        add('All their work', over(o, { where: { client } }));
      if (!same(spoken, where) && !isAll(spoken))
        add(capital(phraseFor(month, spoken)), over(o, { where: spoken }));
      add(
        client === undefined ? 'The whole practice' : 'All clients',
        over(o, { where: isAll(part) || client === undefined ? {} : part }),
      );
    }
  }
  if ('measure' in o && o.op !== 'part')
    add(INSTEAD[MISTAKEN[o.measure]], over(o, { measure: MISTAKEN[o.measure] }));
  if ('period' in o) {
    const other: Period = o.period === 'now' ? 'before' : 'now';
    const there = months[other];
    if (there) add(there.title, over(o, { period: other }));
  }
  if ('to' in o && o.to) {
    const to: Against = o.to === 'before' ? 'usual' : 'before';
    if (to === 'before' ? months.before : months.usual?.length === 3)
      add(AGAINST[to], over(o, { to }));
  }
  if ('worst' in o) add('The other end of the list', over(o, { worst: !o.worst }));
  const shown = changes.slice(0, MOST);
  // Said again only if it adds something.
  return letters(text) === letters(question) && shown.length === 0
    ? null
    : { text, changes: shown };
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
