import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('is the same file, to the byte, as the one Mirror is built with', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url));
  const core = read('../../../../packages/core/src/bench/contract.ts');
  expect(core.length).toBeGreaterThan(1000);
  expect(read('./contract.ts').equals(core)).toBe(true);
});
