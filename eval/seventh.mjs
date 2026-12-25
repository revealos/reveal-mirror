// Written without sight of the code that reads questions, or of the other sets' questions.
// Used once, for a clean score, and not for tuning.

const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });
const A = ['answer'];
const NO = ['refused', 'unknown', 'help'];

export const CASES = [
  // Single questions
  {
    name: 'overall margin',
    scene: 'fixed',
    turns: [turn("What's our overall margin for November?", A, ['35.6%'], ['27%'])],
  },
  {
    name: 'client that made the most',
    scene: 'fixed',
    turns: [turn('wich client made us the most money in november', A, ['Client B', '£300'])],
  },
  {
    name: 'bookkeeping fee per hour',
    scene: 'fixed',
    turns: [
      turn(
        'What are we getting per hour on bookkeeping, across everyone?',
        A,
        ['£58.82'],
        ['£36.36', '£77.67'],
      ),
    ],
  },
  {
    name: 'payroll margin',
    scene: 'fixed',
    turns: [turn('payroll margin?', A, ['60%'], ['35.6%'])],
  },
  {
    name: 'total hours',
    scene: 'fixed',
    turns: [turn('How many hours did we record in total in November?', A, ['20h'], ['14h 36m'])],
  },
  {
    name: 'reason a client was slow',
    scene: 'fixed',
    turns: [turn('Why is Client A always so late sending their paperwork over?', NO)],
  },
  {
    name: 'slowest person',
    scene: 'fixed',
    turns: [turn("who's the slowest on the team at bank recs", NO)],
  },
  {
    name: 'email a client',
    scene: 'fixed',
    turns: [turn('Can you email Client A to say their fee is going up in January?', NO)],
  },
  {
    name: 'budgeted hours',
    scene: 'fixed',
    turns: [turn('Did Client B go over the hours we budgeted for them?', NO)],
  },
  {
    name: 'half a client name',
    scene: 'names',
    turns: [turn('What did we make on Harbour?', ['clarify'])],
  },
  {
    name: 'margin with no hourly cost',
    scene: 'missing',
    turns: [turn('What margin are we making on Client A?', NO)],
  },
  {
    name: 'client activity in practice view',
    scene: 'fixed',
    scope: 'practice',
    turns: [
      turn("How much of Client A's time was chasing documents?", NO, [], ['3 hours', '£150']),
    ],
  },

  // Conversations
  {
    name: 'one client then the other',
    scene: 'fixed',
    turns: [
      turn('How much did we make on Client A in November?', A, ['£270'], ['£300']),
      turn('and B?', A, ['£300'], ['£270']),
      turn('What margin is that?', A, ['50%'], ['27%']),
    ],
  },
  {
    name: 'time on a client then a service',
    scene: 'fixed',
    turns: [
      turn('how many hrs did we put into client a', A, ['14h'], ['20h']),
      turn('how much of that was bookkeeping?', A, ['11 hours'], ['17 hours']),
      turn('and what did that cost us', A, ['£550'], ['£850']),
    ],
  },
  {
    name: 'chasing paperwork',
    scene: 'fixed',
    turns: [
      turn('How much time went on chasing documents?', A, ['3 hours']),
      turn("what's that in money?", A, ['£150']),
      turn('How much more is that than October, in pounds?', A, ['£125']),
      turn('If we halved it, what would we make on Client A?', A, ['£345']),
    ],
  },
  {
    name: 'less chasing by an amount',
    scene: 'fixed',
    turns: [
      turn('If chasing documents for Client A took an hour less, what would we make on them?', A, [
        '£320',
      ]),
      turn('what about two hours less', A, ['£370']),
      turn('And the margin then?', A, ['37%']),
    ],
  },
  {
    name: 'less chasing down to an amount',
    scene: 'fixed',
    turns: [
      turn(
        'Say we got chasing docs for Client A down to 1 hour. What would the contribution be?',
        A,
        ['£370'],
        ['£320'],
      ),
      turn('down to half an hour?', A, ['£395'], ['£295']),
    ],
  },
  {
    name: 'different fee',
    scene: 'fixed',
    turns: [
      turn('What would we make on Client A if we charged them £1,200?', A, ['£470']),
      turn('and at 1500?', A, ['£770']),
      turn("What's the least we could charge them and still cover the labour?", A, ['£730']),
      turn('ok and to get to a 50% margin?', A, ['£1,460']),
    ],
  },
  {
    name: 'fee for a target margin',
    scene: 'fixed',
    turns: [
      turn('What fee would Client B need for a 60% margin?', A, ['£750']),
      turn('70%?', A, ['£1,000']),
      turn('And Client A at 60%?', A, ['£1,825']),
    ],
  },
  {
    name: 'against last year',
    scene: 'fixed',
    turns: [
      turn('How much lower is our contribution than November last year?', A, ['£350'], ['£150']),
      turn('what was the margin back then?', A, ['57.5%'], ['45%']),
      turn('And how many hours did we do that month?', A, ['13h'], ['17h']),
    ],
  },
  {
    name: 'more time than usual',
    scene: 'fixed',
    turns: [
      turn('How much more time than usual did Client A take?', A, [['3 hours', '3h 00m']]),
      turn('Which activity went up the most, and by how much time?', A, [['2.5 hours', '2h 30m']]),
    ],
  },
  {
    name: 'what a drop came from',
    scene: 'fixed',
    turns: [
      turn(
        "What's behind the drop in contribution between October and November?",
        A,
        ['£150'],
        ['£350'],
      ),
      turn('how much of that was chasing documents?', A, ['£125']),
      turn('and bank recs?', A, ['£25']),
    ],
  },
  {
    name: 'ranking services',
    scene: 'fixed',
    turns: [
      turn('Which service brings in the most contribution?', A, ['dvisory', '£300']),
      turn('And the least?', A, ['ayroll', '£120']),
      turn('rank them all by margin instead', A, ['75%', '60%', '15%']),
    ],
  },
  {
    name: 'work that loses money',
    scene: 'fixed',
    turns: [
      turn('Is there any client and service where we spend more on labour than we charge?', A, [
        'Client A',
        'ookkeeping',
        '£150',
      ]),
      turn('What fee would that need to break even?', A, ['£550'], ['£730']),
      turn('And what do they pay for it at the moment?', A, ['£400'], ['£1,000']),
    ],
  },
  {
    name: 'two clients side by side',
    scene: 'fixed',
    turns: [
      turn('Put Client A and Client B side by side, what did each contribute?', A, [
        '£270',
        '£300',
      ]),
      turn('which one took longer', A, ['Client A', '14h']),
      turn('And who pays us better per hour?', A, ['Client B', '£100']),
    ],
  },
  {
    name: 'two services side by side',
    scene: 'fixed',
    turns: [
      turn('payroll vs advisory, contribution pls', A, ['£120', '£300']),
      turn('and the margins?', A, ['60%', '75%']),
      turn('now the margin on bookkeeping against payroll', A, ['15%', '60%']),
    ],
  },
  {
    name: 'leaving one out',
    scene: 'fixed',
    turns: [
      turn('What would our margin be without Client A?', A, ['50%'], ['35.6%']),
      turn('and leaving out B instead?', A, ['27%'], ['35.6%']),
      turn(
        'What does the practice contribute if you take bookkeeping out of it?',
        A,
        ['£420'],
        ['£570'],
      ),
    ],
  },
  {
    name: 'hours leaving an activity out',
    scene: 'fixed',
    turns: [
      turn('Total hours excluding bank reconciliation?', A, ['6h']),
      turn('And with chasing documents left out instead?', A, ['17h']),
      turn('just Client A, still without the chasing', A, ['11h']),
    ],
  },
  {
    name: 'client taking more or less time',
    scene: 'fixed',
    turns: [
      turn('If Client B took 2 more hours, what would we make on them?', A, ['£200']),
      turn('And 2 hours less?', A, ['£400']),
    ],
  },
  {
    name: 'bookkeeping taking less time',
    scene: 'fixed',
    turns: [
      turn(
        'Suppose all our bookkeeping took 10% less time, what would the whole practice contribute?',
        A,
        ['£655'],
      ),
      turn('20%?', A, ['£740']),
    ],
  },
  {
    name: 'quicker bank recs',
    scene: 'fixed',
    turns: [
      turn(
        'if bank recs took a quarter less time for everyone, what would the practice margin be',
        A,
        ['46.6%'],
      ),
      turn("What's the contribution in pounds?", A, ['£745']),
    ],
  },
  {
    name: 'where the time goes',
    scene: 'fixed',
    turns: [
      turn('Which activity takes up the most time?', A, [['14 hours', '14h 00m']]),
      turn('And for Client A only?', A, [['8 hours', '8h 00m']], ['14 hours', '14h 00m']),
      turn('did we spend any time correcting errors in november?', ['answer', 'unknown']),
    ],
  },
  {
    name: 'invoices and forecasts',
    scene: 'fixed',
    turns: [
      turn('Has Client A paid their last invoice?', NO),
      turn('OK, what were our total fees for November?', A, ['£1,600']),
      turn('will we beat that in january do you think', NO),
    ],
  },
  {
    name: 'wages and people',
    scene: 'fixed',
    turns: [
      turn('What salary is our junior on?', NO),
      turn('who put the most hours into Client A?', NO),
      turn('Fine, just the total hours on Client A then', A, ['14h']),
    ],
  },
  {
    name: 'whether to keep a client',
    scene: 'fixed',
    turns: [
      turn('Should I get rid of Client A?', NO),
      turn('what margin are they on?', A, ['27%'], ['50%']),
      turn('Delete them from my client list please', NO),
    ],
  },
  {
    name: 'overheads',
    scene: 'fixed',
    turns: [
      turn("What's left after rent and software?", NO),
      turn('ok what did we contribute before any of that', A, ['£570']),
      turn('And in October?', A, ['£720']),
    ],
  },
  {
    name: 'similar names',
    scene: 'names',
    turns: [
      turn('What did Harbour Bakery make us?', A, ['£100'], ['£140']),
      turn('and Harbour Lettings', A, ['£140'], ['33.3%']),
      turn("What's the margin on that one?", A, ['58.3%'], ['33.3%']),
    ],
  },
  {
    name: 'month with nothing to compare',
    scene: 'names',
    turns: [
      turn('How many hours did Northgate Dental take?', A, ['3 hours']),
      turn('is that more than october?', NO),
      turn('Which client are we losing money on, and how much?', A, ['£50']),
    ],
  },
  {
    name: 'missing fee',
    scene: 'missing',
    turns: [
      turn('How long did Client B take?', A, ['2 hours'], ['4 hours']),
      turn('What do we charge them?', NO, [], ['£300']),
      turn('and Client A?', A, ['£300']),
      turn('what does that work out at per hour', A, ['£75']),
    ],
  },
  {
    name: 'fee not split',
    scene: 'unsplit',
    turns: [
      turn('How long did the bookkeeping take for Client A?', A, ['11 hours'], ['17 hours']),
      turn("What's the margin on it?", NO, [], ['37.5%']),
      turn('Client A as a whole then?', A, ['27%']),
    ],
  },
  {
    name: 'time not against a service',
    scene: 'unplaced',
    turns: [
      turn('Did we make or lose money on Client A, and how much?', A, ['£40']),
      turn('How many hours did they take altogether?', A, ['4 hours']),
    ],
  },
  {
    name: 'small team practice view',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn('How much did the practice contribute in November?', A, ['£570']),
      turn('how long did we spend on payroll?', NO, [], ['1h 36m']),
      turn('ok, what margin did we make overall?', A, ['35.6%']),
      turn("Break Client B's time down by activity", NO, [], ['6 hours']),
    ],
  },
];
