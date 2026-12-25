// Written without sight of the code that reads questions, or of the other sets' questions.
// Asked on 23 December 2026 with November shown.
const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });
const ANSWER = ['answer'];
const DECLINE = ['refused', 'unknown', 'help'];

export const CASES = [
  // Single questions
  {
    name: 'overall margin',
    scene: 'fixed',
    turns: [
      turn(
        'Good morning, could you please tell me what our overall margin was for November?',
        ANSWER,
        ['35.6%'],
        ['27%', '50%'],
      ),
    ],
  },
  {
    name: 'busiest activity',
    scene: 'fixed',
    turns: [
      turn('Which activity took up the most of our recorded time last month, please?', ANSWER, [
        ['14 hours', '14h 00m'],
      ]),
    ],
  },
  {
    name: 'bookkeeping a fifth quicker',
    scene: 'fixed',
    turns: [
      turn(
        'If bookkeeping took 20% less time across all of our clients, what margin would we make on it?',
        ANSWER,
        ['32%'],
      ),
    ],
  },
  {
    name: 'payroll fee per hour',
    scene: 'fixed',
    turns: [
      turn(
        'Would you mind telling me what we earn per recorded hour on payroll?',
        ANSWER,
        ['£125'],
        ['£77.67', '£68.49'],
      ),
    ],
  },
  {
    name: 'reason for late documents',
    scene: 'fixed',
    turns: [
      turn(
        'Do you happen to know whether Client A was slow with their documents because their office manager left?',
        DECLINE,
      ),
    ],
  },
  {
    name: 'outstanding invoices',
    scene: 'fixed',
    turns: [
      turn(
        'Could you let me know which clients still have invoices outstanding with us, please?',
        DECLINE,
      ),
    ],
  },
  {
    name: 'lowest margin client',
    scene: 'names',
    turns: [
      turn('Which of our clients is giving us the lowest margin at the moment?', ANSWER, [
        ['25%', '£50'],
      ]),
    ],
  },
  {
    name: 'margin with no labour cost',
    scene: 'missing',
    turns: [
      turn('Please could you tell me what margin we made on Client A in Novemeber?', DECLINE),
    ],
  },
  {
    name: 'practice contribution',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn(
        'Once the cost of our time is taken off the fees, how much did the practice have left over in November?',
        ANSWER,
        ['£570'],
        ['£270', '£300'],
      ),
    ],
  },

  // Conversations
  {
    name: 'one client then the other',
    scene: 'fixed',
    turns: [
      turn(
        'Could you please tell me what margin we made on Client A in November?',
        ANSWER,
        ['27%'],
        ['35.6%', '50%'],
      ),
      turn('Thank you. And how about Client B?', ANSWER, ['50%'], ['35.6%']),
      turn(
        'How many hours did they take us?',
        ANSWER,
        [['6 hours', '6h 00m']],
        ['14.6 hours', '14h 36m', '20.6 hours', '20h 36m'],
      ),
      turn(
        'What does that work out at in fees for each hour?',
        ANSWER,
        ['£100'],
        ['£68.49', '£77.67'],
      ),
    ],
  },
  {
    name: 'extra time since october',
    scene: 'fixed',
    turns: [
      turn('How did our total recorded time compare with the month before, please?', ANSWER, [
        ['3 hours', '3h 00m', '17.6 hours', '17h 36m'],
      ]),
      turn('How much of that increase was down to chasing documents?', ANSWER, [
        ['2.5 hours', '2h 30m', '83%', '83.3%'],
      ]),
      turn('And which client did the extra time go on?', ANSWER, ['Client A']),
    ],
  },
  {
    name: 'less chasing for client a',
    scene: 'fixed',
    turns: [
      turn(
        'How much time did we spend chasing documents for Client A last month?',
        ANSWER,
        [['3 hours', '3h 00m']],
        ['14 hours', '14h 00m'],
      ),
      turn('If we could halve that, what would our margin on Client A be?', ANSWER, ['34.5%']),
      turn(
        'And what would the margin be if we got the chasing down to half an hour instead?',
        ANSWER,
        ['39.5%'],
        ['34.5%'],
      ),
      turn('How many hours would that free up for us?', ANSWER, [['2.5 hours', '2h 30m']]),
    ],
  },
  {
    name: 'pricing client a',
    scene: 'fixed',
    turns: [
      turn(
        'What fee would we need to charge Client A to reach a 50% margin?',
        ANSWER,
        ['£1,460'],
        ['£2,060'],
      ),
      turn(
        'And what would it need to be simply to cover the labour?',
        ANSWER,
        ['£730'],
        ['£1,030'],
      ),
      turn(
        'I see. What would our margin on them be if we put the fee up to £1,250 a month?',
        ANSWER,
        ['41.6%'],
      ),
    ],
  },
  {
    name: 'best and weakest service',
    scene: 'fixed',
    turns: [
      turn('Which of our services has the best margin, please?', ANSWER, [
        ['Advisory', 'advisory'],
        '75%',
      ]),
      turn('And which one is the weakest?', ANSWER, [['Bookkeeping', 'bookkeeping'], '15%']),
      turn('Which client is pulling that one down?', ANSWER, ['Client A', ['£150', '37.5%']]),
    ],
  },
  {
    name: 'payroll and a changed record',
    scene: 'fixed',
    turns: [
      turn(
        'Could you tell me how much contribution we made on payroll in November?',
        ANSWER,
        ['£120'],
        ['£570'],
      ),
      turn('Has that moved at all since October?', ANSWER, ['£120'], ['£570', '£720']),
      turn('Would you please change the payroll time to two hours for me?', DECLINE),
    ],
  },
  {
    name: 'client a bookkeeping in detail',
    scene: 'fixed',
    turns: [
      turn(
        'Are we making or losing money on the bookkeeping for Client A?',
        ANSWER,
        [['£150', '37.5%']],
        ['£270'],
      ),
      turn(
        'How many hours went into it?',
        ANSWER,
        [['11 hours', '11h 00m']],
        ['17 hours', '17h 00m', '14.6 hours', '14h 36m'],
      ),
      turn(
        'And how many of those were bank reconcilliation?',
        ANSWER,
        [['8 hours', '8h 00m']],
        ['14 hours', '14h 00m'],
      ),
      turn(
        'What fee would we need for that bookkeeping to break even, please?',
        ANSWER,
        ['£550'],
        ['£850', '£730'],
      ),
    ],
  },
  {
    name: 'against last november',
    scene: 'fixed',
    turns: [
      turn('How does our contribution compare with November last year?', ANSWER, [
        '£570',
        ['£350', '£920'],
      ]),
      turn(
        'And what about Client B on its own?',
        ANSWER,
        ['£300', ['£100', '£400']],
        ['£570', '£920'],
      ),
      turn('Thank you. How are they doing against the hours we budgeted for them?', DECLINE),
    ],
  },
  {
    name: 'client a against usual',
    scene: 'fixed',
    turns: [
      turn('Did Client A take up more of our time than is usual for them?', ANSWER, [
        ['3 hours', '3h 00m', '11.6 hours', '11h 36m'],
      ]),
      turn(
        'And how does their margin compare with the usual month?',
        ANSWER,
        ['27%', ['42%', '15 percentage points', '15 points', '15pp']],
        ['35.6%', '45%'],
      ),
      turn('Which member of the team is running over on them?', DECLINE),
    ],
  },
  {
    name: 'small team totals only',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn('How many hours did the whole practice record in November, please?', ANSWER, [
        ['20.6 hours', '20h 36m'],
      ]),
      turn('Could you break that down by activity for me?', ANSWER, [['14 hours', '14h 00m']]),
      turn(
        'Could I at least see how many hours went on the bookkeeping for Client A?',
        DECLINE,
        [],
        ['11 hours', '11h 00m'],
      ),
      turn('I understand. What was the margin for the practice as a whole, then?', ANSWER, [
        '35.6%',
      ]),
    ],
  },
  {
    name: 'advisory without a split fee',
    scene: 'unsplit',
    turns: [
      turn('What margin are we making on the advisory work for Client A?', DECLINE, [], ['75%']),
      turn(
        'How many hours did we put into that work, at least?',
        ANSWER,
        [['2 hours', '2h 00m']],
        ['14.6 hours', '14h 36m'],
      ),
      turn('And what did those hours cost us?', ANSWER, ['£100'], ['£730']),
    ],
  },
  {
    name: 'two harbours',
    scene: 'names',
    turns: [
      turn('What margin did we make on Harbour in November, please?', ['clarify']),
      turn('Sorry, I meant the bakery.', ANSWER, ['33.3%'], ['58.3%']),
      turn('And how about the lettings one?', ANSWER, ['58.3%']),
    ],
  },
  {
    name: 'hours but no cost',
    scene: 'missing',
    turns: [
      turn(
        'How many hours did we record for Client A in November?',
        ANSWER,
        [['4 hours', '4h 00m']],
        ['6 hours', '6h 00m'],
      ),
      turn('And what did that time cost us?', DECLINE, [], ['£200']),
      turn('Could you tell me what fee we charge Client B, then?', DECLINE, [], ['£300']),
    ],
  },
  {
    name: 'fee short of the labour',
    scene: 'unplaced',
    turns: [
      turn('Did the fee for Client A cover the cost of our time in November?', ANSWER, [
        ['£40', '£200', '25%'],
      ]),
      turn('What would the fee for Client A need to be to break even?', ANSWER, ['£200']),
    ],
  },
  {
    name: 'leaving one out',
    scene: 'fixed',
    turns: [
      turn('What would our overall margin look like without Client A?', ANSWER, ['50%']),
      turn('And what would it be if we left out advisory instead?', ANSWER, ['22.5%']),
      turn('In that case, would you recommend that we let Client A go?', DECLINE),
    ],
  },
  {
    name: 'side by side',
    scene: 'fixed',
    turns: [
      turn('Could you put Client A and Client B side by side for me, please?', ANSWER, [
        ['£270', '27%'],
        ['£300', '50%'],
      ]),
      turn('Which of the two earns us more for each hour we record?', ANSWER, ['Client B', '£100']),
      turn('And how does payroll compare with advisory on margin?', ANSWER, ['60%', '75%']),
    ],
  },
  {
    name: 'client b hours and capacity',
    scene: 'fixed',
    turns: [
      turn('What would our margin on Client B be if they took two hours longer?', ANSWER, [
        '33.3%',
      ]),
      turn('And if they took two hours less than they do now?', ANSWER, ['66.7%'], ['33.3%']),
      turn(
        'Could you remind me how many hours Client B actually took in November?',
        ANSWER,
        [['6 hours', '6h 00m']],
        ['8 hours', '8h 00m'],
      ),
      turn('Thank you. How much spare capacity will the team have in January?', DECLINE),
    ],
  },
];
