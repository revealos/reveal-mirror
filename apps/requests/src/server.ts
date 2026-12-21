// The HTTP side of the requests service.
//
//   POST /mirror/v1/requests       a request from Mirror's form; 201 when kept
//   GET  /mirror/v1/requests.csv   every kept request, for the person who replies; needs the token
//   GET  /mirror/v1/health         200 when running
//   POST /mirror/v1/practice       read, write or close a practice's sealed month (see practice.ts)
//   POST /mirror/v1/shared         a practice owner's shared hours per activity (see shared.ts)
//   GET  /mirror/v1/shared.csv     every shared month, with sharers numbered; needs the token
//
// Request bodies are never written to the log. Sender addresses are used only to limit how often
// one address can send, are held in memory as a salted hash, and are forgotten within a day.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { checkPracticeCall, type PracticeStore } from './practice.ts';
import { checkSharedCall, type SharedStore, sharedCsv } from './shared.ts';
import { type Store, toCsv } from './store.ts';
import { checkRequest } from './validate.ts';

export interface Options {
  store: Store;
  /** Sealed practice totals. With none, the practice route is switched off. */
  practices?: PracticeStore;
  /** Hours per activity owners chose to share. With none, the shared route is switched off. */
  shared?: SharedStore;
  /** Bearer token for the CSV export. With none, the export is switched off. */
  exportToken?: string;
  /** Origins allowed to read responses, such as chrome-extension://<id>. Empty: any extension. */
  allowedOrigins?: string[];
  /** Called after a request is kept, with no personal details, such as to post a notice. */
  onReceived?: (summary: { kind: string; mode: string }) => void;
  limits?: { perWindow: number; windowMs: number; perDay: number };
  practiceLimits?: { perWindow: number; windowMs: number; perDay: number };
  now?: () => number;
}

const MAX_BODY = 16 * 1024;
const MAX_PRACTICE_BODY = 256 * 1024;
const EXTENSION_ORIGIN = /^(chrome-extension|extension):\/\/[a-z]{32}$/;

