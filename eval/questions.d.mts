export interface Turn {
  ask: string;
  kind: string[];
  /** Each must be there; a list is ways of writing the same figure. */
  says: (string | string[])[];
  never: string[];
}
export interface Case {
  name: string;
  scene: string;
  scope?: string;
  turns: Turn[];
}
export const SCENES: Record<string, unknown>;
export const CASES: Case[];
export const COUNT: number;
export function figuresOf(text: string): string[];
export function faults(
  expected: Turn,
  answer: { kind: string; lead: string; support: string[]; caution: string | null },
): string[];
