import type { PageMap } from '@mirror/core';

/**
 * Layout signatures of known pages, shipped with Mirror so that every install recognises the
 * same pages without sending anything anywhere. Used only when a page's address does not say
 * which task it is for. Entries are made with `scripts/capture-page-maps.mjs` on demo accounts
 * and hold no text from the page, only its layout signature.
 */
export const PAGE_MAPS: readonly PageMap[] = [];
