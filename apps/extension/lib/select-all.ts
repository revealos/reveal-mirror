import type { FocusEvent } from 'react';

/** Selects what a box already holds when it opens, so that typing replaces it. */
export function selectAll(e: FocusEvent<HTMLInputElement>) {
  e.target.select();
}
