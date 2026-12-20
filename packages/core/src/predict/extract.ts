import {
  type Candidate,
  looksLikeAction,
  looksLikeOrg,
  type PageFeatures,
  type Region,
  routeTemplate,
  uiLabel,
} from './features.ts';

/** The parts of a page element the reader looks at. A DOM `Element` satisfies it. */
export interface ExtractNode {
  readonly tagName: string;
  getAttribute(name: string): string | null;
  readonly children: ArrayLike<ExtractNode>;
  readonly textContent: string | null;
}

export interface ExtractOptions {
  /**
   * Called with each candidate's visible text as it is read. Only the labelling tools use it, to
   * show a person which candidate is which; the text never becomes part of the features.
   */
  onCandidate?: (id: string, text: string) => void;
}

const MAX_NODES = 6000;
const MAX_LANDMARKS = 120;
const MAX_CANDIDATES = 30;
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas']);
/** Hidden controls and form values are never looked at. */
const FORM = new Set(['input', 'textarea', 'select', 'option']);

/** Below this many look-alike siblings, elements are treated as layout rather than records. */
const MIN_ROWS = 3;
/** Elements that are rows by nature, and boxes that count as rows only when styled alike. */
const ROW_TAGS = new Set(['tr', 'li', 'article', 'dt', 'dd']);
const BOX_TAGS = new Set(['div', 'section']);
/** Containers whose repeated children are the application's own controls. */
const CONTROL_LISTS = new Set(['tablist', 'menubar', 'menu', 'toolbar', 'radiogroup']);

/**
 * The children of a node that repeat as rows or cards (same tag and classes, at least
 * MIN_ROWS of them). Their text is the client's records: contacts, accounts, transactions.
 * Menus and the top bar are exempt, since their repeated items are the application's own.
 */
function repeatedChildren(
  node: ExtractNode,
  region: Region,
  role: string | null,
): Set<number> | null {
  if (region === 'navigation' || region === 'banner') return null;
  if (role && CONTROL_LISTS.has(role)) return null;
  const count = node.children.length;
  if (count < MIN_ROWS) return null;
  const keys: string[] = [];
  const tally = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const child = node.children[i] as ExtractNode;
    const tag = child.tagName.toLowerCase();
    const cls = (child.getAttribute('class') ?? '').trim();
    // Unstyled boxes side by side are page layout, not a list of records.
    const key = ROW_TAGS.has(tag) || (BOX_TAGS.has(tag) && cls) ? `${tag}.${cls}` : '';
    keys.push(key);
    if (key) tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  const rows = new Set<number>();
  for (let i = 0; i < count; i++) {
    const key = keys[i] as string;
    if (key && (tally.get(key) ?? 0) >= MIN_ROWS) rows.add(i);
  }
  return rows.size ? rows : null;
}

function regionOf(tag: string, role: string | null, current: Region): Region {
  if (tag === 'header' || role === 'banner') return 'banner';
  if (tag === 'nav' || role === 'navigation') return 'navigation';
  if (tag === 'main' || role === 'main') return 'main';
  if (tag === 'aside' || role === 'complementary') return 'complementary';
  if (tag === 'dialog' || role === 'dialog' || role === 'alertdialog') return 'dialog';
  return current;
}

function roleOf(tag: string, role: string | null): Candidate['role'] | null {
  if (role === 'combobox' || role === 'listbox') return 'combobox';
  if (tag === 'button' || role === 'button' || role === 'menuitem') return 'button';
  if (tag === 'a' || role === 'link' || role === 'tab') return 'link';
  if (/^h[1-3]$/.test(tag) || role === 'heading') return 'heading';
  return null;
}

/**
 * Reads the allowed fields of a page: its address template, short interface labels and the
 * shape of elements that might show the open client. Form values, hidden elements and long or
 * identifying text are never kept. The result is all a predictor ever sees.
 */
