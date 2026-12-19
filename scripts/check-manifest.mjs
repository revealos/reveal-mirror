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
  // Each content script must match an approved entry exactly: same hosts, same timing, top
  // frame only, isolated world, no styles. Every host must also be an optional host permission,
  // so the script runs only where the user has enabled that provider.
  const scripts = manifest.content_scripts ?? [];
  const allowed = approved.content_scripts ?? [];
  if (scripts.length !== allowed.length) {
    fail(target, `expected ${allowed.length} content script(s), found ${scripts.length}`);
  }
  for (const script of scripts) {
    const match = allowed.find(
      (a) => sameSet(script.matches, a.matches) && (script.run_at ?? 'document_idle') === a.run_at,
    );
    if (!match)
      fail(target, `content script for ${JSON.stringify(script.matches)} is not approved`);
    if (script.all_frames || script.match_about_blank || script.css?.length) {
      fail(target, 'content scripts must run in the top frame only and inject no styles');
    }
    if (script.world && script.world !== 'ISOLATED') {
      fail(target, 'content scripts must run in the isolated world');
    }
    if ((script.js ?? []).length !== 1) fail(target, 'each content script must be a single file');
    for (const host of script.matches ?? []) {
      if (!(manifest.optional_host_permissions ?? []).includes(host)) {
        fail(target, `content script host ${host} is not an optional host permission`);
      }
    }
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
    console.log(`✓ ${target}: manifest permissions and content scripts match the approved set`);
}

process.exit(failures === 0 ? 0 : 1);
