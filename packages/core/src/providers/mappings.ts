import type { FamilyId, TaskAnswer } from '../bench/contract.ts';

/** A task a mapping can give. `other` is what a page has without one. */
export type MappedTask = Exclude<TaskAnswer, 'other'>;

/** How a mapping was tried, on pages it was not made from. */
export interface Validation {
  /** `real`: pages of the application itself, on accounts we may use. */
  pages: 'real' | 'made-up';
  /** The day it was tried: "2027-02-16". */
  on: string;
  /** Accounts it was tried on, and those with every page right. */
  tried: number;
  right: number;
}

/** Every page of a kind is for one task. */
export interface Mapping {
  family: FamilyId;
  task: MappedTask;
  validation: Validation;
}

export interface MappingSet {
  version: number;
  mappings: readonly Mapping[];
}

export interface MappingList {
  /** The version in use. */
  current: number;
  /** Every version, oldest first. One is added and none is changed, so any can be gone back to. */
  sets: readonly MappingSet[];
}

/** A mapping that may ship: the type refuses one tried only on made-up pages. */
type Shipped = Mapping & { validation: { pages: 'real' } };

/**
 * The mappings Mirror uses. There are none yet: no kind of page has been tried on enough real pages
 * to say that all of them are for one task.
 *
 * To add one, collect pages from real accounts whose owners agreed, label what each was for, and
 * run `node scripts/lab/gate.mjs`. It tries the mapping on pages it was not made from and prints the
 * set to add here. A person reviews it like any other change.
 *
 * To go back, set `current` to the version before.
 */
export const MAPPINGS: {
  current: number;
  sets: readonly { version: number; mappings: readonly Shipped[] }[];
} = {
  current: 1,
  sets: [{ version: 1, mappings: [] }],
};

/** The task a version of the mappings gives a kind of page, or null when it gives none. */
export function mappedTask(
  family: FamilyId,
  { sets, current }: MappingList = MAPPINGS,
  version = current,
): MappedTask | null {
  const set = sets.find((s) => s.version === version);
  return set?.mappings.find((m) => m.family === family)?.task ?? null;
}

/** The version that gave a kind of page this task (null for none): the one in use, if it does. */
export function versionGiving(
  family: FamilyId,
  task: MappedTask | null,
  list: MappingList = MAPPINGS,
): number | null {
  const gives = (version: number) => mappedTask(family, list, version) === task;
  if (gives(list.current)) return list.current;
  return [...list.sets].reverse().find((s) => gives(s.version))?.version ?? null;
}
