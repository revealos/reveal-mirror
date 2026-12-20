// Fails if any built extension script contains a network API. Mirror makes no network requests.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const targets = ['chrome-mv3', 'edge-mv3'];
const patterns = ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'new WebSocket'];

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

let failures = 0;
for (const target of targets) {
  const dir = `${root}apps/extension/.output/${target}`;
  if (!existsSync(dir)) {
    console.error(`✗ ${target}: missing build output (run the build first)`);
    failures += 1;
    continue;
  }
  const scripts = walk(dir).filter((file) => file.endsWith('.js'));
  let found = 0;
  for (const file of scripts) {
    const source = readFileSync(file, 'utf8');
    for (const pattern of patterns) {
      if (source.includes(pattern)) {
        console.error(`✗ ${target}: "${pattern}" found in ${file.slice(root.length)}`);
        found += 1;
      }
    }
  }
  failures += found;
  if (found === 0) console.log(`✓ ${target}: no network APIs in ${scripts.length} scripts`);
}

process.exit(failures === 0 ? 0 : 1);
