import { describe, expect, it } from 'vitest';
import { CORE_VERSION } from './index.ts';

describe('@mirror/core', () => {
  it('exposes a semantic version', () => {
    expect(CORE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
