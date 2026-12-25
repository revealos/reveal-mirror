import { expect, it } from 'vitest';
import { normaliseName } from './names.ts';

it('takes names that differ only in how they are written as the same', () => {
  expect(normaliseName('Harbour Bakery Ltd.')).toBe(normaliseName('harbour  bakery'));
  expect(normaliseName('Kiln & Co')).toBe(normaliseName('Kiln and Co'));
});
