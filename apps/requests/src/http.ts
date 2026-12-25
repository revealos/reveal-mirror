// The parts of answering a request that both services here share.
import type { IncomingMessage, ServerResponse } from 'node:http';

const EXTENSION_ORIGIN = /^(chrome-extension|extension):\/\/[a-z]{32}$/;

/** Whether a page may call and read: one of those listed, or any extension when none is. */
export const originCheck =
  (allowedOrigins: string[]) =>
  (origin: string | undefined): origin is string =>
    origin !== undefined &&
    (allowedOrigins.length ? allowedOrigins.includes(origin) : EXTENSION_ORIGIN.test(origin));

/** What a browser is told when it asks before posting. */
export const PREFLIGHT: Record<string, string> = {
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

export function send(
  res: ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

/** The body as text, or null when it is longer than `max` or did not arrive. */
export const readBody = (req: IncomingMessage, max: number): Promise<string | null> =>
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
