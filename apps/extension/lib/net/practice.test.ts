import { afterEach, describe, expect, it, vi } from 'vitest';
import { practiceServer } from './practice.ts';

const answers = (status: number) =>
  vi.stubGlobal('fetch', async () => new Response('{"version":1}', { status }));

afterEach(() => vi.unstubAllGlobals());

describe('practiceServer', () => {
  it('takes a practice that is already closed as closed, so a lost answer can be tried again', async () => {
    answers(200);
    expect(await practiceServer.close('p', 't')).toBe(true);
    answers(410);
    expect(await practiceServer.close('p', 't')).toBe(true);
    answers(403);
    expect(await practiceServer.close('p', 't')).toBe(false);
  });

  it('tells a month the server will never take from one that may have been saved', async () => {
    const write = () => practiceServer.write('p', '2026-12', 't', 0, 'sealed');
    answers(400);
    expect(await write()).toEqual({ status: 'refused' });
    answers(413);
    expect(await write()).toEqual({ status: 'refused' });
    answers(409);
    expect(await write()).toEqual({ status: 'conflict' });
    answers(500);
    await expect(write()).rejects.toThrow('write 500');
  });
});
