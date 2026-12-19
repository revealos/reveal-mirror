import type { ProviderId, WorkflowId } from './types.ts';

/**
 * Page maps let Mirror recognise a kind of page by its layout when its address does not say
 * what the page is for. A page's layout is reduced to a short numeric signature built only from
 * element types, roles and layout class names: never text, values, links or other attributes.
 * Signatures of known pages ship with Mirror, so every install recognises the same pages.
 */

/** The parts of a page element Mirror looks at. A DOM `Element` satisfies it. */
export interface ShapeNode {
  readonly tagName: string;
  getAttribute(name: string): string | null;
  readonly children: ArrayLike<ShapeNode>;
}

/** A known kind of page: which application, which task, and its layout signature. */
export interface PageMap {
  provider: ProviderId;
  workflow: WorkflowId;
  signature: readonly number[];
}

const SIGNATURE_SIZE = 64;
const MAX_NODES = 4000;
const MAX_DEPTH = 14;
/** Elements whose contents say nothing about the page's layout. */
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas']);
/** Class names that look generated or carry data (digits, long hashes) are left out. */
const LAYOUT_CLASS = /^[a-z][a-z_-]{1,29}$/i;

/** One token for an element: its type, role and up to two layout class names. */
function nodeToken(node: ShapeNode): string {
  const tag = node.tagName.toLowerCase();
  const role = node.getAttribute('role');
  const classes = (node.getAttribute('class') ?? '')
    .split(/\s+/)
    .filter((c) => LAYOUT_CLASS.test(c))
    .sort()
    .slice(0, 2);
  return [tag, role && /^[a-z]+$/.test(role) ? `@${role}` : '', ...classes.map((c) => `.${c}`)]
    .filter(Boolean)
    .join('');
}

/**
 * Reduces a page to layout tokens: each element paired with its parent, which captures how the
 * page is built without anything written on it. Large pages are cut off, deepest parts first.
 */
export function shapeTokens(root: ShapeNode): string[] {
  const tokens = new Set<string>();
  let seen = 0;
  const walk = (node: ShapeNode, parent: string, depth: number) => {
    if (seen >= MAX_NODES || depth > MAX_DEPTH) return;
    seen++;
    const token = nodeToken(node);
    tokens.add(`${parent}>${token}`);
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i] as ShapeNode;
      if (!SKIP.has(child.tagName.toLowerCase())) walk(child, token, depth + 1);
    }
  };
  walk(root, '', 0);
  return [...tokens].sort();
}

/** 32-bit FNV-1a of a string, mixed with a seed so each signature slot hashes differently. */
function hash32(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return h >>> 0;
}

/**
 * A fixed-length signature of a set of tokens (MinHash). Two pages built the same way share
 * most slots even when their contents differ; unrelated pages share few.
 */
export function shapeSignature(tokens: readonly string[]): number[] {
  const out = new Array<number>(SIGNATURE_SIZE).fill(0xffffffff);
  for (const token of tokens) {
    for (let slot = 0; slot < SIGNATURE_SIZE; slot++) {
      const h = hash32(token, slot * 0x9e3779b1);
      if (h < (out[slot] as number)) out[slot] = h;
    }
  }
  return out;
}

/** Share of matching slots between two signatures: an estimate of how alike two layouts are. */
export function shapeSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

/** Similarity a page must reach before a map's task is used for it. */
export const PAGE_MAP_THRESHOLD = 0.75;

/**
 * The task of the known page this one most resembles, within the same application, or null
 * when none is alike enough.
 */
export function matchPageMap(
  signature: readonly number[],
  provider: ProviderId,
  maps: readonly PageMap[],
  threshold = PAGE_MAP_THRESHOLD,
): WorkflowId | null {
  let best: { workflow: WorkflowId; score: number } | null = null;
  for (const map of maps) {
    if (map.provider !== provider) continue;
    const score = shapeSimilarity(signature, map.signature);
    if (score >= threshold && (!best || score > best.score))
      best = { workflow: map.workflow, score };
  }
  return best?.workflow ?? null;
}
