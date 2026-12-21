// A stand-in for Xero's address structure, served over HTTPS for end-to-end tests. It reproduces
// only what Mirror relies on: organisation codes in addresses, legacy pages without them, a
// navigation link that carries the current organisation, and a session that remembers the last
// organisation opened. It contains no Xero content.
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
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

const { key, cert } = selfSignedCert();

/**
 * Tells Chrome to accept this one certificate, by its public key. It then never asks the operating
 * system about it, which can take long enough to fail a test on a busy computer.
 */
export const TRUST_STAND_IN = `--ignore-certificate-errors-spki-list=${createHash('sha256')
  .update(createPublicKey(cert).export({ type: 'spki', format: 'der' }))
  .digest('base64')}`;

/** Starts the server and resolves with its port. */
export function startFakeXero(port = 0) {
  const server = createServer({ key, cert }, (req, res) => {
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
    // A page whose address says nothing about the task, for smart mode: what it shows does.
    if (/^\/app\/![A-Za-z0-9!]+\/workspace$/.test(url.pathname)) {
      const body = `<nav aria-label="Main"><ul>
<li><a href="#">Home</a></li><li><a href="#">Sales</a></li><li><a href="#" aria-current="page">Purchases</a></li>
<li><a href="#">Reporting</a></li><li><a href="#">Accounting</a></li><li><a href="#">Contacts</a></li></ul></nav>
<main><h2>Bills to pay</h2><button>New bill</button><button>Pay bills</button><button>Mark as paid</button>
<table><tr><th>Supplier</th><th>Due date</th><th>Amount</th></tr></table></main>`;
      res.writeHead(200, headers).end(page('Bills', org, body));
      return;
    }
    // Sage and QuickBooks carry the business in links and in a value of their own.
    if (host.endsWith('.sage.com')) {
      const link = '<a href="/invoicing/sales?bid=1a2b3c4d-5e6f-47a8-b9c0-d1e2f3a4b5c6">Sales</a>';
      res.writeHead(200, headers).end(page('Business', null, link.repeat(3)));
      return;
    }
    if (host === 'qbo.intuit.com') {
      headers['set-cookie'] = 'qbo.currentcompanyid=9130350000000001; Path=/; Secure';
      res.writeHead(200, headers).end(page('Company', null));
      return;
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
