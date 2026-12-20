import type { WorkflowId } from '../types.ts';
import type { PageFeatures } from './features.ts';

/**
 * Smart mode recognises a page from what its interface says when neither its address nor its
 * layout does. A small language model on the device turns `pageText` into a vector, which is
 * compared with one reference vector per task. Only interface labels and the address template
 * go into the text, as read by `extractFeatures`.
 */

/** The reference vectors smart mode compares a page with, and how sure it must be to answer. */
export interface TaskCentroids {
  tasks: readonly WorkflowId[];
  dim: number;
  /** The least lead of the best task over the next one at which a suggestion is given. */
  threshold: number;
  centroids: readonly (readonly number[])[];
}

export interface SmartGuess {
  task: WorkflowId;
  /** How far the best task leads the next one. */
  margin: number;
}

/** The short name each application went by when the reference vectors were made. */
const APP_WORD: Record<string, string> = { quickbooks: 'qbo' };

/** The text the model reads for a page: its address words, headings, selection, actions, menu. */
export function pageText(f: PageFeatures): string {
  const words = f.route
    .split('/')
    .filter((s) => s && !s.startsWith('{'))
    .join(' ');
  const by = (k: string) =>
    f.landmarks.filter((l) => l.startsWith(`${k}:`)).map((l) => l.slice(k.length + 1));
  return [
    `${APP_WORD[f.app] ?? f.app} page ${words}`,
    `headings: ${by('h').join('; ')}`,
    `selected: ${by('sel').join('; ')}`,
    `actions: ${[...by('button'), ...by('link'), ...by('combobox')].join('; ')}`,
    `menu: ${by('nav').join('; ')}`,
  ].join('\n');
}

/**
 * Picks the task whose reference vector is nearest a page's vector. Returns null when the page
 * is not clearly nearer one task than the next, so an uncertain page stays unassigned.
 */
export function guessTask(vector: ArrayLike<number>, model: TaskCentroids): SmartGuess | null {
  if (vector.length !== model.dim || model.centroids.length !== model.tasks.length) return null;
  let norm = 0;
  for (let i = 0; i < vector.length; i++) norm += (vector[i] as number) ** 2;
  norm = Math.sqrt(norm) || 1;
  const scores = model.centroids.map((c, t) => {
    let s = 0;
    for (let i = 0; i < c.length; i++) s += ((vector[i] as number) / norm) * (c[i] as number);
    return { task: model.tasks[t] as WorkflowId, s };
  });
  scores.sort((a, b) => b.s - a.s);
  const [best, next] = scores;
  if (!best || !next) return null;
  const margin = best.s - next.s;
  return margin >= model.threshold ? { task: best.task, margin } : null;
}