export function requestsServer(options: Options): Server {
  const { store, practices, shared, exportToken, allowedOrigins = [], onReceived } = options;
  const now = options.now ?? Date.now;
  const salt = randomBytes(16);

  const originAllowed = (origin: string | undefined): origin is string =>
    origin !== undefined &&
    (allowedOrigins.length ? allowedOrigins.includes(origin) : EXTENSION_ORIGIN.test(origin));

  const limiter = (limits: { perWindow: number; windowMs: number; perDay: number }) => {
    const seen = new Map<string, number[]>();
    return (req: IncomingMessage): boolean => {
      const forwarded = req.headers['x-forwarded-for'];
      const address =
        (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : undefined) ||
        req.socket.remoteAddress ||
        'unknown';
      const key = createHash('sha256').update(salt).update(address).digest('base64url');
      const t = now();
      const recent = (seen.get(key) ?? []).filter((at) => t - at < 86_400_000);
      if (seen.size > 50_000) seen.clear();
      const inWindow = recent.filter((at) => t - at < limits.windowMs).length;
      if (inWindow >= limits.perWindow || recent.length >= limits.perDay) {
        seen.set(key, recent);
        return true;
      }
      seen.set(key, [...recent, t]);
      return false;
    };
  };
  const tooMany = limiter(options.limits ?? { perWindow: 5, windowMs: 10 * 60_000, perDay: 20 });
  const tooManyPractice = limiter(
    options.practiceLimits ?? { perWindow: 120, windowMs: 10 * 60_000, perDay: 2_000 },
  );

  const send = (
    res: ServerResponse,
    status: number,
    body: string,
    headers: Record<string, string> = {},
  ) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(body);
  };

  const readBody = (req: IncomingMessage, max = MAX_BODY): Promise<string | null> =>
    new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on('data', (chunk: Buffer) => {
        size += chunk.length;
        // Past the limit the rest is read and dropped, so the answer can still be sent.
        if (size > max) resolve(null);
        else chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', () => resolve(null));
    });

  const tokenMatches = (header: string | undefined): boolean => {
    if (!exportToken || !header?.startsWith('Bearer ')) return false;
    const given = createHash('sha256').update(header.slice(7)).digest();
    const wanted = createHash('sha256').update(exportToken).digest();
    return timingSafeEqual(given, wanted);
  };

  return createServer(async (req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    const origin = req.headers.origin;
    const cors: Record<string, string> = originAllowed(origin)
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
      : { Vary: 'Origin' };

    try {
      if (path === '/mirror/v1/health' && req.method === 'GET') {
        return send(res, 200, '{"ok":true}');
      }

      if (path === '/mirror/v1/requests') {
        if (req.method === 'OPTIONS') {
          return send(res, 204, '', {
            ...cors,
            'Access-Control-Allow-Methods': 'POST',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
          });
        }
        if (req.method !== 'POST') return send(res, 405, '{"error":"method"}', { Allow: 'POST' });
        if (!originAllowed(origin)) return send(res, 403, '{"error":"origin"}', cors);
        const text = await readBody(req);
        if (text === null) {
          return send(res, 413, '{"error":"too large"}', { ...cors, Connection: 'close' });
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return send(res, 400, '{"error":"not json"}', cors);
        }
        const checked = checkRequest(parsed);
        if (!checked.ok) {
          return send(
            res,
            400,
            JSON.stringify({ error: 'invalid', fields: checked.problems }),
            cors,
          );
        }
        if (tooMany(req))
          return send(res, 429, '{"error":"too many"}', { ...cors, 'Retry-After': '600' });
        const stored = await store.add(checked.request, new Date(now()));
        onReceived?.({ kind: stored.kind, mode: stored.mode });
        return send(res, 201, JSON.stringify({ ok: true }), cors);
      }

      if (path === '/mirror/v1/practice' && practices) {
        if (req.method === 'OPTIONS') {
          return send(res, 204, '', {
            ...cors,
            'Access-Control-Allow-Methods': 'POST',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
          });
        }
        if (req.method !== 'POST') return send(res, 405, '{"error":"method"}', { Allow: 'POST' });
        if (!originAllowed(origin)) return send(res, 403, '{"error":"origin"}', cors);
        const text = await readBody(req, MAX_PRACTICE_BODY);
        if (text === null) {
          return send(res, 413, '{"error":"too large"}', { ...cors, Connection: 'close' });
        }
        let call: ReturnType<typeof checkPracticeCall> = null;
        try {
          call = checkPracticeCall(JSON.parse(text));
        } catch {
          call = null;
        }
        if (!call) return send(res, 400, '{"error":"invalid"}', cors);
        if (tooManyPractice(req)) {
          return send(res, 429, '{"error":"too many"}', { ...cors, 'Retry-After': '600' });
        }
        const answer = await practices.handle(call);
        return send(res, answer.status, JSON.stringify(answer.body), cors);
      }

      if (path === '/mirror/v1/shared' && shared) {
        if (req.method === 'OPTIONS') {
          return send(res, 204, '', {
            ...cors,
            'Access-Control-Allow-Methods': 'POST',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
          });
        }
        if (req.method !== 'POST') return send(res, 405, '{"error":"method"}', { Allow: 'POST' });
        if (!originAllowed(origin)) return send(res, 403, '{"error":"origin"}', cors);
        const text = await readBody(req);
        if (text === null) {
          return send(res, 413, '{"error":"too large"}', { ...cors, Connection: 'close' });
        }
        let call: ReturnType<typeof checkSharedCall> = null;
        try {
          call = checkSharedCall(JSON.parse(text));
        } catch {
          call = null;
        }
        if (!call) return send(res, 400, '{"error":"invalid"}', cors);
        if (tooManyPractice(req)) {
          return send(res, 429, '{"error":"too many"}', { ...cors, 'Retry-After': '600' });
        }
        const answer = await shared.handle(call);
        return send(res, answer.status, JSON.stringify(answer.body), cors);
      }

      if (path === '/mirror/v1/shared.csv' && shared && req.method === 'GET') {
        if (!tokenMatches(req.headers.authorization)) return send(res, 401, '{"error":"token"}');
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="mirror-shared-hours.csv"',
          'Cache-Control': 'no-store',
        });
        return res.end(sharedCsv(await shared.all()));
      }

      if (path === '/mirror/v1/requests.csv' && req.method === 'GET') {
        if (!tokenMatches(req.headers.authorization)) return send(res, 401, '{"error":"token"}');
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="mirror-requests.csv"',
          'Cache-Control': 'no-store',
        });
        return res.end(toCsv(await store.all()));
      }

      return send(res, 404, '{"error":"not found"}');
    } catch {
      return send(res, 500, '{"error":"server"}', cors);
    }
  });
}
