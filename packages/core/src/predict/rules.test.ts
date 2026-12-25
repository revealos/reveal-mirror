import { describe, expect, it } from 'vitest';
import type { ReassignFact } from '../corrections.ts';
import type { MappingList } from '../providers/mappings.ts';
import type { WorkflowId } from '../types.ts';
import {
  type ConfirmTaskFact,
  type FamilyAnswer,
  type ForgetFact,
  type TaskRuleFact,
  taskRules,
} from './rules.ts';

/** True only when the two lists of names are the same. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// Checked by the compiler: a rule has these fields and no other, so it cannot hold a client.
const RULE_FIELDS: Same<
  keyof TaskRuleFact,
  'kind' | 'id' | 'ts' | 'provider' | 'family' | 'from' | 'to' | 'mapping'
> = true;
const CONFIRM_FIELDS: Same<
  keyof ConfirmTaskFact,
  'kind' | 'id' | 'ts' | 'provider' | 'family' | 'suggested' | 'answer'
> = true;

const rule = (ts: number, to: WorkflowId, more: Partial<TaskRuleFact> = {}): TaskRuleFact => ({
  kind: 'task-rule',
  id: `r${ts}`,
  ts,
  provider: 'xero',
  family: 'xero_files',
  from: 'other',
  to,
  mapping: 1,
  ...more,
});
const answer = (ts: number, task: WorkflowId | null): FamilyAnswer => ({
  ts,
  family: 'xero_files',
  task,
});
const files = { provider: 'xero', family: 'xero_files', workflow: 'other', start: 100 } as const;

describe('taskRules', () => {
  it('has no field for a client', () => {
    expect([RULE_FIELDS, CONFIRM_FIELDS]).toEqual([true, true]);
  });

  it('suggests for later time on the same pages of the same application, and no other', () => {
    const rules = taskRules([rule(10, 'purchases')], []);
    expect(rules.about(files)).toMatchObject({ to: 'purchases', asks: null });
    expect(rules.about({ ...files, start: 9 })).toBeNull();
    expect(rules.about({ ...files, family: 'xero_home' })).toBeNull();
    expect(rules.about({ ...files, provider: 'quickbooks', family: 'quickbooks_home' })).toBeNull();
    expect(rules.about({ ...files, provider: 'quickbooks' })).toBeNull();
    // Time that already has a task, or whose page is not known.
    expect(rules.about({ ...files, workflow: 'sales' })).toBeNull();
    expect(rules.about({ provider: 'xero', workflow: 'other', start: 100 })).toBeNull();
  });

  it('is undone by withdrawing it', () => {
    const facts = [rule(10, 'purchases'), { kind: 'withdraw', id: 'w', ts: 20, target: 'r10' }];
    expect(taskRules(facts, []).all).toEqual([]);
  });

  it('asks while the last two answers disagree, then follows the newer', () => {
    const facts = [rule(10, 'purchases'), rule(20, 'sales')];
    expect(taskRules(facts, []).about(files)).toMatchObject({ to: 'sales', asks: 'disagree' });
    expect(taskRules(facts, [answer(30, 'sales')]).about(files)).toMatchObject({
      to: 'sales',
      asks: null,
    });
    expect(taskRules([...facts, rule(30, 'sales')], []).about(files)?.asks).toBeNull();
    // Said the first thing twice more: the second is the one that goes.
    const back = taskRules(facts, [answer(30, 'purchases'), answer(40, 'purchases')]);
    expect(back.about(files)).toMatchObject({ to: 'purchases', asks: null });
  });

  it('is dropped after two later answers that contradict it, not after one', () => {
    const facts = [rule(10, 'purchases')];
    expect(taskRules(facts, [answer(5, 'sales'), answer(20, 'sales')]).all).toHaveLength(1);
    expect(taskRules(facts, [answer(20, 'sales'), answer(30, 'tax')]).all).toEqual([]);
    // One press that answered for several days is one answer.
    expect(taskRules(facts, [answer(20, 'sales'), answer(20, 'sales')]).all).toHaveLength(1);
  });

  it('counts an undone fill only against a rule for the task that was undone', () => {
    const undone = (ts: number, rejected: WorkflowId) => ({ ...answer(ts, null), rejected });
    const facts = [rule(10, 'purchases')];
    expect(taskRules(facts, [undone(20, 'sales'), undone(30, 'sales')]).all).toHaveLength(1);
    expect(taskRules(facts, [undone(20, 'purchases'), undone(30, 'purchases')]).all).toEqual([]);
  });

  it('goes when every answer given with it has been undone', () => {
    const given = (id: string, ts: number): ReassignFact => ({
      kind: 'reassign',
      id,
      ts,
      cell: { day: 0, orgKey: 'xero.a', workflow: 'other' },
      orgKey: 'xero.a',
      workflow: 'purchases',
    });
    const undo = (target: string) => ({ kind: 'withdraw', id: `undo-${target}`, ts: 20, target });
    const facts = [rule(10, 'purchases'), given('a', 10), given('b', 10), given('c', 5)];
    expect(taskRules(facts, []).all).toHaveLength(1);
    expect(taskRules([...facts, undo('a')], []).all).toHaveLength(1);
    expect(taskRules([...facts, undo('a'), undo('b')], []).all).toEqual([]);
    // An answer from another time is not the one it was made with.
    expect(taskRules([...facts, undo('c')], []).all).toHaveLength(1);
    expect(taskRules([rule(10, 'purchases'), given('c', 5), undo('c')], []).all).toHaveLength(1);
  });

  it('counts "none of these fits" against it, and "not sure" for nothing', () => {
    const said = (ts: number, a: ConfirmTaskFact['answer']): ConfirmTaskFact => ({
      kind: 'confirm-task',
      id: `c${ts}`,
      ts,
      provider: 'xero',
      family: 'xero_files',
      suggested: 'other',
      answer: a,
    });
    const facts = [rule(10, 'purchases')];
    expect(taskRules([...facts, said(20, 'unsure'), said(30, 'unsure')], []).all).toHaveLength(1);
    expect(taskRules([...facts, said(20, 'unsupported'), said(30, 'unsupported')], []).all).toEqual(
      [],
    );
  });

  it('forgets everything up to a reset, and learns again after it', () => {
    const forget: ForgetFact = { kind: 'forget-learning', id: 'f', ts: 50 };
    expect(taskRules([rule(10, 'purchases'), forget], []).all).toEqual([]);
    const again = taskRules(
      [rule(10, 'purchases'), forget, rule(60, 'sales')],
      [answer(20, 'tax'), answer(30, 'tax')],
    );
    expect(again.all).toMatchObject([{ to: 'sales', asks: null, ids: ['r60'] }]);
  });

  it('asks again when Mirror’s own mapping for those pages changes, and only for those', () => {
    const validation = { pages: 'made-up' as const, on: '2026-12-01', tried: 5, right: 5 };
    const next: MappingList = {
      current: 2,
      sets: [
        { version: 1, mappings: [] },
        { version: 2, mappings: [{ family: 'xero_files', task: 'sales', validation }] },
      ],
    };
    const home = rule(10, 'practice', { id: 'home', family: 'xero_home' });
    const facts = [rule(10, 'purchases'), home];
    const after = taskRules(facts, [], next);
    expect(after.about(files)?.asks).toBe('changed');
    expect(after.about({ ...files, family: 'xero_home' })?.asks).toBeNull();
    // Gone back to the version before, and answered again.
    expect(taskRules(facts, [], { ...next, current: 1 }).about(files)?.asks).toBeNull();
    const again = taskRules([...facts, rule(20, 'tax', { mapping: 2 })], [], next);
    expect(again.about(files)).toMatchObject({ to: 'tax', asks: null });
    // A version no longer in the list cannot be compared.
    expect(taskRules([rule(10, 'tax', { mapping: 9 })], []).about(files)?.asks).toBe('changed');
  });
});
