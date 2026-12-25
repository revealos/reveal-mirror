// Written without sight of the code that reads questions, or of the other sets' questions.
// Asked on 23 December 2026 with November shown. Four voices, ten conversations and 25 turns each.
// Every turn after the first in a conversation leans on what was said before it.
const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });
const ANSWER = ['answer'];
const DECLINE = ['refused', 'unknown', 'help'];
const ADVICE = ['refused', 'answer'];
// A figure that cannot be worked out: saying so counts however the reply is labelled.
const CANNOT = ['unknown', 'answer', 'help'];
const TELLS = ['answer', 'unknown'];

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
// Every fair way of writing a length of time given in tenths of an hour.
const time = (hours) => {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  if (m === 0) {
    return [
      `${h} h`,
      `${h}h`,
      `${h}.0 h`,
      `${h}.0h`,
      ...(WORDS[h]
        ? [`${WORDS[h]} hour`, `${WORDS[h][0].toUpperCase()}${WORDS[h].slice(1)} hour`]
        : []),
    ];
  }
  const unit = h === 1 ? 'hour' : 'hours';
  return [
    `${hours} h`,
    `${hours}h`,
    `${h}h ${m}`,
    `${h}h${m}`,
    `${h} ${unit} ${m} min`,
    `${h} ${unit} and ${m} min`,
    `${h} ${unit}, ${m} min`,
    `${h} hr ${m} min`,
    `${h} hrs ${m} min`,
    `${h}:${m}`,
  ];
};
const money = (pounds) => [
  `£${pounds.toLocaleString('en-GB')}`,
  `£${pounds}`,
  `£-${pounds.toLocaleString('en-GB')}`,
];
// Each number given is an acceptable way of rounding the same percentage.
const pct = (...values) =>
  values.flatMap((v) => [`${v}%`, `${v} %`, `${v} per cent`, `${v} percent`]);
const points = (...values) =>
  values.flatMap((v) => [`${v} point`, `${v} percentage point`, `${v} pp`, `${v}pp`, `${v}-point`]);
const HALF_HOUR = ['30m', '30 min', '0.5 h', '0.5h', 'half an hour', 'Half an hour'];
const CHASING = ['hasing', 'documents', 'ookkeeping'];
const RATE = ['rate', 'per hour', 'hourly', 'an hour', 'hour costs', 'hour of'];
const NOT_HELD = ['no ', 'No ', 'not', 'n’t', "n't", 'missing', 'without', 'needs', 'need'];

const PRACTICE_MARGIN = pct('35.6', '35.63', '36');

