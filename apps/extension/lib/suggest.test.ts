import { describe, expect, it } from 'vitest';
import { SCENES } from '../../../eval/questions.mjs';
import { NO_CONTEXT } from './ask.ts';
import { monthsOf, type Scene } from './made-up.ts';
import { ideaOf, ideas, sameWords } from './suggest.ts';

const months = monthsOf(SCENES.fixed as unknown as Scene, 'device');

describe('questions suggested while typing', () => {
  const texts = (typed: string) => ideas(typed, months).map((i) => i.text);

  it('waits for something to go on', () => {
    expect(texts('')).toEqual([]);
    expect(texts('wh')).toEqual([]);
    expect(texts('what is')).toEqual([]);
  });

  it('suggests questions about the client being typed', () => {
    const got = texts('client a mar');
    expect(got[0]).toBe('What was Client A’s margin?');
    expect(got.length).toBeLessThanOrEqual(4);
    expect(got.join()).not.toContain('Client B');
  });

  it('suggests lists for the whole practice, and help', () => {
    expect(texts('most profitable')).toContain('Which clients made the most after labour?');
    expect(texts('book a call')).toContain('Can I book a call?');
    expect(texts('phone calls')).toContain('Does it count phone calls and meetings?');
  });

  it('suggests nothing for words it has no question for', () => {
    expect(texts('purple giraffe')).toEqual([]);
  });

  it.each([
    ['highest profit', 'Which clients made the most after labour?'],
    ['biggest profit', 'Which clients made the most after labour?'],
    ['top margin', 'Which clients had the highest margin?'],
    ['highest margin', 'Which clients had the highest margin?'],
    ['best margin', 'Which clients had the highest margin?'],
    ['highest rate', 'Which clients brought in the most for each hour?'],
    ['lowest profit', 'Which clients made the least after labour?'],
    ['worst margin', 'Which clients had the lowest margin?'],
    ['least rate', 'Which clients brought in the least for each hour?'],
    ['biggest loss', 'Which clients made the least after labour?'],
    ['most unprofitable', 'Which clients made the least after labour?'],
    ['most time', 'Which clients took the most time?'],
    ['highest staff cost', 'Which clients cost the most in staff time?'],
  ])('puts the end that was asked for first: %s', (typed, first) => {
    const lists = texts(typed).filter((t) => t.startsWith('Which clients'));
    expect(lists[0]).toBe(first);
  });

  it('does not offer the lowest for the highest', () => {
    for (const typed of ['highest profit', 'biggest profit', 'highest margin', 'highest rate'])
      expect(texts(typed).join(), typed).not.toMatch(/the (least|lowest)/);
  });
});

describe('a question typed in Mirror’s own words', () => {
  it('is the one suggested, whatever its case and marks', () => {
    for (const typed of ['client a mar', 'client b cost', 'profit', 'missing', 'book a call'])
      for (const idea of ideas(typed, months))
        expect(ideaOf(idea.text.toLowerCase().replace(/[?’]/g, ''), months, NO_CONTEXT)).toEqual(
          idea,
        );
  });

  it('is left to be read where it may be of what was just talked about', () => {
    const wide = 'What drove the change?';
    const after = { ...NO_CONTEXT, where: { client: 'a' } };
    expect(ideaOf(wide, months, NO_CONTEXT)).not.toBeNull();
    expect(ideaOf(wide, months, after)).toBeNull();
    expect(ideaOf(wide, months, { ...NO_CONTEXT, focus: { service: 'payroll' } })).toBeNull();
    expect(ideaOf('How much time went on Client B?', months, after)).not.toBeNull();
    expect(ideaOf('Can I book a call?', months, after)).not.toBeNull();
  });

  it('is not one that only says something like it', () => {
    expect(ideaOf('was client a worth it', months, NO_CONTEXT)).toBeNull();
    expect(sameWords('Across all clients?', 'across all  clients')).toBe(true);
    expect(sameWords('Across all clients?', 'across all the clients')).toBe(false);
  });
});
