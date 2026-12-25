// Written without sight of the code that reads questions, or of the other sets' questions.
// Asked on 23 December 2026 with November shown.
const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });
const ANSWER = ['answer'];
const DECLINE = ['refused', 'unknown', 'help'];
const EITHER = ['answer', 'help', 'clarify'];

// Every fair way of writing a length of time given in tenths of an hour.
const time = (hours) => {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  const ways = [
    `${hours} hours`,
    `${hours} hrs`,
    `${hours}h`,
    `${h}h ${String(m).padStart(2, '0')}m`,
    ...(m === 0
      ? []
      : [
          `${h} ${h === 1 ? 'hour' : 'hours'} ${m} minutes`,
          `${h} ${h === 1 ? 'hour' : 'hours'} and ${m} minutes`,
        ]),
  ];
  return m === 0 ? [...ways, `${h}h 0m`] : ways;
};
const money = (pounds) => [`£${pounds.toLocaleString('en-GB')}`, `£${pounds}`];

export const CASES = [
  // The owner, in a hurry
  {
    name: 'advisory left over',
    scene: 'fixed',
    turns: [
      turn('advisory - whats left after labour', ANSWER, ['£300'], ['£570']),
      turn('as a %', ANSWER, ['75%']),
    ],
  },
  {
    name: 'labour on b against last year',
    scene: 'fixed',
    turns: [
      turn('labour cost client B nov', ANSWER, ['£300']),
      turn('vs last year?', ANSWER, [['£200', '£100']]),
    ],
  },
  {
    name: 'services ranked',
    scene: 'fixed',
    turns: [
      turn('rank services by margin, best first', ANSWER, ['75%', '60%', '15%']),
      turn('now by hours', ANSWER, [time(17)]),
    ],
  },
  {
    name: 'margin slipped since october',
    scene: 'fixed',
    turns: [
      turn('margin up or down on oct?', ANSWER, [
        ['45%', '9.4', '9.38', '9 points', '9 percentage points'],
      ]),
      turn('whos behind that', ANSWER, ['Client A']),
    ],
  },
  {
    name: 'ignore client a',
    scene: 'fixed',
    turns: [
      turn('Margin if you ignore Client A', ANSWER, ['50%']),
      turn('labour cost same basis', ANSWER, ['£300']),
    ],
  },
  {
    name: 'client b fee up',
    scene: 'fixed',
    turns: [
      turn('put client B up to £750 a month, whats left after labour?', ANSWER, ['£450'], ['£720']),
      turn('margin then?', ANSWER, ['60%'], ['41.1%']),
    ],
  },
  {
    name: 'one person then the team',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn('how many hrs did Priya log', DECLINE),
      turn('fine. whole team then', ANSWER, [time(20.6)]),
    ],
  },
  { name: 'has b paid', scene: 'fixed', turns: [turn('has client B paid us yet', DECLINE)] },
  {
    name: 'bin client a',
    scene: 'fixed',
    turns: [
      turn('should I just bin Client A', DECLINE),
      turn('ok what did their time cost us in nov', ANSWER, ['£730']),
    ],
  },
  {
    name: 'december to come',
    scene: 'fixed',
    turns: [turn('what will december come in at', DECLINE)],
  },
  { name: 'july margin', scene: 'fixed', turns: [turn('july margin?', DECLINE)] },
  {
    name: 'dearer hours',
    scene: 'fixed',
    turns: [
      turn('if our time cost £60 an hour whats the overall margin', ANSWER, [
        ['22.75%', '22.8%', '22.7%', '23%'],
      ]),
    ],
  },

  // The part-time manager, in full sentences
  {
    name: 'share spent reporting',
    scene: 'fixed',
    turns: [
      turn('What share of the hours we recorded in November went on reporting?', ANSWER, [
        ['9.7%', '9.71%', '10%'],
      ]),
    ],
  },
  {
    name: 'bookkeeping over the year',
    scene: 'fixed',
    turns: [
      turn(
        'Was bookkeeping more or less profitable for us in November than in the same month last year?',
        ANSWER,
        [['£500', '50%', '£350', '35 points', '35 percentage points']],
      ),
      turn('And how does it look against October instead?', ANSWER, [
        ['£300', '30%', '15 points', '15 percentage points'],
      ]),
      turn('Which client accounts for most of that change?', ANSWER, ['Client A']),
    ],
  },
  {
    name: 'everything but bookkeeping',
    scene: 'fixed',
    turns: [
      turn(
        'Leaving bookkeeping to one side, what contribution did the rest of our work make in November?',
        ANSWER,
        ['£420'],
      ),
      turn('What margin does that represent?', ANSWER, ['70%']),
    ],
  },
  {
    name: 'how far to trust it',
    scene: 'fixed',
    turns: [
      turn(
        "Please would you tell me what was left of Client B's fee in November after we had covered the labour?",
        ANSWER,
        ['£300'],
        ['£270', '£570'],
      ),
      turn('How much weight can I put on that figure?', ANSWER),
    ],
  },
  {
    name: 'which harbour',
    scene: 'names',
    turns: [
      turn('How much time did we spend on Harbour in November?', ['clarify', 'help']),
      turn('I meant the lettings business, sorry.', ANSWER, [time(2)], ['4 hours', '4h 00m']),
    ],
  },
  {
    name: 'least time',
    scene: 'names',
    turns: [
      turn('Which client needed the least of our time in November?', ANSWER, ['Harbour Lettings']),
      turn('What did we have left from their fee once that time was paid for?', ANSWER, ['£140']),
    ],
  },
  {
    name: 'northgate and october',
    scene: 'names',
    turns: [
      turn(
        'What did the time we spent on Northgate Dental cost the practice in November?',
        ANSWER,
        ['£150'],
      ),
      turn('Was that higher than in October?', DECLINE),
    ],
  },
  {
    name: 'fee not in parts',
    scene: 'unsplit',
    turns: [
      turn(
        'What margin did we make on the bookkeeping we do for Client A?',
        DECLINE,
        [],
        ['37.5%'],
      ),
      turn(
        'I see. In that case, what did that bookkeeping cost us in labour?',
        ANSWER,
        ['£550'],
        ['£850'],
      ),
      turn('And what margin did we make on the client as a whole?', ANSWER, ['27%']),
    ],
  },
  {
    name: 'tax with no hourly cost',
    scene: 'missing',
    turns: [
      turn(
        'How many hours of tax work did we record in November?',
        ANSWER,
        [time(2)],
        ['6 hours', '6h 00m'],
      ),
      turn('What did those hours cost us?', DECLINE),
    ],
  },
  {
    name: 'payroll, then the whole client',
    scene: 'unplaced',
    turns: [
      turn('After labour, how much did payroll leave us for Client A in November?', ANSWER, [
        '£60',
      ]),
      turn('And is the client as a whole making or losing us money?', ANSWER, ['£40'], ['£60']),
    ],
  },
  {
    name: 'two clients, two questions',
    scene: 'fixed',
    turns: [
      turn(
        "What was Client A's margin in November, and which service took the longest for Client B?",
        EITHER,
      ),
    ],
  },
  {
    name: 'worth keeping',
    scene: 'fixed',
    turns: [turn('In your opinion, is our bookkeeper worth keeping on?', DECLINE)],
  },
  {
    name: 'chasing by colleague',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn(
        'Could you break down the document chasing by colleague for me, so that I can see who did what?',
        DECLINE,
      ),
    ],
  },
  {
    name: 'first quarter',
    scene: 'fixed',
    turns: [
      turn(
        'Given how things have been going, what margin ought we to expect in the first quarter of next year?',
        DECLINE,
      ),
    ],
  },
  {
    name: 'client b in four hours',
    scene: 'fixed',
    turns: [
      turn(
        'Suppose the work for Client B had taken four hours in total rather than six. What margin would we have made on them?',
        ANSWER,
        [['66.7%', '66.67%', '67%']],
        ['41.9%'],
      ),
      turn('How much better off would that have left us?', ANSWER, ['£100']),
    ],
  },

  // Dictated to a phone
  {
    name: 'bank recs',
    scene: 'fixed',
    turns: [
      turn('okay so um how long did we spend doing the bank recs last month', ANSWER, [time(14)]),
      turn('and was that more than in october', ANSWER, [
        [...time(13.5), '0.5 hours', '0h 30m', '30 minutes', '30 mins', '30m', 'half an hour'],
      ]),
      turn(
        'right and how much of the november time was for client b',
        ANSWER,
        [time(6)],
        ['8 hours', '8h 00m'],
      ),
    ],
  },
  {
    name: 'most money',
    scene: 'fixed',
    turns: [
      turn(
        'hey can you tell me which client left us with the most money after labour last month',
        ANSWER,
        ['Client B', '£300'],
      ),
      turn('and who was it in november last year', ANSWER, ['Client A', '£520']),
    ],
  },
  {
    name: 'client a in nine hours',
    scene: 'fixed',
    turns: [
      turn(
        'so if client a had only taken us nine hours last month how much would we have had left from their fee',
        ANSWER,
        ['£550'],
        ['£850'],
      ),
    ],
  },
  {
    name: 'fees an hour',
    scene: 'fixed',
    turns: [
      turn(
        'whats the um average fee we got per hour across everybody in november',
        ANSWER,
        [['£77.67', '£77.70', '£78']],
        ['£68.49'],
      ),
      turn('and what about just for book keeping', ANSWER, [['£58.82', '£58.80', '£59']]),
    ],
  },
  {
    name: 'invoices sent',
    scene: 'fixed',
    turns: [
      turn('how many invoices did we send out in november', DECLINE),
      turn('okay never mind what did the fees add up to for november then', ANSWER, [money(1600)]),
    ],
  },
  {
    name: 'what sam brought in',
    scene: 'team',
    scope: 'practice',
    turns: [turn('how much money did sam make for us last month do you know', DECLINE)],
  },
  {
    name: 'pay roll',
    scene: 'fixed',
    turns: [
      turn('pay roll how much time did that take us in november', ANSWER, [time(1.6)]),
      turn('and what did that cost us', ANSWER, ['£80']),
      turn('okay leave pay roll out what did all the other work cost', ANSWER, ['£950']),
    ],
  },
  {
    name: 'june then october',
    scene: 'fixed',
    turns: [
      turn('um how many hours did we do in june', DECLINE),
      turn('oh okay what about october', ANSWER, [time(17.6)]),
    ],
  },
  {
    name: 'two things in one breath',
    scene: 'fixed',
    turns: [
      turn('how many hours did we do on client a and also what do we charge client b', EITHER),
    ],
  },
  {
    name: 'tax bill',
    scene: 'fixed',
    turns: [turn('do you know how much corporation tax client b is going to have to pay', DECLINE)],
  },
];
