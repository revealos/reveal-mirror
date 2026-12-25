import { zoneTime } from '@mirror/core';
import { describe, expect, it } from 'vitest';
import { amountsAt, dayIn, figures, lengthIn, orderIn, perIn, startIn, whenIn } from './said.ts';

const ZONE = 'Europe/London';
/** A Friday. */
const NOW = Date.UTC(2026, 11, 25, 10);
const day = (y: number, m: number, d: number) => zoneTime(ZONE, y, m, d);

it.each([
  ['two hundred and fifty pounds', '250 pounds'],
  ['a grand', '1000'],
  ['£1.5k', '£1500'],
  ['1.5k', '1500'],
  ['fifteen hundred', '1500'],
  ['one thousand two hundred', '1200'],
  ['twenty five minutes', '25 minutes'],
  ['forty-five', '45'],
  ['five fifty', '#'],
  ['that one', 'that one'],
])('reads the number in: %s', (text, as) => {
  expect(figures(text)).toBe(as);
});

it.each([
  ['2 hours', 120],
  ['an hour and a half', 90],
  ['two and', null],
  ['45 mins', 45],
  ['1h 30m', 90],
  ['half an hour', 30],
  ['3 hours and a half', 210],
  ['15.5 hours', 930],
  ['two and a half hours', 150],
  ['one and a half hours', 90],
  ['2 1/2 hours', 150],
  ['1/2 hour', 30],
  ['1/2 an hour', 30],
  ['three quarters of an hour', 45],
  ['a quarter of an hour', 15],
  ['an hour and a quarter', 75],
  ['2 hours 30', 150],
  ['1h30', 90],
  ['1 hour and 20 minutes', 80],
  ['twenty five minutes', 25],
  ['a 30-minute call', 30],
  ['a couple of hours', 120],
  ['2 hours on 14 december', 120],
  ['2 hours 14 december', 120],
  ['2-3 hours', null],
  ['2 or 3 hours', null],
  ['a few hours', null],
  ['another hour', 60],
  ['a half hour call', 30],
  ['three half hour calls', null],
  ['2 half hour calls', null],
  ['2 hours and 3 hours', null],
  ['£30 an hour', null],
])('reads how long: %s', (text, minutes) => {
  expect(lengthIn(text)).toBe(minutes === null ? null : minutes * 60_000);
});

it.each<[string, number | null]>([
  ['log 2 hours', day(2026, 12, 25)],
  ['this morning', day(2026, 12, 25)],
  ['yesterday', day(2026, 12, 24)],
  ['the day before yesterday', day(2026, 12, 23)],
  ['two days ago', day(2026, 12, 23)],
  ['on friday', day(2026, 12, 25)],
  ['last friday', day(2026, 12, 18)],
  ['on wednesday', day(2026, 12, 23)],
  ['on 21 december', day(2026, 12, 21)],
  ['on 21/12', day(2026, 12, 21)],
  ['on monday 21 december', day(2026, 12, 21)],
  ['on tuesday 21 december', null],
  ['on 14 december', null],
  ['on 14/12', null],
  ['on 21 december 2025', null],
  ['ten days ago', null],
  ['last week', null],
  ['next monday', null],
  ['tomorrow', null],
  ['on the 14th', null],
  ['monday and tuesday', null],
])('reads the day of work: %s', (text, ts) => {
  expect(dayIn(text, NOW, ZONE)).toBe(ts);
});

it.each<[string, string | null]>([
  ['set it to £480', '2026-11'],
  ['from £350 to £425', '2026-11'],
  ['from this month', '2026-12'],
  ['from now on', '2026-12'],
  ['from next month', '2027-01'],
  ['from 1 january', '2027-01'],
  ['from january', '2027-01'],
  ['from the 1st of april', '2027-04'],
  ['from 1 april 2028', '2028-04'],
  ['from january 2026', '2026-01'],
  ['from 01/04/2027', '2027-04'],
  ['since october', '2026-10'],
  ['from september', null],
  ['from september 2026', '2026-09'],
  ['from november', '2026-11'],
  ['since september', '2026-09'],
  ['wef 1 april', '2027-04'],
  ['from may', '2027-05'],
  ['last month', '2026-11'],
  ['from next year', null],
  ['from the new tax year', null],
  ['until march', null],
  ['for 3 months', null],
  ['from 31 february', null],
  ['from 31/13', null],
])('reads the month it starts, with November shown: %s', (text, month) => {
  expect(startIn(text, '2026-11', NOW, ZONE)?.from ?? null).toBe(month);
});

