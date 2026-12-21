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
  // The browser runs a script listed here from the moment Mirror is installed, without asking, and
  // then refuses to take its sites away. Mirror registers its scripts as sites are allowed instead.
  if (manifest.content_scripts?.length) {
    fail(
      target,
      'content_scripts must be empty: page readers are registered once a site is allowed',
    );
  }
  // Nothing in the extension may be loaded by web pages.
  if (manifest.web_accessible_resources?.length) {
    fail(target, 'web_accessible_resources must be empty');
  }
  // The only connection extension pages may open is the one in the approved list.
  if (manifest.content_security_policy?.extension_pages !== approved.extension_pages_csp) {
    fail(target, 'the extension pages content security policy does not match the approved one');
  }
  if (manifest.content_security_policy?.sandbox) {
    fail(target, 'no sandboxed pages are approved');
  }
  if (manifest.action?.default_popup) {
    fail(target, 'the toolbar button must open the panel, so it has no default popup');
  }
  for (const term of approved.forbidden) {
    if (raw.includes(`"${term}"`))
      fail(target, `forbidden permission "${term}" appears in the manifest`);
  }
  if (failures === before)
    console.log(
      `✓ ${target}: manifest permissions match the approved set, and no page is read before it is allowed`,
    );
}

process.exit(failures === 0 ? 0 : 1);
