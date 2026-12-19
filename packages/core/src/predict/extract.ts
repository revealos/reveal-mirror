import {
  type Candidate,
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

const MAX_NODES = 6000;
const MAX_LANDMARKS = 80;
const MAX_CANDIDATES = 30;
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas']);
/** Hidden controls and form values are never looked at. */
const FORM = new Set(['input', 'textarea', 'select', 'option']);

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
): PageFeatures {
  const landmarks: string[] = [];
  const candidates: Candidate[] = [];
  let seen = 0;

  const addLandmark = (kind: string, text: string | null) => {
    if (landmarks.length >= MAX_LANDMARKS) return;
    const raw = text?.replace(/\s+/g, ' ').trim() ?? '';
    // A heading that names an organisation still says something about the page: keep the
    // fact, mask the name.
    const label = raw && looksLikeOrg(raw) ? '[org]' : uiLabel(raw);
    if (label) landmarks.push(`${kind}:${label}`);
  };

  const walk = (node: ExtractNode, region: Region, depth: number) => {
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
      if (kind === 'heading') addLandmark('h', text);
      else if (selected) addLandmark('sel', text);
      else if (here === 'main' || here === 'dialog') addLandmark(kind, text);
      else if (here === 'navigation') addLandmark('nav', text);

      const raw = text?.replace(/\s+/g, ' ').trim() ?? '';
      const popup = (node.getAttribute('aria-haspopup') ?? 'false') !== 'false';
      const inChrome = here === 'banner' || here === 'navigation';
      if (raw && candidates.length < MAX_CANDIDATES && (inChrome || kind === 'heading' || popup)) {
        candidates.push({
          id: `C${candidates.length + 1}`,
          role: kind,
          region: here,
          popup,
          depth,
          order: candidates.length,
          words: raw.split(' ').length,
          orgLike: looksLikeOrg(raw),
        });
      }
      // The text of a control has been read; its inner elements add nothing.
      if (kind !== 'heading') return;
    }

    for (let i = 0; i < node.children.length; i++) {
      walk(node.children[i] as ExtractNode, here, depth + 1);
    }
  };

  walk(root, 'other', 0);
  return { app, host: host.toLowerCase(), route: routeTemplate(pathname), landmarks, candidates };
}
