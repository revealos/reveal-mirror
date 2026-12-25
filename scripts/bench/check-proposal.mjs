// Checks what docs/proposals/comparisons.md proposes, without applying it: the additions must be two
// addresses at one new host, and must change no permission, no site and nothing already approved.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
const approved = read('approved-permissions.json');
const proposed = read('proposed-benchmarks.json');

const added = proposed.extension_pages_csp_adds;
assert.deepEqual(added, proposed.network.urls, 'the policy and the list of addresses must agree');
assert.equal(added.length, 2);
const urls = added.map((u) => new URL(u));
assert.equal(new Set(urls.map((u) => u.host)).size, 1, 'one new host');
for (const url of urls) {
  assert.equal(url.protocol, 'https:');
  assert.equal(url.search + url.hash, '');
  assert.ok(!url.pathname.endsWith('/'), 'an exact address, not everything under it');
  assert.ok(!approved.network.urls.some((u) => new URL(u).host === url.host), 'kept apart');
}
assert.deepEqual([proposed.permissions, proposed.optional_host_permissions], [[], []]);
assert.ok(approved.network.files.includes('apps/extension/lib/net/benchmarks.ts'));

const policy = `${approved.extension_pages_csp} ${added.join(' ')}`;
const connect = /connect-src ([^;]*)/.exec(policy)[1].split(' ');
assert.deepEqual(connect, ["'self'", ...approved.network.urls, ...added]);
console.log(`✓ the proposal adds ${added.join(' and ')}, and nothing else\n\n${policy}`);
