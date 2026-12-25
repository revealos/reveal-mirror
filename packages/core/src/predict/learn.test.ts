import { describe, expect, it } from 'vitest';
import { type Lesson, learnClients, learnTasks, type NoClient, type NoTask } from './learn.ts';

const between = (before: string | null, after: string | null): NoClient => ({
  provider: 'dext',
  before,
  after,
});
const answers = (n: number, of: NoClient, answer: string | null, from = 0) =>
  Array.from({ length: n }, (_, i): Lesson<NoClient, string> => ({ ts: from + i, of, answer }));

describe('learnClients', () => {
  it('suggests the client before the time until it knows better, and is not sure', () => {
    expect(learnClients([]).guess(between('a', null))).toEqual({
      value: 'a',
      cue: 'before',
      right: 0,
      tried: 0,
      sure: false,
    });
    expect(learnClients([]).guess(between('a', 'b'))?.value).toBe('a');
    expect(learnClients([]).guess(between(null, null))).toBeNull();
  });

  it('learns that the client opened afterwards is the right one', () => {
    const learned = learnClients(answers(5, between('a', 'b'), 'b'));
    expect(learned.guess(between('c', 'd'))).toMatchObject({ value: 'd', cue: 'after' });
  });

  it('learns the client an application is used for', () => {
    const learned = learnClients(answers(6, between('a', null), 'z'));
    expect(learned.guess(between('b', null))).toMatchObject({ value: 'z', cue: 'usual' });
  });

  it('becomes sure only after enough right answers in the same application', () => {
    const of = between('a', 'a');
    expect(learnClients(answers(4, of, 'a')).guess(of)?.sure).toBe(false);
    expect(learnClients(answers(5, of, 'a')).guess(of)?.sure).toBe(true);
    const elsewhere = { ...of, provider: 'brightpay' as const };
    expect(learnClients(answers(9, of, 'a')).guess(elsewhere)?.sure).toBe(false);
  });

  it('stops being sure once it has been wrong, and follows a change', () => {
    const of = between('a', 'a');
    const right = answers(8, of, 'a');
    const wrong = learnClients([...right, ...answers(2, of, 'b', 100)]);
    expect(wrong.guess(of)?.sure).toBe(false);
    const changed = learnClients([...right, ...answers(20, of, 'b', 100)]);
    expect(changed.guess(of)?.value).toBe('b');
  });

  it('is not sure when two likely cues disagree', () => {
    // Usually z, whichever client was open before; then the client before starts to be right.
    const lessons = [
      ...answers(10, between('z', null), 'z'),
      ...answers(1, between('q', null), 'q', 50),
    ];
    const guess = learnClients(lessons).guess(between('q', null));
    expect(guess?.sure).toBe(false);
  });

  it('is sure of a cue that has won the same disagreement before', () => {
    // Mostly a, so a is the usual client; b is right whenever it was open on both sides.
    const lessons = Array.from({ length: 12 }, (_, i): Lesson<NoClient, string> => {
      const client = i % 3 === 2 ? 'b' : 'a';
      return { ts: i, of: between(client, client), answer: client };
    });
    expect(learnClients(lessons.slice(0, 5)).guess(between('b', 'b'))?.sure).toBe(false);
    expect(learnClients(lessons).guess(between('b', 'b'))).toMatchObject({
      value: 'b',
      sure: true,
    });
  });

  it('counts an answer of none against its guess', () => {
    const of = between('a', 'a');
    const learned = learnClients(answers(6, of, null));
    expect(learned.guess(of)).toBeNull();
    // Once it had stopped guessing there was nothing more to be wrong about.
    expect(learned.record.right).toBe(0);
    expect(learned.record.tried).toBeGreaterThan(0);
  });

  it('judges each guess before it learns the answer, whatever order answers come in', () => {
    const lessons = [
      ...answers(3, between('a', 'b'), 'b'),
      ...answers(3, between('a', 'b'), 'b', 10),
    ];
    const learned = learnClients([...lessons].reverse());
    expect(learned.record).toEqual(learnClients(lessons).record);
    expect(learned.record.tried).toBe(6);
    // The first guess was the client before, which was wrong.
    expect(learned.record.right).toBeLessThan(6);
  });
});

describe('learnTasks', () => {
  const of = (client: string | null): NoTask => ({ provider: 'zoho_books', client });
  it('suggests nothing until told, then the last task for the client or application', () => {
    expect(learnTasks([]).guess(of('a'))).toBeNull();
    const learned = learnTasks([
      { ts: 1, of: of('a'), answer: 'payroll' },
      { ts: 2, of: of('b'), answer: 'bank_reconciliation' },
      { ts: 3, of: of('c'), answer: 'bank_reconciliation' },
    ]);
    expect(learned.guess(of('a'))?.value).toBe('payroll');
    expect(learned.guess(of('d'))?.value).toBe('bank_reconciliation');
    expect(learned.guess(of(null))?.value).toBe('bank_reconciliation');
  });
});
