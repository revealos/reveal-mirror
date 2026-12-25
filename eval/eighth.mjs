// Written without sight of the code that reads questions, or of the other sets' questions.
// Asked on 23 December 2026 with November shown.
const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });
const ANSWER = ['answer'];
const DECLINE = ['refused', 'unknown', 'help'];

export const CASES = [
  // Single questions
  {
    name: 'left after time',
    scene: 'fixed',
    turns: [
      turn('what was left last month once the time was paid for', ANSWER, ['£570'], ['£270']),
    ],
  },
  {
    name: 'fee per hour across everyone',
    scene: 'fixed',
    turns: [turn('whats the average fee per hour across all clients', ANSWER, ['£77.67'])],
  },
  {
    name: 'fee for half margin',
    scene: 'fixed',
    turns: [
      turn(
        'what would client a have to pay for us to hit a 50% margin',
        ANSWER,
        ['£1,460'],
        ['£1,095'],
      ),
    ],
  },
  {
    name: 'client takes longer',
    scene: 'fixed',
    turns: [
      turn(
        'say client b took 2 more hours a month, what would we make on them',
        ANSWER,
        [['£200', '33.3%']],
        ['£170'],
      ),
    ],
  },
  {
    name: 'slowest person',
    scene: 'fixed',
    turns: [turn('whos the slowest at bank recs', DECLINE)],
  },
  { name: 'next month', scene: 'fixed', turns: [turn('what will we make in january', DECLINE)] },
  {
    name: 'cost with no rate',
    scene: 'missing',
    turns: [turn('what did client a cost us in pounds last month', DECLINE, [], ['£200'])],
  },
  {
    name: 'small team activity',
    scene: 'team',
    scope: 'practice',
    turns: [turn('how many hours went on bank recs', ANSWER, [['14 hours', '14h 00m']])],
  },
  {
    name: 'make or lose',
    scene: 'unplaced',
    turns: [
      turn('did we make or lose money on client a in november', ANSWER, ['£40'], ['£60', '37.5%']),
    ],
  },

  // Conversations
  {
    name: 'one client then the other',
    scene: 'fixed',
    turns: [
      turn('how much did we make on client a after time', ANSWER, ['£270'], ['£570']),
      turn('and b', ANSWER, ['£300'], ['£570']),
      turn('which of them pays more per hour', ANSWER, ['£100'], ['£77.67']),
    ],
  },
  {
    name: 'work that loses money',
    scene: 'fixed',
    turns: [
      turn('which service for which client is losing us money', ANSWER, ['£150']),
      turn('what do i need to charge to cover it', ANSWER, ['£550'], ['£730']),
      turn('and to make 20% on it', ANSWER, ['£687.50'], ['£912.50']),
      turn('should i just get rid of them', DECLINE),
    ],
  },
  {
    name: 'worse than october',
    scene: 'fixed',
    turns: [
      turn('how much less did we make on client a than in october', ANSWER, ['£150'], ['£720']),
      turn('where did that come from', ANSWER, [
        ['£125', '2.5 hours', '2h 30m', '3 hours', '3h 00m', '83%', '83.3%'],
      ]),
      turn(
        'how much of it was bank recs',
        ANSWER,
        [['£25', '30 minutes', '0.5 hours', '30m', '17%', '16.7%']],
        ['£700'],
      ),
      turn('why are they so slow sending us stuff', DECLINE),
    ],
  },
  {
    name: 'same month last year',
    scene: 'fixed',
    turns: [
      turn(
        'hows our margin against the same month last year',
        ANSWER,
        ['35.6%', ['57.5%', '21.9']],
        ['45%'],
      ),
      turn('and in pounds', ANSWER, [['£920', '£350']], ['£720']),
      turn('just client a', ANSWER, [['£520', '£250']], ['£420']),
    ],
  },
  {
    name: 'more time than usual',
    scene: 'fixed',
    turns: [
      turn(
        'did we put in more hours than usual in november',
        ANSWER,
        [['3 hours', '3h 00m', '17h 36m', '17.6 hours']],
        ['13h 36m', '13.6 hours'],
      ),
      turn('what did the extra cost us', ANSWER, ['£150'], ['£350']),
    ],
  },
  {
    name: 'less chasing',
    scene: 'fixed',
    turns: [
      turn(
        'what if we halved the time spent chasing clients for paperwork',
        ANSWER,
        [['£75', '£645', '£345']],
        ['£350'],
      ),
      turn('and if we didnt have to do any', ANSWER, [['£150', '£720', '£420']], ['£645', '£345']),
      turn('what would client a be making us then', ANSWER, [['£420', '42%']], ['£345']),
    ],
  },
  {
    name: 'putting the fee up',
    scene: 'fixed',
    turns: [
      turn('if i put client a up to 1200 what do we make on them', ANSWER, ['£470'], ['£900']),
      turn('what margin is that', ANSWER, ['39.2%'], ['42.8%']),
    ],
  },
  {
    name: 'quicker bank recs',
    scene: 'fixed',
    turns: [
      turn(
        'if client as bank rec came down to 5 hours what would we make on them',
        ANSWER,
        [['£420', '42%']],
        ['£120'],
      ),
      turn('or just an hour less than now', ANSWER, [['£320', '32%']], ['£420', '42%']),
    ],
  },
  {
    name: 'services best and worst',
    scene: 'fixed',
    turns: [
      turn('which service leaves us the most after time', ANSWER, ['£300'], ['£270']),
      turn('and the least', ANSWER, ['£120'], ['£270']),
      turn('whats the margin on bookeeping', ANSWER, ['15%'], ['35.6%']),
      turn('take client b out of that', ANSWER, [['£150', '37.5%']], ['£270', '27%', '15%']),
    ],
  },
  {
    name: 'payroll against advisory',
    scene: 'fixed',
    turns: [
      turn('payroll v advisory, what do we get per hour', ANSWER, ['£125', '£200']),
      turn('and whats left on each after time', ANSWER, ['£120', '£300']),
    ],
  },
  {
    name: 'where the time went',
    scene: 'fixed',
    turns: [
      turn('what ate up all the time last month', ANSWER, [
        ['14 hours', '14h 00m', '17 hours', '17h 00m'],
      ]),
      turn('whats chasing docs costing me', ANSWER, ['£150'], ['£700']),
      turn(
        'how much of that is client a',
        ANSWER,
        [['£150', '3 hours', '3h 00m', '100%']],
        ['£730'],
      ),
      turn('who in the team did it', DECLINE),
    ],
  },
  {
    name: 'leaving one out',
    scene: 'fixed',
    turns: [
      turn('whats our margin without client a', ANSWER, ['50%'], ['27%']),
      turn('put them back in and take out bookkeeping instead', ANSWER, ['70%'], ['15%']),
    ],
  },
  {
    name: 'two harbours',
    scene: 'names',
    turns: [
      turn('how did harbour do last month', ['clarify']),
      turn('the bakery', ANSWER, [['£100', '33.3%']], ['£140', '58.3%']),
      turn('and lettings', ANSWER, [['£140', '58.3%']], ['33.3%']),
    ],
  },
  {
    name: 'client below cost',
    scene: 'names',
    turns: [
      turn('which client are we losing money on', ANSWER, ['£50']),
      turn('what would they need to pay to break even', ANSWER, ['£250'], ['£500']),
    ],
  },
  {
    name: 'no rate set',
    scene: 'missing',
    turns: [
      turn('margin on client a pls', DECLINE, [], ['33.3%']),
      turn('ok how long did they take us', ANSWER, [['4 hours', '4h 00m']], ['6 hours', '6h 00m']),
      turn('so whats the fee per hour', ANSWER, ['£75'], ['£50']),
    ],
  },
  {
    name: 'small team totals',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn('whats left for the practice after time', ANSWER, ['£570']),
      turn('split that by service', DECLINE, [], ['£120', '15%', '75%']),
      turn('ok by client then', ANSWER, ['£270', '£300'], ['£120']),
      turn(
        'how much of client as time was bookkeeping',
        DECLINE,
        [],
        ['11 hours', '11h 00m', '£550'],
      ),
    ],
  },
  {
    name: 'one fee for everything',
    scene: 'unsplit',
    turns: [
      turn('what do we make on client a after time', ANSWER, ['£270'], ['£570']),
      turn('whats the margin on just their payroll', DECLINE, [], ['60%', '£120']),
      turn(
        'how long does their payroll take us then',
        ANSWER,
        [['1h 36m', '1.6 hours']],
        ['14h 36m', '14.6 hours'],
      ),
    ],
  },
  {
    name: 'owed and fee',
    scene: 'fixed',
    turns: [
      turn('has client b paid their last invoice', DECLINE),
      turn('ok whats their fee', ANSWER, ['£600'], ['£1,000', '£1,600']),
      turn('email them and say its going up to 700', DECLINE),
      turn('what would we make on client b at 700 tho', ANSWER, ['£400'], ['£670']),
    ],
  },
];
