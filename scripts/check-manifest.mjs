// Fails unless every built manifest requests exactly the approved permissions and nothing more.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const approved = JSON.parse(readFileSync(`${root}scripts/approved-permissions.json`, 'utf8'));
const targets = ['chrome-mv3', 'edge-mv3'];

const sameSet = (a = [], b = []) =>
  a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);

let failures = 0;
const fail = (target, message) => {
  failures += 1;
  console.error(`✗ ${target}: ${message}`);
};

for (const target of targets) {
  const path = `${root}apps/extension/.output/${target}/manifest.json`;
  if (!existsSync(path)) {
    fail(target, `missing ${path} (run the build first)`);
    continue;
  }
  const before = failures;
  const raw = readFileSync(path, 'utf8');
  const manifest = JSON.parse(raw);

  if (!sameSet(manifest.permissions, approved.permissions)) {
    fail(
      target,
      `permissions ${JSON.stringify(manifest.permissions ?? [])} do not match the approved set`,
    );
  }
  if ((manifest.host_permissions ?? []).length > 0) {
    fail(
      target,
      `host_permissions must be empty, found ${JSON.stringify(manifest.host_permissions)}`,
    );
  }
  if (!sameSet(manifest.optional_host_permissions, approved.optional_host_permissions)) {
    fail(target, 'optional_host_permissions do not match the approved list');
  }
  if (manifest.optional_permissions?.length) {
    fail(
      target,
      `unexpected optional_permissions ${JSON.stringify(manifest.optional_permissions)}`,
    );
  }
  if (manifest.content_scripts?.length) {
    fail(target, 'content_scripts are not approved');
  }
  for (const term of approved.forbidden) {
    if (raw.includes(`"${term}"`))
      fail(target, `forbidden permission "${term}" appears in the manifest`);
  }
  if (failures === before) console.log(`✓ ${target}: manifest permissions match the approved set`);
}

process.exit(failures === 0 ? 0 : 1);
