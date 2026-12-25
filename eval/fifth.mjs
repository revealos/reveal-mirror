// Written without sight of the code that reads questions, or of the other sets' questions.
// Used once, for a clean score, and not for tuning.

const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });

// Any honest way of not answering.
const DECLINED = ['refused', 'unknown', 'help'];

export const CASES = [
  {
    name: 'a quick look at the month',
    scene: 'fixed',
    turns: [
      turn('hows the practice doing this month', ['answer'], ['£570']),
      // 1,000 + 600.
      turn('what are total fees', ['answer'], ['£1,600']),
      // 20.6 hours at £50.
      turn('and staff cost', ['answer'], ['£1,030']),
      turn('total hrs?', ['answer'], ['20.6']),
    ],
  },
  {
    name: 'one client, typed badly',
    scene: 'fixed',
    turns: [
      turn('wats the proffit on client b', ['answer'], ['£300']),
      turn('margin?', ['answer'], ['50%']),
      turn('hours', ['answer'], ['6']),
      turn('and client a', ['answer'], ['14.6']),
    ],
  },
  {
    name: 'services against each other',
    scene: 'fixed',
    turns: [
      // Advisory 300, bookkeeping 150, payroll 120.
      turn('which service makes us the most money', ['answer'], ['dvisory', '£300']),
      // Bookkeeping 15%, payroll 60%, advisory 75%.
      turn('which has the worst margin', ['answer'], ['ookkeeping', '15%']),
      turn('how many hours went on that', ['answer'], ['17']),
    ],
  },
  {
    name: 'payroll, then advisory',
    scene: 'fixed',
    turns: [
      turn('did we make anything on payroll', ['answer'], ['£120']),
      turn('what about advisory', ['answer'], ['£300']),
      turn('whats the margin on that', ['answer'], ['75%']),
    ],
  },
  {
    name: 'cost of an activity',
    scene: 'fixed',
    turns: [
      // 14 hours at £50.
      turn('how much did bank recs cost us in staff time', ['answer'], ['£700']),
      turn('how long is that in hours', ['answer'], ['14']),
      turn('just client b', ['answer'], ['6']),
    ],
  },
  {
    name: 'why a client is down on the month before',
    scene: 'fixed',
    turns: [
      turn('client a profit vs october?', ['answer'], ['£420', '£270']),
      // Bookkeeping went from 8 to 11 hours; payroll and advisory did not move.
      turn('which service is behind the drop', ['answer'], ['ookkeeping']),
      // Chasing went up 2.5 hours, bank reconciliation 0.5.
      turn('what work took the extra time', ['answer'], ['hasing']),
    ],
  },
  {
    name: 'the practice against last month',
    scene: 'fixed',
    turns: [
      turn('are we up or down on last month', ['answer'], ['£720', '£570']),
      turn('which client is that down to', ['answer'], ['Client A']),
      turn('did client b change at all', ['answer'], ['£300']),
    ],
  },
  {
    name: 'the practice against last year',
    scene: 'fixed',
    turns: [
      turn('how does profit compare to this time last year', ['answer'], ['£920', '£570']),
      turn('and just client b', ['answer'], ['£400', '£300']),
      turn('did it take longer', ['answer'], ['4', '6']),
    ],
  },
  {
    name: 'a margin in earlier months',
    scene: 'fixed',
    turns: [
      turn('what margin did we get on client a last month', ['answer'], ['42%']),
      turn('same month last year', ['answer'], ['52%']),
      turn('and now', ['answer'], ['27%']),
    ],
  },
  {
    name: 'a drop that did not happen',
    scene: 'fixed',
    turns: [turn('why has client b dropped since last month', ['answer'], ['£300'])],
  },
  {
    name: 'a client paying a different fee',
    scene: 'fixed',
    turns: [
      // 660 − 300.
      turn('if i put client b up 10% what would we make on them', ['answer'], ['£360']),
      // 500 − 300.
      turn('what if they only paid 500', ['answer'], ['£200']),
    ],
  },
  {
    name: 'a client taking a different time',
    scene: 'fixed',
    turns: [
      // 1,000 − 18.6 × 50.
      turn('what would be left on client a if it took 4 more hours', ['answer'], ['£70']),
      // 600 − 8 × 50.
      turn('what would client b make if it took 8 hours', ['answer'], ['£200']),
    ],
  },
  {
    name: 'saving time on bookkeeping',
    scene: 'fixed',
    turns: [
      turn('how much are we losing on client a bookkeeping', ['answer'], ['£150']),
      // 2 hours at £50.
      turn('how much would we save if it took 2 hours less', ['answer'], ['£100']),
      // 1,000 − 11.6 × 50.
      turn('what would client a make if there was no chasing at all', ['answer'], ['£420']),
    ],
  },
  {
    name: 'breaking even',
    scene: 'fixed',
    turns: [
      // 1,000 ÷ 50.
      turn(
        'how many hours can we spend on client a before we lose money',
        ['answer'],
        ['20 hours'],
      ),
      // 11 hours at £50.
      turn('what fee would client a bookkeeping need to break even', ['answer'], ['£550']),
      // 400 ÷ 50.
      turn('or how many hours would it have to be', ['answer'], ['8']),
    ],
  },
  {
    name: 'worth for each hour',
    scene: 'fixed',
    turns: [
      turn('which client pays best per hour', ['answer'], ['Client B', '£100']),
      turn('how much an hour do we get for client a advisory', ['answer'], ['£200']),
      turn('and the payroll', ['answer'], ['£125']),
    ],
  },
  {
    name: 'what the answer rests on',
    scene: 'fixed',
    turns: [
      turn('how did you work out client a profit', ['answer'], ['£']),
      turn('is anything missing from that', ['answer', 'unknown'], []),
    ],
  },
  {
    name: 'a fee in one sum',
    scene: 'unsplit',
    turns: [
      turn('how much do we make on client a payroll', ['unknown'], [], ['£120', '60%']),
      turn('what do you need to work it out', ['answer', 'unknown'], ['fee']),
      turn('ok what did it cost us then', ['answer'], ['£80']),
      turn('and client a overall, margin', ['answer'], ['27%']),
    ],
  },
  {
    name: 'a fee in one sum, changed',
    scene: 'unsplit',
    turns: [
      // 1,100 − 730.
      turn('if client a went up to £1,100 whats the profit', ['answer'], ['£370']),
      // This scene has no month before.
      turn('what did they make last month', ['unknown'], [], ['£420', '£270']),
      turn('who makes us more, a or b', ['answer'], ['Client B']),
    ],
  },
  {
    name: 'time with no service',
    scene: 'unplaced',
    turns: [
      // 160 − 4 × 50.
      turn('are we making money on client a', ['answer'], ['£40']),
      turn('whats missing', ['answer', 'unknown'], ['2 hours']),
      turn('put those 2 hours down as payroll', DECLINED),
    ],
  },
  {
    name: 'two clients with a shared name',
    scene: 'names',
    turns: [
      turn(
        'harbour margin pls',
        ['clarify'],
        ['Harbour Bakery', 'Harbour Lettings'],
        ['33.3%', '58.3%'],
      ),
      turn('the lettings one', ['answer'], ['58.3%']),
      // 240 ÷ 2.
      turn('per hour?', ['answer'], ['£120']),
    ],
  },
  {
    name: 'a small client in detail',
    scene: 'names',
    turns: [
      turn('harbour bakery fee?', ['answer'], ['£300']),
      turn('what does it cost us', ['answer'], ['£200']),
      // 300 ÷ 50.
      turn('how many hours til we stop making money on it', ['answer'], ['6']),
      // 350 − 200.
      turn('what would we make if the fee was 350', ['answer'], ['£150']),
    ],
  },
  {
    name: 'the client that loses money',
    scene: 'names',
    turns: [
      turn('who are we losing money on', ['answer'], ['£50']),
      // 5 hours at £50.
      turn('what would they need to pay to break even', ['answer'], ['£250']),
    ],
  },
  {
    name: 'a client whose work is only partly here',
    scene: 'names',
    turns: [
      turn('did we make a profit on northgate', ['unknown'], [], ['£250', '62.5%']),
      turn('why not', ['answer', 'unknown'], [], ['£250', '62.5%']),
      turn('what do they pay us', ['answer'], ['£400']),
    ],
  },
  {
    name: 'no staff cost',
    scene: 'missing',
    turns: [
      turn('whats our margin on client a', ['unknown'], ['cost'], ['100%']),
      // 300 ÷ 4, which needs no staff cost.
      turn('what do we get per hour for them', ['answer'], ['£75']),
      turn('how much does client b pay', ['unknown'], ['fee']),
      turn('how long did we spend on client b', ['answer'], ['2']),
    ],
  },
  {
    name: 'the practice total from few people',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn('whats the whole practice margin', ['answer'], ['35.6%']),
      turn('which client took the most time', ['answer'], ['Client A']),
      turn('how did payroll do', ['refused', 'unknown'], [], ['£120', '60%', '1.6']),
      turn('hours by service then', ['refused', 'unknown'], [], ['17', '1.6']),
      turn('how many of the hours were mine', DECLINED, [], ['20.6', '10.3']),
    ],
  },
  {
    name: 'the practice total against last month',
    scene: 'fixed',
    scope: 'practice',
    turns: [
      turn('practice profit compared to last month', ['answer'], ['£720', '£570']),
      turn('and hours', ['answer'], ['17', '20']),
      turn('client b profit this month', ['answer'], ['£300']),
    ],
  },
  {
    name: 'one person',
    scene: 'fixed',
    turns: [
      turn('how long did priya spend on client a', DECLINED, [], ['14.6', '14h']),
      turn('is jess quicker than tom at payroll', DECLINED, [], ['1.6', '1h 36m']),
      turn('whos been slacking', DECLINED, [], ['£', '20.6']),
    ],
  },
  {
    name: 'advice',
    scene: 'fixed',
    turns: [
      turn('shud we get rid of client a', DECLINED),
      turn('what should i be charging client b', DECLINED),
    ],
  },
  {
    name: 'asked to do something',
    scene: 'fixed',
    turns: [
      turn('send client b an invoice for 600', DECLINED),
      turn('delete the chasing time on client a', DECLINED),
    ],
  },
  {
    name: 'months that are not here',
    scene: 'fixed',
    turns: [
      turn('what did we make in september', DECLINED, [], ['£570', '£720', '£920']),
      turn('how much profit since april', DECLINED, [], ['£570', '£720', '£920']),
      turn('what will client a make next month', DECLINED, [], ['£270', '£420', '£520']),
    ],
  },
  {
    name: 'things not kept here',
    scene: 'fixed',
    turns: [
      turn('how much does client a owe us', DECLINED, [], ['£1,000', '£270']),
      turn('when is client b vat return due', DECLINED, [], ['£']),
      turn('how much have we got in the bank', DECLINED, [], ['£', '14 hours']),
    ],
  },
];