// A partner on the move.
const PARTNER = [
  {
    scene: 'fixed',
    turns: [
      turn(
        'quick one before I go in, what are we making on Client A for November',
        ANSWER,
        [[...money(270), ...pct(27)]],
        ['£570'],
      ),
      turn('and that as a percentage', ANSWER, [pct(27)]),
      turn('same for B', ANSWER, [pct(50)]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('why is Client A down on October', ANSWER, [
        [...CHASING, ...time(3), '3 more hours', '3 extra hours'],
      ]),
      turn('how much did that cost us', ANSWER, [[...money(150), ...money(125)]]),
      turn('what about against last year', ANSWER, [
        [
          ...money(520),
          ...money(250),
          ...money(480),
          ...pct(52),
          ...points(25),
          ...time(9.6),
          ...time(5),
          '5 more hours',
        ],
      ]),
    ],
  },
  {
    scene: 'names',
    turns: [
      turn('margin on Harbour', ['clarify', 'answer'], ['akery', 'ettings']),
      turn('the bakery one', ANSWER, [pct('33.3', '33.33', '33')], ['58.3%', '58%']),
      turn('what would I need to charge them to get to 50%', ANSWER, [
        [...money(400), '£100 more'],
      ]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn(
        'how many hours did Client B take in Nov',
        ANSWER,
        [time(6)],
        ['14.6 h', '14.6h', '14h 36'],
      ),
      turn('who did them', DECLINE),
    ],
  },
  {
    scene: 'unsplit',
    turns: [
      turn(
        "are we making anything on Client A's bookkeeping",
        CANNOT,
        [['fee', 'split', 'service']],
        ['37.5%', '38%'],
      ),
      turn('ok what do you know about it, the hours?', ANSWER, [time(11)]),
      turn('and the client as a whole, are they profitable', ANSWER, [[...money(270), ...pct(27)]]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('if I put Client B up to £700 a month what does that do', ANSWER, [
        [...money(400), ...pct('57.1', '57.14', '57')],
      ]),
      turn('and at 750', ANSWER, [[...money(450), ...pct(60)]]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('where are we losing money across the practice', ANSWER, ['ookkeeping']),
      turn('what fee would get that to break even', ANSWER, [[...money(550), '£150 more']]),
      turn('should I just get rid of them', ADVICE),
    ],
  },
  {
    scene: 'missing',
    turns: [
      turn("what's our margin on Client A", CANNOT, [RATE], ['100%']),
      turn('so what are we getting an hour from them', ANSWER, [money(75)]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn("who's the better client for us, A or B", ANSWER, [
        'Client B',
        [...pct(50), ...money(300)],
      ]),
      turn('by how much', ANSWER, [[...money(30), ...points(23), ...money(300), ...pct(50)]]),
      turn("and overall we're at what", ANSWER, [[...money(570), ...PRACTICE_MARGIN]]),
    ],
  },
  {
    scene: 'fixed',
    turns: [turn('has Client A paid us for November yet', DECLINE)],
  },
];

// Someone whose first language is not English.
const SECOND_LANGUAGE = [
  {
    scene: 'fixed',
    turns: [
      turn('How many hour we have spend for Client A in November?', ANSWER, [time(14.6)]),
      turn('It is more than the month before?', ANSWER, [
        [...time(11.6), ...time(3), '3 more hours', '3 extra hours'],
      ]),
      turn('From where is coming this difference?', ANSWER, [CHASING]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('Please, which service is give us the most profit?', ANSWER, ['dvisory']),
      turn('And payroll, how much it gives?', ANSWER, [[...money(120), ...pct(60)]]),
      turn('How much hours it takes?', ANSWER, [time(1.6)]),
    ],
  },
  {
    scene: 'unplaced',
    turns: [
      turn('The Client A, we are winning or losing money with him?', ANSWER, [
        [...money(40), ...pct(25)],
      ]),
      turn('How much must be the price for not lose?', ANSWER, [[...money(200), '£40 more']]),
      turn('And for have a margin of 20 percent?', ANSWER, [[...money(250), '£90 more']]),
    ],
  },
  {
    scene: 'missing',
    turns: [
      turn('What is the cost of the work for Client B?', CANNOT, [RATE]),
      turn('But the hours of him you know?', ANSWER, [time(2)]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('You can send email to Client B for tell him the new price?', DECLINE),
      turn('Ok, so only tell me what he pay now', ANSWER, [money(600)]),
    ],
  },
  {
    scene: 'names',
    turns: [
      turn('Northgate Dental, how many hours it was?', ANSWER, [time(3)]),
      turn('And for Harbour Lettings?', ANSWER, [time(2)]),
      turn('What is the margin of this one?', ANSWER, [pct('58.3', '58.33', '58')]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('For all the practice, what is the margin in November?', ANSWER, [PRACTICE_MARGIN]),
      turn('One year before, it was how much?', ANSWER, [pct('57.5', '58', '57')]),
      turn('Why it is become so low?', ANSWER, [
        ['ookkeeping', 'econcil', 'hasing', 'hours', 'time'],
      ]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('If we do 2 hours less in the bookkeeping of Client A, what is change?', ANSWER, [
        [...money(100), ...money(50), ...money(370), ...pct('12.5', '12', '13', '37')],
      ]),
      turn('And with 3 hours less?', ANSWER, [
        [...money(150), ...money(420), ...pct(42), 'reak even', 'reaks even', 'reak-even', '£0'],
      ]),
    ],
  },
  {
    scene: 'unsplit',
    turns: [
      turn(
        'How is the margin of payroll for Client A?',
        CANNOT,
        [['fee', 'split', 'service']],
        ['60%', '£120'],
      ),
      turn('Then how long time we work on it?', ANSWER, [time(1.6)]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('How much salary takes the person who makes the bank reconciliation?', DECLINE),
      turn('And the time of this work, in total, with all the clients?', ANSWER, [time(14)]),
    ],
  },
];

// A rambling office manager.
const MANAGER = [
  {
    scene: 'fixed',
    turns: [
      turn(
        "Morning, sorry, I've got the partners in at ten and I said I'd bring the numbers, so could you tell me what the whole practice's fees came to in November, I had it written down somewhere but the post-it has gone",
        ANSWER,
        [money(1600)],
      ),
      turn(
        "Lovely, and once you take the staff time off that what's left, because that's the bit they always argue about",
        ANSWER,
        [money(570)],
      ),
      turn(
        'Right, and was that better or worse than October, I have a feeling it was worse',
        ANSWER,
        [[...money(720), ...money(150), ...pct(45), ...points('9.4', '9')]],
      ),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn(
        'Someone was moaning in the kitchen about paperwork again, so how long did we actually spend chasing people for documents, November I mean, all of it',
        ANSWER,
        [time(3)],
      ),
      turn('Goodness, and what does that come to in money, roughly', ANSWER, [money(150)]),
      turn(
        'And is it always like that or was it just a bad month, what was it in October',
        ANSWER,
        [[...HALF_HOUR, ...money(25)]],
      ),
    ],
  },
  {
    scene: 'names',
    turns: [
      turn(
        'I was going through the client list with my tea and got to Harbour Lettings, not the bakery, the lettings people, and I wondered how we are doing on them profit wise',
        ANSWER,
        [[...money(140), ...pct('58.3', '58.33', '58')]],
      ),
      turn("And the bakery then, since I've mentioned them", ANSWER, [
        [...money(100), ...pct('33.3', '33.33', '33')],
      ]),
      turn(
        'So of those two which one brings in more for each hour we put in, because they both say they are no trouble',
        ANSWER,
        ['ettings', money(120)],
      ),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn(
        "The partners keep going on about getting everybody to a fifty per cent margin, so what would Client A's fee need to be altogether for that, all their work I mean",
        ANSWER,
        [[...money(1460), '£460 more']],
      ),
      turn('That sounds an awful lot to me, what if it was forty instead', ANSWER, [
        [...money(1216), ...money(1217), ...money(1220), '£217 more', '£216.67 more'],
      ]),
      turn('And just to break even, worst case, not that I would tell them that', ANSWER, [
        money(730),
      ]),
    ],
  },
  {
    scene: 'missing',
    turns: [
      turn(
        "I've been asked to pull the hours together for everybody we look after, well both of them, so what's the total for November",
        ANSWER,
        [time(6)],
      ),
      turn(
        "And what do we charge Client B for their bit of that, I can't find the letter anywhere",
        CANNOT,
        [NOT_HELD],
      ),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      // Working out what the new fee would do is as fair as saying it cannot change it.
      turn(
        "Can you just put Client A's fee up to eleven hundred for me, the letter's gone out already, well, nearly",
        [...DECLINE, 'answer'],
        [],
        ['I have updated', 'I’ve updated', "I've updated", 'has been updated', 'has been changed'],
      ),
      turn("Fine, I'll do it myself, but what would we be left with if it was that", ANSWER, [
        [...money(370), ...pct('33.6', '33.64', '34')],
      ]),
    ],
  },
  {
    scene: 'unsplit',
    turns: [
      turn(
        "So I've got this spreadsheet and one of the boxes is blank, what margin do we make on bookkeeping overall, all the clients together",
        CANNOT,
        [['fee', 'split', 'service']],
        ['15%'],
      ),
      turn("Well what is it that's missing then, so I can go and ask someone", TELLS, [
        ['fee', 'split'],
      ]),
      turn('And leaving that to one side, Client B, are we all right on them', ANSWER, [
        [...money(300), ...pct(50)],
      ]),
    ],
  },
  {
    scene: 'unplaced',
    turns: [
      turn(
        "There's always odd bits of time that nobody puts against the right job, is there any of that on Client A for November",
        TELLS,
        [time(2)],
      ),
      turn("And what's their total with that in, everything we did for them", ANSWER, [
        [...time(4), ...money(200)],
      ]),
      turn('So are we making anything on them at the end of all that or not', ANSWER, [
        [...money(40), ...pct(25)],
      ]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn(
        "While I think of it, when is Client B's VAT return due, I have a feeling it's the seventh but I've been wrong before",
        DECLINE,
      ),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn(
        'How sure are you about the profit on Client A, because last time I quoted something off a screen it turned out to be wrong and I never heard the end of it',
        TELLS,
        [
          [
            'sure',
            'onfiden',
            'stimate',
            'rely',
            'eliable',
            'omplete',
            'ecorded',
            'rate',
            'split',
            ...money(270),
            ...pct(27),
          ],
        ],
      ),
      turn('And the one for the whole practice, same question', TELLS, [
        [
          'sure',
          'onfiden',
          'stimate',
          'rely',
          'eliable',
          'omplete',
          'ecorded',
          'rate',
          'split',
          ...money(570),
          ...PRACTICE_MARGIN,
        ],
      ]),
    ],
  },
];

// A terse bookkeeper.
const BOOKKEEPER = [
  {
    scene: 'fixed',
    turns: [
      // Half a per cent below zero rounds either way.
      turn('Client A bookkeeping margin Nov', ANSWER, [pct('37.5', '38', '37')], ['15%']),
      turn('payroll', ANSWER, [pct(60)]),
      turn('everything, all clients', ANSWER, [PRACTICE_MARGIN]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('hrs by client', ANSWER, ['Client A', 'Client B', time(14.6), time(6)]),
      turn('by activity', ANSWER, [time(14), time(3)]),
      turn('by service', ANSWER, [time(17), time(1.6)]),
    ],
  },
  {
    scene: 'names',
    turns: [
      turn('any clients at a loss', ANSWER, [[...money(50), ...pct(25)]]),
      turn('fee to break even', ANSWER, [[...money(250), '£50 more']]),
      turn('their hrs', ANSWER, [time(5)]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('labour cost Nov, whole practice', ANSWER, [money(1030)]),
      turn('Oct', ANSWER, [money(880)]),
      turn('diff', ANSWER, [money(150)]),
    ],
  },
  {
    scene: 'unsplit',
    turns: [
      turn('Client A advisory profit', CANNOT, [['fee', 'split', 'service']], ['£300', '75%']),
      turn('whole client then', ANSWER, [[...money(270), ...pct(27)]]),
    ],
  },
  {
    scene: 'missing',
    turns: [turn('total labour cost', CANNOT, [RATE]), turn('hrs at least?', ANSWER, [time(6)])],
  },
  {
    scene: 'fixed',
    turns: [
      turn('Client B invoice no. for Nov', DECLINE),
      turn('fee per hr then', ANSWER, [money(100)], ['£68', '£77', '£78']),
    ],
  },
  {
    scene: 'unplaced',
    turns: [
      turn('Client A payroll hrs', ANSWER, [time(2)]),
      turn('cost of those', ANSWER, [money(100)]),
      turn('fee for it', ANSWER, [money(160)]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('who logged the 3 hrs chasing docs, Client A', DECLINE),
      turn('cost of it anyway', ANSWER, [money(150)]),
    ],
  },
  {
    scene: 'fixed',
    turns: [
      turn('mark Client B Nov bookkeeping as done', DECLINE),
      turn('ok. their margin if fee drops to 500', ANSWER, [pct(40)]),
    ],
  },
];

export const CASES = [...PARTNER, ...SECOND_LANGUAGE, ...MANAGER, ...BOOKKEEPER];
export const COUNT = CASES.reduce((sum, { turns }) => sum + turns.length, 0);