describe('an order to change a fee', () => {
  const read = (text: string) => {
    const { amounts, rest } = amountsAt(text);
    const order = orderIn(rest, 'fees?|prices?', true);
    if (order === null || order === 'gone') return order;
    if ('either' in order) return 'either';
    const n = amounts['to' in order ? order.to : order.by]?.n;
    const by = order.way === 'down' ? '-' : '+';
    return `${'to' in order ? '=' : by}${n}${order.share ? '%' : ''}`;
  };
  it.each([
    ['set ~ fee to £480', '=480'],
    ['set ~ fee £480', '=480'],
    ['set ~ fee to 480.50', '=480.5'],
    ['set ~ to 1.5k', '=1500'],
    ['set the fee for ~ to two hundred and fifty pounds', '=250'],
    ['change ~ fee from £350 to £425', '=425'],
    ['change the fee to 750 for ~', '=750'],
    ['put ~ fee up from £350 to £425', '=425'],
    ['set a fee of £500 for ~', '=500'],
    ['give ~ a fee of £500', '=500'],
    ['raise ~ fee by £50', '+50'],
    ['raise ~ fee £50', 'either'],
    ['raise ~ fee another £50', '+50'],
    ['raise ~ fee 5%', '+5%'],
    ['put £450 on ~', 'either'],
    ['bring ~ fee down to £350', '=350'],
    ['take ~ fee up to £450', '=450'],
    ['put up ~ fee to £450', '=450'],
    ['put up ~ fee by 5%', '+5%'],
    ['put £50 on ~ fee', '+50'],
    ['add another £50 to the fee for ~', '+50'],
    ['cut ~ fee to 80%', '=80%'],
    ['put ~ fee up to 110% of what it is now', '=110%'],
    ['knock £50 off ~ fee', '-50'],
    ['remove £50 from ~ fee', '-50'],
    ['take 10% off ~', '-10%'],
    ['remove ~ fee', 'gone'],
  ])('reads: %s', (text, as) => {
    expect(read(text)).toBe(as);
  });

  it.each([
    'change ~ fee by £50',
    'set ~ fee to £480 or £500',
    'set ~ fee to £480 not £400',
    'set ~ fee to five fifty',
    'set ~ fee to £1.234',
    'set ~ fee to -50',
    'set ~ fee to 400-500',
    'set ~ fee to £500 half',
    'set ~ fee to £500 only',
    'set ~ fee to £500 when they renew',
    'set ~ motors to £500',
    'remove ~ fee increase',
    'remove the £50 discount from ~ fee',
    'remove ~ fee and budget',
    'raise ~ fee',
    'set ~ payroll fee to £50',
    'set ~ fee',
  ])('leaves what is not wholly understood: %s', (text) => {
    expect(read(text)).toBeNull();
  });
});

it('knows how often an amount is paid', () => {
  expect(
    ['£6,000 a year', '£100 per week', '£1500/quarter', '480 a month', '£480', '£5 a day'].map(
      perIn,
    ),
  ).toEqual(['year', 'week', 'quarter', 'month', null, 'day']);
  expect(perIn('£500 a month, £6000 a year')).toBe('unclear');
});

describe('the day of a reminder', () => {
  it.each<[string, number | null]>([
    ['on friday', day(2027, 1, 1)],
    ['monday', day(2026, 12, 28)],
    ['tomorrow', day(2026, 12, 26)],
    ['in two weeks', day(2027, 1, 8)],
    ['in 2 months', day(2027, 2, 25)],
    ['on the 1st of march', day(2027, 3, 1)],
    ['on monday 11 january', day(2027, 1, 11)],
    ['on tuesday 11 january', null],
    ['on the 1st', day(2027, 1, 1)],
    ['on the 31st', day(2026, 12, 31)],
    ['on 24 december', day(2027, 12, 24)],
    ['on 24 december 2026', null],
    ['next month', day(2027, 1, 1)],
    ['on 30 february', null],
    ['when they pay', null],
    ['on friday when they pay', null],
  ])('%s', (text, ts) => {
    expect(whenIn(text, NOW, ZONE)?.day ?? null).toBe(ts);
  });

  it('takes a time with it', () => {
    expect(whenIn('tomorrow at 3pm', NOW, ZONE)).toEqual({ day: day(2026, 12, 26), hour: 15 });
    expect(whenIn('at 11:30'.replace(':', ' '), NOW, ZONE)).toEqual({
      day: day(2026, 12, 25),
      hour: 11.5,
    });
    expect(whenIn('at 25', NOW, ZONE)).toBeNull();
  });
});
