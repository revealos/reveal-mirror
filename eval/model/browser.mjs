// Opens a page in a real browser that can run a model from lab-data/models, and nothing else: the
// page is served from this computer, and so is everything it reads.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import { platform } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = fileURLToPath(new URL('../..', import.meta.url));

export async function openModelPage() {
  const packages = join(root, 'apps/extension/node_modules');
  const FOLDERS = {
    '/transformers/': join(packages, '@huggingface/transformers/dist'),
    '/runtime/': join(packages, 'onnxruntime-web/dist'),
    '/common/': join(root, 'node_modules/.pnpm/node_modules/onnxruntime-common/dist/esm'),
    '/models/': join(root, 'lab-data/models'),
    '/': join(root, 'eval/model'),
  };
  const TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
  };
  const server = http.createServer((req, res) => {
    const path = normalize(new URL(req.url, 'http://localhost').pathname);
    const at = Object.keys(FOLDERS).find((f) => path.startsWith(f));
    const file = join(FOLDERS[at], path.slice(at.length));
    if (!existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    const { size } = statSync(file);
    // The library asks for one byte of a file to find out whether it is there, and how large.
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
    const [start, end] = range ? [Number(range[1]), Number(range[2])] : [0, size - 1];
    res.writeHead(range ? 206 : 200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': end - start + 1,
      ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
    });
    createReadStream(file, { start, end }).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const browser = await puppeteer.launch({
    executablePath:
      process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: !process.env.HEADFUL,
    protocolTimeout: 10 * 60_000,
    args: ['--no-first-run'],
  });
  /** Memory held by this browser's own processes, in MB. Not measured on Windows. */
  function memory() {
    if (platform() === 'win32') return null;
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .map((l) => l.trim().split(/\s+/).map(Number));
    const own = new Set([browser.process().pid]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const [pid, parent] of rows)
        if (own.has(parent) && !own.has(pid)) {
          own.add(pid);
          grew = true;
        }
    }
    return Math.round(rows.reduce((s, [pid, , rss]) => (own.has(pid) ? s + rss : s), 0) / 1024);
  }
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log(`page: ${String(e).slice(0, 300)}`));
  await page.goto(`http://127.0.0.1:${server.address().port}/page.html`);
  await page.waitForFunction('window.ready');

  const close = async () => {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]);
    server.close();
  };
  return { browser, page, memory, close };
}
