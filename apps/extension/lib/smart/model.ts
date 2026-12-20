import type { TaskCentroids } from '@mirror/core';
import centroids from './centroids.json';

/**
 * One reference vector per task, made from demo-account pages whose task is known and from a
 * short description of each task, with the threshold at which smart mode answers. Below it, a
 * page is left unassigned rather than guessed.
 */
export const CENTROIDS = centroids as unknown as TaskCentroids;

/**
 * Names the model and the reference set together. Stored with every task smart mode recognises, so
 * time recognised by an older set can always be found again.
 */
export const MODEL_VERSION = 'granite-embedding-small-english-r2@1dc7835/tasks-2026-12-20';

let opening: Promise<void> | null = null;

/** Opens the hidden page that runs the model, unless it is already open. */
export function ensureModelPage(): Promise<void> {
  opening ??= (async () => {
    if (await browser.offscreen.hasDocument()) return;
    await browser.offscreen.createDocument({
      url: '/offscreen.html',
      reasons: ['WORKERS'],
      justification: 'Runs the on-device model that recognises pages for smart mode.',
    });
  })().finally(() => {
    opening = null;
  });
  return opening;
}
