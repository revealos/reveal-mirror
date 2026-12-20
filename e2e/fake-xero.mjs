// A stand-in for Xero's address structure, served over HTTPS for end-to-end tests. It reproduces
// only what Mirror relies on: organisation codes in addresses, legacy pages without them, a
// navigation link that carries the current organisation, and a session that remembers the last
// organisation opened. It contains no Xero content.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function selfSignedCert() {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-e2e-'));
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      '/CN=go.xero.com',
    ],
    { stdio: 'ignore' },
  );
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

const page = (title, org, body = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>
<body style="font-family: system-ui; padding: 24px">
${org ? `<nav><a href="https://go.xero.com/app/${org}/settings">Settings</a></nav>` : ''}
<h1>${title}</h1>${body}
</body></html>`;

/** Starts the server and resolves with its port. */
export function startFakeXero(port = 0) {
  const server = createServer(selfSignedCert(), (req, res) => {
    const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
    const host = (req.headers.host ?? '').split(':')[0];
    const cookieOrg = /org=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    let org = cookieOrg ? decodeURIComponent(cookieOrg) : null;
    const headers = {
      'content-type': 'text/html; charset=utf-8',
      // As strict as a real site can be, so the panel is tested against pages that forbid inline
      // styles and outside fonts.
      'content-security-policy':
        "default-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'",
    };

    const appMatch = /^\/app\/(![A-Za-z0-9!]+)\//.exec(url.pathname);
    if (host === 'go.xero.com' && appMatch) {
      org = appMatch[1];
      headers['set-cookie'] = `org=${encodeURIComponent(org)}; Path=/; Secure`;
    }
    if (url.pathname === '/no-nav') {
      res.writeHead(200, headers).end(page('Page without navigation', null));
      return;
    }
    res.writeHead(200, headers).end(page(`${host}${url.pathname}`, org));
  });
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port })),
  );
}
