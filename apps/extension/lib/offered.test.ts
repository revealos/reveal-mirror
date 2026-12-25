import { expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { type Advise, adviceAnswer, asksForAdvice, NOTHING_KNOWN } from './advice.ts';
import {
  type Answer,
  answer,
  type Context,
  contextAfter,
  NO_CONTEXT,
  OPENERS,
  TIME_OPENERS,
} from './ask.ts';
import { interpret } from './interpret.ts';
import { monthsOf, type Scene } from './made-up.ts';

const NOW = Date.UTC(2026, 11, 23, 10);

interface Press {
  question: string;
  context: Context;
  last: Advise | null;
}

/** Every question offered as a button is read the same way as a typed one, so each has to be known. */
it.each(Object.keys(SCENES))('understands every question it offers: %s', (name) => {
  const scene = (SCENES as unknown as Record<string, Scene>)[name] as Scene;
  const lost = new Set<string>();
  for (const scope of ['device', 'practice'] as const) {
    const months = monthsOf(scene, scope);
    const clients = months.now.profit.input.clients.slice(0, 2);
    const starts = [{}, ...clients.map((c) => ({ client: c.client }))];
    const waiting: Press[] = starts.flatMap((where) =>
      [...OPENERS, ...TIME_OPENERS].map((question) => ({
        question,
        context: { ...NO_CONTEXT, where },
        last: null,
      })),
    );
    const pressed = new Set<string>();
    for (let press = waiting.shift(); press; press = waiting.shift()) {
      const { question, context, last } = press;
      const key = JSON.stringify(press);
      if (pressed.has(key)) continue;
      pressed.add(key);
      const operation = interpret(question, context, months.now, NOW);
      const advice = asksForAdvice(question, context, months, last, NOW);
      let a: Answer;
      let after = context;
      if (advice && 'answer' in advice) a = advice.answer;
      else if (advice) {
        a = adviceAnswer(months, advice, NOTHING_KNOWN);
        const where = a.kind === 'refused' ? {} : (a.focus ?? advice.where);
        after = {
          operation: { op: 'figure', measure: 'contribution', where, period: 'now' },
          where,
          focus: null,
        };
      } else {
        if (operation.op === 'unclear' || operation.op === 'no-client') lost.add(question);
        a = answer(operation, months);
        after = contextAfter(operation, a, context);
      }
      const next = advice && !('answer' in advice) ? advice : null;
      for (const q of a.next) waiting.push({ question: q, context: after, last: next });
    }
    expect(pressed.size).toBeLessThan(5000);
  }
  expect([...lost]).toEqual([]);
});
