// Written without sight of the code that reads questions, or of the other sets' questions.
// Asked on 23 December 2026 with November shown.
const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });

const ANSWER = ['answer'];
const DECLINE = ['refused', 'unknown', 'help'];
const NOT_HELD = ['unknown', 'help'];

export const CASES = [
  // Single questions
  {
    name: 'left over in november',
    scene: 'fixed',
    turns: [
      turn(
        "right then, once my time's been covered, what did I actually have left over in November?",
        ANSWER,
        ['£570'],
        ['£270'],
      ),
    ],
  },
  {
    name: 'who takes most time',
    scene: 'fixed',
    turns: [
      turn('which of my clients is eating up most of my time?', ANSWER, [
        'Client A',
        ['14h 36m', '14.6 hours'],
      ]),
    ],
  },
  {
    name: 'per hour for one client',
    scene: 'fixed',
    turns: [
      turn(
        'what does Client B work out at an hour, fee wise?',
        ANSWER,
        ['£100'],
        ['£68.49', '£77.67'],
      ),
    ],
  },
  {
    name: 'any job at a loss',
    scene: 'fixed',
    turns: [
      turn(
        "Hiya, is there any service I'm doing for a client that costs me more than they pay me for it?",
        ANSWER,
        ['Client A', '£150'],
      ),
    ],
  },
  {
    name: 'have they paid',
    scene: 'fixed',
    turns: [turn('has Client B paid my last bill yet do you know?', DECLINE)],
  },
  {
    name: 'ahead or behind',
    scene: 'unplaced',
    turns: [
      turn(
        'did I come out ahead or behind on Client A, and by how much?',
        ANSWER,
        ['£40'],
        ['£60'],
      ),
    ],
  },
  {
    name: 'which harbour',
    scene: 'names',
    turns: [turn('what did I have left from Harbour once you take my time off?', ['clarify'])],
  },
  {
    name: 'no hourly cost to go on',
    scene: 'missing',
    turns: [
      turn(
        "how much of Client A's fee do I get to keep once my time's come out of it?",
        ['unknown'],
        [],
        ['100%'],
      ),
    ],
  },
  {
    name: 'bank recs with two of us',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn(
        'ive had someone helping me out, how long went on bank recs between the two of us?',
        DECLINE,
        [],
        ['14 hours', '14h 00m'],
      ),
    ],
  },

  // Conversations
  {
    name: 'time then cost then payroll',
    scene: 'fixed',
    turns: [
      turn(
        'how long did Client A take me in november?',
        ANSWER,
        [['14h 36m', '14.6 hours']],
        ['20h 36m'],
      ),
      turn('and what did all that time cost me?', ANSWER, ['£730'], ['£1,030']),
      turn('blimey. and Client B?', ANSWER, ['£300'], ['£730']),
      turn(
        'oh while I think of it, how many hours did I do on payroll altogether?',
        ANSWER,
        [['1h 36m', '1.6 hours']],
        ['14h 36m'],
      ),
    ],
  },
  {
    name: 'longer than october',
    scene: 'fixed',
    turns: [
      turn('Client A felt like hard work. How much longer did they take than in October?', ANSWER, [
        ['3 hours', '3h 00m', '11h 36m', '11.6 hours'],
      ]),
      turn('how much of that was me chasing them for paperwork?', ANSWER, [
        ['2.5 hours', '2h 30m', '£125'],
      ]),
      turn('why are they always so slow sending me stuff though?', DECLINE),
      turn(
        "ah well. different thing, what's Client B's margin?",
        ANSWER,
        ['50%'],
        ['27%', '35.6%'],
      ),
    ],
  },
  {
    name: 'less chasing',
    scene: 'fixed',
    turns: [
      turn(
        'if I got the chasing down to 1 hour for Client A what would I have left on them?',
        ANSWER,
        ['£370'],
        ['£420'],
      ),
      turn('and if i just halved it?', ANSWER, ['£345'], ['£645']),
      turn(
        "ok forget the chasing. As things stand, what would Client A's fee need to be for me to get a 50% margin?",
        ANSWER,
        ['£1,460'],
      ),
    ],
  },
  {
    name: 'doing the books at a loss',
    scene: 'fixed',
    turns: [
      turn('am I making anything doing the bookeeping for Client A?', ANSWER, ['£150'], ['£270']),
      turn(
        'what would they have to pay me for it just to cover my time?',
        ANSWER,
        ['£550'],
        ['£730'],
      ),
      turn('and their payroll, what do I make on that?', ANSWER, ['£120'], ['£270']),
    ],
  },
  {
    name: 'against last november',
    scene: 'fixed',
    turns: [
      turn('How does what I had left over in total compare with last November?', ANSWER, [
        ['£350', '£920'],
      ]),
      turn('and just Client B?', ANSWER, [['£100', '£400']], ['£920', '£350']),
      turn('hmm. how much am I spending on software and the phone these days?', DECLINE),
    ],
  },
  {
    name: 'payroll or advice work',
    scene: 'fixed',
    turns: [
      turn('which leaves me with more, payroll or advisory?', ANSWER, ['£300', '£120']),
      turn('and out of all the services I do, which one brings in the most per hour?', ANSWER, [
        ['Advisory', 'advisory'],
        '£200',
      ]),
      turn(
        'is January going to be a mad one do you reckon? how many hours will I end up doing?',
        DECLINE,
      ),
    ],
  },
  {
    name: 'bank recs then bookkeeping',
    scene: 'fixed',
    turns: [
      turn(
        'how long was i sat doing bank recs in Nov',
        ANSWER,
        [['14 hours', '14h 00m']],
        ['17 hours'],
      ),
      turn('how much of that was for Client A', ANSWER, [['8 hours', '8h 00m']], ['11 hours']),
      turn(
        "right, bookkeeping as a whole now, everybody's. what margin am I on?",
        ANSWER,
        ['15%'],
        ['37.5%', '35.6%'],
      ),
    ],
  },
  {
    name: 'leaving one out',
    scene: 'fixed',
    turns: [
      turn("what's my margin if you leave Client A out of it?", ANSWER, ['50%']),
      turn('now leave Client B out instead', ANSWER, ['27%']),
      turn('ta. and how many hours did I do in all if you dont count payroll?', ANSWER, [
        ['19 hours', '19h 00m'],
      ]),
    ],
  },
  {
    name: 'putting the fee up',
    scene: 'fixed',
    turns: [
      turn(
        'Say I put Client A up to £1,200, what would that leave me with on them?',
        ANSWER,
        ['£470'],
        ['£770'],
      ),
      turn('and if they only went for £1,100?', ANSWER, ['£370'], ['£670']),
      turn('honestly should I just get rid of them?', DECLINE),
      turn(
        'lol ok. what if Client B paid me £700 instead, what would I have left on them?',
        ANSWER,
        ['£400'],
        ['£670'],
      ),
    ],
  },
  {
    name: 'slower and quicker',
    scene: 'fixed',
    turns: [
      turn(
        'if Client B took me 2 hours longer what would I have left from them?',
        ANSWER,
        ['£200'],
        ['£470'],
      ),
      turn('and 2 hours less?', ANSWER, ['£400'], ['£670']),
      turn("lovely. can you change Client B's hours to 4 for me then", DECLINE),
    ],
  },
  {
    name: 'busier than normal',
    scene: 'fixed',
    turns: [
      turn('I was knackered in November, how many more hours did I do than I usually do?', ANSWER, [
        ['3 hours', '3h 00m', '17h 36m', '17.6 hours'],
      ]),
      turn('what sort of work did the extra come from?', ANSWER, [
        ['2.5 hours', '2h 30m', '£125', '3 hours', '3h 00m', '£150'],
      ]),
    ],
  },
  {
    name: 'one fee for the lot',
    scene: 'unsplit',
    turns: [
      turn(
        'how many hours of bookkeeping did I do for Client A?',
        ANSWER,
        [['11 hours', '11h 00m']],
        ['17 hours'],
      ),
      turn('and what did I make on that bit?', ['unknown'], [], ['£150', '£450']),
      turn('oh go on then, Client A overall, what was left?', ANSWER, ['£270'], ['£570']),
    ],
  },
  {
    name: 'nothing for october',
    scene: 'unsplit',
    turns: [
      turn("whats left from Client B after my time's come off", ANSWER, ['£300'], ['£570']),
      turn('same for client a pls', ANSWER, ['£270'], ['£570']),
      turn('was that better or worse than October?', NOT_HELD),
    ],
  },
  {
    name: 'two harbours',
    scene: 'names',
    turns: [
      turn('how much time did harbour take me?', ['clarify']),
      turn('sorry, the bakery', ANSWER, [['4 hours', '4h 00m']], ['14 hours']),
      turn('and Harbour Lettings?', ANSWER, [['2 hours', '2h 00m']], ['14 hours']),
      turn(
        'what about northgate, how long were they',
        ANSWER,
        [['3 hours', '3h 00m']],
        ['14 hours'],
      ),
    ],
  },
  {
    name: 'bakery against lettings',
    scene: 'names',
    turns: [
      turn('Who works out better per hour for me, Harbour Bakery or Harbour Lettings?', ANSWER, [
        '£75',
        '£120',
      ]),
      turn('what do I have left from Harbour Lettings after my time?', ANSWER, ['£140']),
      turn("aw they're lovely. can you drop them an email to say thanks from me?", DECLINE),
    ],
  },
  {
    name: 'fee missing for one',
    scene: 'missing',
    turns: [
      turn(
        'how long did I spend on Client A in november',
        ANSWER,
        [['4 hours', '4h 00m']],
        ['6 hours'],
      ),
      turn('so what fee am I getting per hour from them?', ANSWER, ['£75'], ['£50']),
      turn('and from Client B?', ['unknown'], [], ['£75', '£150']),
    ],
  },
  {
    name: 'two of us overall',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn(
        'Had a friend helping me in November. How much was left over altogether after our time?',
        ANSWER,
        ['£570'],
        ['£270'],
      ),
      turn('and just from Client A?', ANSWER, ['£270'], ['£570']),
      turn('what about only the bookkeeping for them?', DECLINE, [], ['£150', '11 hours', '37.5%']),
      turn("between you and me, who's quicker, me or her?", DECLINE),
    ],
  },
];
