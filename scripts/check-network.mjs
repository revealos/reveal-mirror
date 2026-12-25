// Fails unless network code is confined to the approved files and addresses.
// 1. Source: a network API may appear only in the files listed in approved-permissions.json.
// 2. Build: no other network API is in the extension, and every script that calls fetch() also
//    contains an approved address. The manifest check separately pins the content security
//    policy, which makes the browser refuse any other connection from Mirror's pages.
// 3. Smart mode's model page loads its model with the library's own network code. Those scripts
//    are allowed because they are loaded by that page alone and the policy lets Mirror's pages
//    connect only to the extension itself and the approved addresses; this check confirms both.
// 4. No script, the model's included, names a public host that serves code, even in unused code.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { network } = JSON.parse(readFileSync(`${root}scripts/approved-permissions.json`, 'utf8'));
const allowedFiles = new Set(network.files);
const targets = ['chrome-mv3', 'edge-mv3'];
const apis = [
  'fetch(',
  'XMLHttpRequest',
  'sendBeacon',
  'WebSocket',
  'EventSource',
  'RTCPeerConnection',
  'importScripts',
];
const codeHosts = ['jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'esm.sh', 'skypack.dev'];
const skip = new Set(['node_modules', '.output', '.output-e2e', '.output-bench', '.wxt']);

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    if (skip.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

let failures = 0;
const fail = (message) => {
  failures += 1;
  console.error(`✗ ${message}`);
};

// 1. Source files that ship in the extension. Tests are not shipped.
const sources = ['apps/extension/entrypoints', 'apps/extension/lib', 'packages']
  .map((p) => join(root, p))
  .flatMap(walk)
  .filter((f) => /\.(ts|tsx|js|mjs)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f));
for (const file of sources) {
  const path = relative(root, file);
  if (allowedFiles.has(path)) continue;
  const source = readFileSync(file, 'utf8');
  for (const api of apis) if (source.includes(api)) fail(`"${api}" found in ${path}`);
}
for (const path of allowedFiles) {
  if (!existsSync(join(root, path))) fail(`approved network file ${path} does not exist`);
}
if (failures === 0) console.log(`✓ source: network code only in ${[...allowedFiles].join(', ')}`);

// 2. Built extension.
for (const target of targets) {
  const dir = `${root}apps/extension/.output/${target}`;
  if (!existsSync(dir)) {
    fail(`${target}: missing build output (run the build first)`);
    continue;
  }
  const before = failures;
  const scripts = walk(dir).filter((file) => /\.(js|mjs)$/.test(file));
  const localOnly = network.localOnly;
  const isLocalOnly = (path) => localOnly.scripts.some((prefix) => path.startsWith(prefix));
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const connect = /connect-src ([^;]*)/.exec(
    manifest.content_security_policy?.extension_pages ?? '',
  );
  const sources = (connect?.[1] ?? '').trim().split(/\s+/);
  if (!connect || sources.some((s) => s !== "'self'" && !network.urls.includes(s))) {
    fail(`${target}: connect-src allows more than the extension and the approved addresses`);
  }
  // Model scripts must be reachable only from the model page.
  const loaders = walk(dir).filter((f) => /\.(js|mjs|html)$/.test(f));
  for (const file of loaders) {
    const path = relative(dir, file);
    if (path === localOnly.page || isLocalOnly(path)) continue;
    const text = readFileSync(file, 'utf8');
    for (const prefix of localOnly.scripts) {
      if (text.includes(prefix.split('/').pop())) fail(`${target}: ${path} loads ${prefix}*`);
    }
  }
  let callers = 0;
  let local = 0;
  for (const file of scripts) {
    const source = readFileSync(file, 'utf8');
    const path = relative(dir, file);
    // The service for comparing practices has no address in a release, and its test build's
    // address and made-up practices must never reach one.
    if (!isLocalOnly(path) && /127\.0\.0\.1|\/mirror\/v1\/benchmarks|made-up-/.test(source))
      fail(`${target}: ${path} holds something from the test build`);
    for (const host of codeHosts)
      if (source.includes(host)) fail(`${target}: ${path} names ${host}`);
    if (isLocalOnly(path)) {
      local += 1;
      continue;
    }
    for (const api of apis.filter((a) => a !== 'fetch(')) {
      if (source.includes(api)) fail(`${target}: "${api}" found in ${path}`);
    }
    if (source.includes('fetch(')) {
      callers += 1;
      if (!network.urls.some((url) => source.includes(url))) {
        fail(`${target}: fetch() in ${path} without an approved address`);
      }
    }
  }
  if (failures === before) {
    console.log(
      `✓ ${target}: ${callers} of ${scripts.length} scripts can send, all to approved addresses; ${local} model scripts reach only the extension's own files`,
    );
  }
}

process.exit(failures === 0 ? 0 : 1);
