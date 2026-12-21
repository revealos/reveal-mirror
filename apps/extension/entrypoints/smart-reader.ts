import { extractFeatures, type PageFeatures } from '@mirror/core';

/**
 * Put into an accounting page by the background worker, only in smart mode and only when the
 * page's address and layout do not say which task it is for. It reads the page's short interface
 * labels and address template with the same reader the tests check, and returns them; the worker
 * adds which application it is. Names, amounts, form values and identifiers are never part of
 * what it returns, and nothing is left in the page. It reads only the page the worker named, so
 * a tab that has moved on, perhaps to an application smart mode may not read, is left alone.
 */
export default defineUnlistedScript((): PageFeatures | null => {
  // The worker names the page it means to read just before this runs. A page the tab has moved
  // to since then was never named, so it is not read.
  const expected = (globalThis as { __mirrorRead?: string }).__mirrorRead;
  delete (globalThis as { __mirrorRead?: string }).__mirrorRead;
  if (expected !== location.host + location.pathname + location.hash) return null;
  const features = extractFeatures('', location.host, location.pathname, document.body);
  // Client candidates are not needed to recognise the task.
  return { ...features, candidates: [] };
});
