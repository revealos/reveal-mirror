// Checks a request exactly as Mirror's form sends it. Anything else is refused, so the service
// never stores a field the form does not show.

export interface MirrorRequest {
  schema: 'mirror-request/1';
  kind: 'review' | 'setup' | 'question';
  mode: 'video' | 'callback' | 'email';
  source: string;
  name: string;
  email?: string;
  phone?: string;
  bestTime?: string;
  practice?: string;
  role?: string;
  teamSize?: string;
  topics?: string[];
  message?: string;
  research: boolean;
  mirrorVersion: string;
}

export type Checked = { ok: true; request: MirrorRequest } | { ok: false; problems: string[] };

const KINDS = new Set(['review', 'setup', 'question']);
const MODES = new Set(['video', 'callback', 'email']);

/** Longest accepted value of each text field. */
const LIMITS: Record<string, number> = {
  source: 40,
  name: 100,
  email: 254,
  phone: 40,
  bestTime: 40,
  practice: 120,
  role: 60,
  teamSize: 40,
  message: 4000,
  mirrorVersion: 20,
};
const MAX_TOPICS = 12;
const MAX_TOPIC = 80;

const FIELDS = new Set([
  'schema',
  'kind',
  'mode',
  'source',
  'research',
  'topics',
  ...Object.keys(LIMITS),
]);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()-]{6,40}$/;
const SOURCE = /^[a-z0-9-]+$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
// Control characters other than line breaks and tabs.
const CONTROL = {
  test: (text: string): boolean =>
    [...text].some((ch) => {
      const code = ch.charCodeAt(0);
      return (code < 32 && ch !== '\n' && ch !== '\r' && ch !== '\t') || code === 127;
    }),
};

export function checkRequest(value: unknown): Checked {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, problems: ['not an object'] };
  }
  const body = value as Record<string, unknown>;
  const problems: string[] = [];

  for (const key of Object.keys(body)) if (!FIELDS.has(key)) problems.push(`unknown field ${key}`);
  if (body.schema !== 'mirror-request/1') problems.push('schema');
  if (typeof body.kind !== 'string' || !KINDS.has(body.kind)) problems.push('kind');
  if (typeof body.mode !== 'string' || !MODES.has(body.mode)) problems.push('mode');
  if (typeof body.research !== 'boolean') problems.push('research');

  for (const [key, max] of Object.entries(LIMITS)) {
    const v = body[key];
    if (v === undefined) continue;
    if (typeof v !== 'string' || v.trim() === '' || v.length > max) problems.push(key);
    else if (CONTROL.test(v) || (key !== 'message' && /[\r\n]/.test(v))) problems.push(key);
  }
  if (typeof body.name !== 'string') problems.push('name');
  if (typeof body.source !== 'string' || !SOURCE.test(body.source)) problems.push('source');
  if (typeof body.mirrorVersion !== 'string' || !VERSION.test(body.mirrorVersion)) {
    problems.push('mirrorVersion');
  }
  if (body.email !== undefined && !(typeof body.email === 'string' && EMAIL.test(body.email))) {
    problems.push('email');
  }
  if (body.phone !== undefined && !(typeof body.phone === 'string' && PHONE.test(body.phone))) {
    problems.push('phone');
  }
  if (body.mode === 'callback' ? body.phone === undefined : body.email === undefined) {
    problems.push(body.mode === 'callback' ? 'phone' : 'email');
  }
  if (body.topics !== undefined) {
    const t = body.topics;
    if (
      !Array.isArray(t) ||
      t.length === 0 ||
      t.length > MAX_TOPICS ||
      t.some(
        (x) => typeof x !== 'string' || x.trim() === '' || x.length > MAX_TOPIC || CONTROL.test(x),
      )
    ) {
      problems.push('topics');
    }
  }

  if (problems.length) return { ok: false, problems: [...new Set(problems)] };
  return { ok: true, request: body as unknown as MirrorRequest };
}
