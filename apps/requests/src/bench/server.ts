// The HTTP side of the comparison service.
//
//   POST /mirror/v1/benchmarks/contribute   join, put, drop or leave (see contract.ts)
//   GET  /mirror/v1/benchmarks/releases     the published summaries, the same for everyone
//   GET  /mirror/v1/health                  200 when running
//
// A token lets a practice change its own figures and reads nothing back. Nothing here gives out a
// contribution, and an operator's commands have no address: they run on the host (operator.ts).
// What arrives is never written to the log or repeated in an answer.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { originCheck, PREFLIGHT, readBody, send } from '../http.ts';
import { type Limits, limiter } from '../limiter.ts';
import { type Call, checkCall } from './contract.ts';
import type { BenchStore } from './store.ts';

export interface Options {
  store: BenchStore;
  /**
   * The header in which the proxy in front gives the caller's address, such as x-real-ip. Name only
   * one the proxy always writes itself, or a caller could choose its own. Unset: the connection's.
   */
  addressHeader?: string;
  /** Origins allowed to call, such as chrome-extension://<id>. Empty: any extension. */
  allowedOrigins?: string[];
  limits?: Limits;
  now?: () => number;
}

const MAX_BODY = 8 * 1024;
const CONTRIBUTE = '/mirror/v1/benchmarks/contribute';
const METHODS: Record<string, string> = {
  [CONTRIBUTE]: 'POST',
  '/mirror/v1/benchmarks/releases': 'GET',
  '/mirror/v1/health': 'GET',
};

export function benchServer(options: Options): Server {
  const { store, now = Date.now } = options;
  const addressHeader = options.addressHeader?.toLowerCase();
  const originAllowed = originCheck(options.allowedOrigins ?? []);
  const limits = options.limits ?? { perWindow: 60, windowMs: 10 * 60_000, perDay: 500 };
  const [contributing, reading] = [limiter(limits, now), limiter(limits, now)];
  setInterval(() => {
    contributing.sweep();
    reading.sweep();
  }, 3_600_000).unref();

  const address = (req: IncomingMessage): string => {
    const given = addressHeader ? req.headers[addressHeader] : undefined;
    return String(given ?? '').trim() || req.socket.remoteAddress || 'unknown';
  };

  return createServer(async (req, res) => {
    const [path = '', query] = (req.url ?? '/').split('?');
    const origin = req.headers.origin;
    const cors: Record<string, string> = originAllowed(origin)
      ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
      : { Vary: 'Origin' };
    try {
      const method = Object.hasOwn(METHODS, path) ? METHODS[path] : undefined;
      if (!method) return send(res, 404, '{"error":"not found"}');
      if (path === CONTRIBUTE && req.method === 'OPTIONS')
        return send(res, 204, '', { ...cors, ...PREFLIGHT });
      if (req.method !== method) return send(res, 405, '{"error":"method"}', { Allow: method });
      // There is nothing to ask for: everyone gets the same answer, and picks from it themselves.
      if (query !== undefined) return send(res, 400, '{"error":"query"}', cors);
      if (path === '/mirror/v1/health') return send(res, 200, '{"ok":true}');

      const tooMany = () =>
        send(res, 429, '{"error":"too many"}', { ...cors, 'Retry-After': '600' });
      if (path !== CONTRIBUTE) {
        if (reading.tooMany(address(req))) return tooMany();
        return send(res, 200, JSON.stringify({ releases: store.releases() }), cors);
      }

      // Keeps other web pages out. It proves nothing about who is calling: the token does that.
      if (!originAllowed(origin)) return send(res, 403, '{"error":"origin"}', cors);
      const text = await readBody(req, MAX_BODY);
      if (contributing.tooMany(address(req))) return tooMany();
      if (text === null)
        return send(res, 413, '{"error":"too large"}', { ...cors, Connection: 'close' });
      let call: Call | null = null;
      try {
        call = checkCall(JSON.parse(text));
      } catch {
        call = null;
      }
      if (!call) return send(res, 400, '{"error":"invalid"}', cors);
      const answer = store.handle(call);
      return send(res, answer.status, JSON.stringify(answer.body), cors);
    } catch {
      return send(res, 500, '{"error":"server"}', cors);
    }
  });
}
