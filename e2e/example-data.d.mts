import type { Observation } from '@mirror/core';

export const A: string;
export const B: string;
export function stretch(
  start: number,
  minutes: number,
  orgKey: string | null,
  workflow: string,
): Observation[];
export function keyOf(date: Date): string;
export function example(now: number): {
  observations: Observation[];
  facts: { kind: string; id: string; ts: number }[];
  clients: { orgKey: string; ref: number; firstSeen: number; label: string }[];
  fees: { orgKey: string; feePence: number; set: string }[];
  meta: Record<string, unknown>;
};
