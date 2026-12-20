import { extractFeatures, type PageFeatures } from '@mirror/core';

/**
 * Put into an accounting page by the background worker, only in smart mode and only when the
 * page's address and layout do not say which task it is for. It reads the page's short interface
 * labels and address template with the same reader the tests check, and returns them; the worker
 * adds which application it is. Names, amounts, form values and identifiers are never part of
 * what it returns, and nothing is left in the page.
 */
export default defineUnlistedScript((): PageFeatures => {
  const features = extractFeatures('', location.host, location.pathname, document.body);
  // Client candidates are not needed to recognise the task.
  return { ...features, candidates: [] };
});
