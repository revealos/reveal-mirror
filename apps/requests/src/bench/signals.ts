// What practices' corrections say about Mirror's own suggestions: which kinds of page to look at
// next. It only orders the work. A mapping changes in a reviewed version of Mirror, after the
// page has been reproduced and tested, however many practices gave the same answer.
import type { CorrectionBody, FamilyId, TaskAnswer } from './contract.ts';

/** Different practices an answer needs before it is listed at all. */
const LEAST_PRACTICES = 5;
/** Percent of practices that must give the same answer. */
const LEAST_AGREEMENT = 70;
/** This many times the practices of the period before is a sudden jump. */
const JUMP = 3;

export interface Signal {
  family: FamilyId;
  mapping: number;
  suggested: TaskAnswer;
  /** What most practices answered. */
  answer: TaskAnswer | 'unsupported';
  practices: number;
  /** Percent of them that gave that answer. */
  agreement: number;
  /** `conflict`: they disagree. `held`: too many at once to act on before another period. */
  state: 'agreed' | 'conflict' | 'held';
}

type About = Pick<Signal, 'family' | 'mapping' | 'suggested'>;
interface Votes {
  about: About;
  answers: Signal['answer'][];
}

/** One answer from each practice for each suggestion: its own most frequent, or none if tied. */
function votes(bodies: CorrectionBody[]): Map<string, Votes> {
  const all = new Map<string, Votes>();
  for (const { rows } of bodies) {
    const own = new Map<string, { about: About; counts: Map<Signal['answer'], number> }>();
    for (const { family, mapping, suggested, confirmed, reason, n } of rows) {
      // "I'm not sure" names no task, so it is no vote for one.
      if (reason === 'no_answer') continue;
      const key = [family, mapping, suggested].join('|');
      const at = own.get(key) ?? { about: { family, mapping, suggested }, counts: new Map() };
      own.set(key, at);
      const answer = reason === 'unsupported' ? 'unsupported' : confirmed;
      at.counts.set(answer, (at.counts.get(answer) ?? 0) + n);
    }
    for (const [key, { about, counts }] of own) {
      const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
      if (!first || first[1] === second?.[1]) continue;
      const at = all.get(key) ?? { about, answers: [] };
      all.set(key, at);
      at.answers.push(first[0]);
    }
  }
  return all;
}

/** `now` and `before` hold one body for each practice, for a period and the one before it. */
export function signals(now: CorrectionBody[], before: CorrectionBody[]): Signal[] {
  const earlier = votes(before);
  // A mapping nobody had yet has no earlier figure to have jumped from.
  const known = new Set([...earlier.values()].map((v) => v.about.mapping));
  return [...votes(now)]
    .filter(([, { answers }]) => answers.length >= LEAST_PRACTICES)
    .map(([key, { about, answers }]): Signal => {
      const counts = new Map<Signal['answer'], number>();
      for (const a of answers) counts.set(a, (counts.get(a) ?? 0) + 1);
      const [answer, most] = [...counts].sort(
        (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
      )[0] as [Signal['answer'], number];
      const practices = answers.length;
      const jumped =
        known.has(about.mapping) && practices >= JUMP * (earlier.get(key)?.answers.length ?? 0);
      const state =
        most * 100 < LEAST_AGREEMENT * practices ? 'conflict' : jumped ? 'held' : 'agreed';
      return {
        ...about,
        answer,
        practices,
        agreement: Math.round((100 * most) / practices),
        state,
      };
    })
    .sort((a, b) => b.practices - a.practices || (a.family < b.family ? -1 : 1));
}