export function extractFeatures(
  app: string,
  host: string,
  pathname: string,
  root: ExtractNode,
  options: ExtractOptions = {},
): PageFeatures {
  const landmarks: string[] = [];
  const found: (Omit<Candidate, 'id' | 'order' | 'words'> & { text: string })[] = [];
  let seen = 0;

  const addLandmark = (kind: string, text: string | null) => {
    if (landmarks.length >= MAX_LANDMARKS) return;
    const raw = text?.replace(/\s+/g, ' ').trim() ?? '';
    // A heading that names an organisation still says something about the page: keep the
    // fact, mask the name.
    const label = raw && looksLikeOrg(raw) ? '[org]' : uiLabel(raw);
    if (label) landmarks.push(`${kind}:${label}`);
  };

  const walk = (node: ExtractNode, region: Region, depth: number, inRows: boolean) => {
    if (seen++ >= MAX_NODES) return;
    const tag = node.tagName.toLowerCase();
    if (SKIP.has(tag) || FORM.has(tag)) return;
    if (node.getAttribute('aria-hidden') === 'true' || node.getAttribute('hidden') !== null) return;
    const role = node.getAttribute('role');
    const here = regionOf(tag, role, region);
    const kind = roleOf(tag, role);

    if (kind) {
      const text = node.textContent;
      const current = node.getAttribute('aria-current');
      const selected =
        (current !== null && current !== 'false') || node.getAttribute('aria-selected') === 'true';
      if (inRows) {
        // A row of a list or table holds the client's records, not the application's wording.
      } else if (kind === 'heading') addLandmark('h', text);
      else if (selected) addLandmark('sel', text);
      // Many applications mark no main region; outside the menus, controls are the page's own.
      else if (here === 'main' || here === 'dialog' || here === 'other') addLandmark(kind, text);
      else if (here === 'navigation') addLandmark('nav', text);

      const raw = text?.replace(/\s+/g, ' ').trim() ?? '';
      const popup = (node.getAttribute('aria-haspopup') ?? 'false') !== 'false';
      const orgLike = looksLikeOrg(raw);
      // Plain menu links name sections, not clients; anything that opens a menu, reads like an
      // organisation, heads the page or sits in the top bar might show the client.
      if (
        raw &&
        (!inRows || here === 'banner') &&
        (popup || orgLike || kind === 'heading' || here === 'banner')
      ) {
        found.push({
          text: raw,
          role: kind,
          region: here,
          popup,
          depth,
          orgLike,
          action: !orgLike && looksLikeAction(raw),
        });
      }
      // The text of a control has been read; its inner elements add nothing.
      if (kind !== 'heading') return;
    }

    const rows = inRows ? null : repeatedChildren(node, here, role);
    for (let i = 0; i < node.children.length; i++) {
      walk(node.children[i] as ExtractNode, here, depth + 1, inRows || (rows?.has(i) ?? false));
    }
  };

  walk(root, 'other', 0, false);

  // Too many to keep: prefer the most client-like, then restore page order.
  const weight = (c: (typeof found)[number]) =>
    (c.orgLike ? 4 : 0) + (c.popup ? 2 : 0) + (c.region === 'banner' ? 1 : 0);
  const kept = found
    .map((c, index) => ({ c, index }))
    .sort((a, b) => weight(b.c) - weight(a.c) || a.index - b.index)
    .slice(0, MAX_CANDIDATES)
    .sort((a, b) => a.index - b.index);
  const candidates: Candidate[] = kept.map(({ c }, order) => {
    const id = `C${order + 1}`;
    options.onCandidate?.(id, c.text);
    return {
      id,
      role: c.role,
      region: c.region,
      popup: c.popup,
      depth: c.depth,
      order,
      words: c.text.split(' ').length,
      orgLike: c.orgLike,
      action: c.action,
    };
  });
  return { app, host: host.toLowerCase(), route: routeTemplate(pathname), landmarks, candidates };
}
