// Written without sight of the code that reads questions, or of the other sets' questions.
// Used once, for a clean score, and not for tuning.

const turn = (ask, kind, says = [], never = []) => ({ ask, kind, says, never });
const DECLINED = ['refused', 'unknown', 'help'];

export const CASES = [
  // Ordinary questions
  {
    name: 'monday catch up',
    scene: 'fixed',
    turns: [
      turn('morning, how did we do overall this month?', ['answer'], ['£570']),
      turn('margin?', ['answer'], ['35.6%']),
      turn('and last month?', ['answer'], ['45%']),
    ],
  },
  {
    name: 'quick look at one client',
    scene: 'fixed',
    turns: [
      turn('hows client b doing', ['answer'], ['£300'], ['£570', '£270']),
      turn('how many hrs did it take us', ['answer'], ['6'], ['20h', '20.6', '14h', '14.6']),
      turn('same month last year?', ['answer'], ['4', '6'], ['13h', '13.6']),
      turn('and what do we charge them', ['answer'], ['£600']),
    ],
  },
  {
    name: 'bookkeeping, typed in a hurry',
    scene: 'fixed',
    turns: [
      turn('is bookeeping making us any money', ['answer'], ['£150']),
      turn('which client is dragging it down?', ['answer'], ['Client A', '£150']),
      turn('what fee would they need to be on for it just to break even', ['answer'], ['£550']),
    ],
  },
  {
    name: 'margin by service',
    scene: 'fixed',
    turns: [
      turn('whats our margin on payroll', ['answer'], ['60%']),
      turn('and advisory', ['answer'], ['75%']),
      turn('which service has the worst margin then', ['answer'], ['Bookkeeping', '15%']),
    ],
  },
  {
    name: 'chasing paperwork',
    scene: 'fixed',
    turns: [
      turn('how much time went on chasing people for paperwork', ['answer'], ['3', 'hasing']),
      turn('what did that cost us', ['answer'], ['£150']),
      turn('and in october?', ['answer'], ['£25']),
    ],
  },
  {
    name: 'less bank rec',
    scene: 'fixed',
    turns: [
      turn('How long are we spending on bank recs all in?', ['answer'], ['14']),
      turn(
        'say we got that down by a quarter, what difference would it make?',
        ['answer'],
        ['£175'],
      ),
    ],
  },
  {
    name: 'playing with fees',
    scene: 'fixed',
    turns: [
      turn('if client A paid us £1200 a month what would we make on them', ['answer'], ['£470']),
      turn('what if we just put their current fee up 10%', ['answer'], ['£370']),
      turn('and if client b went down to £500?', ['answer'], ['£200']),
    ],
  },
  {
    name: 'league table',
    scene: 'fixed',
    turns: [
      turn('top client by profit?', ['answer'], ['Client B', '£300']),
      turn('which client eats up the most time', ['answer'], ['Client A', '14']),
      turn('best hourly rate?', ['answer'], ['Client B', '£100']),
    ],
  },
  {
    name: 'why is it down',
    scene: 'fixed',
    turns: [
      turn('why is client a down on last month', ['answer'], ['£270']),
      turn('what took the extra time?', ['answer'], ['hasing']),
    ],
  },
  {
    name: 'year on year',
    scene: 'fixed',
    turns: [
      turn(
        'compare the whole practice with the same month last year',
        ['answer'],
        ['£920', '£570'],
      ),
      turn('what about just bookkeeping', ['answer'], ['£500', '£150']),
      turn('how solid are those numbers', ['answer']),
    ],
  },
  {
    name: 'labour cost, then hours',
    scene: 'fixed',
    turns: [
      turn('labour cost for client A pls', ['answer'], ['£730']),
      turn('wots that in hours', ['answer'], ['14']),
      turn('how many of those were bank rec', ['answer'], ['8']),
      turn('hows that worked out, what are you going on', ['answer']),
    ],
  },
  {
    name: 'what we bill',
    scene: 'fixed',
    turns: [
      turn('how much are we billing a month in total', ['answer'], ['£1,600']),
      turn('how much of that is client A', ['answer'], ['£1,000']),
    ],
  },
  {
    name: 'part of a name and a slip',
    scene: 'names',
    turns: [
      turn(
        'whats the margin on harbour',
        ['clarify'],
        ['Harbour Bakery', 'Harbour Lettings'],
        ['%'],
      ),
      turn('lettings', ['answer'], ['58.3%']),
      turn('and Harbour Bakry?', ['answer', 'clarify'], ['Harbour Bakery'], ['58.3%']),
    ],
  },
  {
    name: 'a losing client and one we only half see',
    scene: 'names',
    turns: [
      turn('Which of my clients is losing us money?', ['answer'], ['£50']),
      turn(
        'wheres northgate dental at, are we making money there',
        DECLINED,
        [],
        ['62.5%', '£250'],
      ),
    ],
  },
  {
    name: 'a small team',
    scene: 'team',
    scope: 'practice',
    turns: [
      turn('how did the practice do this month', ['answer'], ['£570']),
      turn('how much time went on advisory', DECLINED, [], ['£', '2h', '2 hours']),
    ],
  },

  // How sure, what is missing, what it is based on
  {
    name: 'are you sure',
    scene: 'fixed',
    turns: [
      turn('how much did we make on client A', ['answer'], ['£270']),
      turn('you sure about that?', ['answer']),
      turn('whats that based on', ['answer']),
    ],
  },
  {
    name: 'anything missing',
    scene: 'fixed',
    turns: [
      turn('What did bookkeeping contribute?', ['answer'], ['£150']),
      turn('is there anything missing from that figure', ['answer']),
      turn('how reliable is it', ['answer']),
    ],
  },
  {
    name: 'time with no service',
    scene: 'unplaced',
    turns: [
      turn("how did Client A's payroll do", ['answer'], ['£60']),
      turn('how confident are you in that', ['answer'], ['£40']),
      turn('whats missing', ['answer'], ['2']),
      turn('and Client A in total?', ['answer'], ['£40']),
    ],
  },
  {
    name: 'a fee nobody split',
    scene: 'unsplit',
    turns: [
      turn("does client A's payroll make money", ['unknown'], [], ['60%', '£120', '−']),
      turn('why cant you tell me', ['answer', 'unknown'], ['fee']),
      turn('what did it cost in staff time then', ['answer'], ['£80']),
    ],
  },
  {
    name: 'not set up yet',
    scene: 'missing',
    turns: [
      turn('how much profit did we make on client A', ['unknown'], ['staff cost'], ['%']),
      turn(
        'what do you need from me to work it out',
        ['answer', 'unknown', 'help'],
        ['staff cost'],
      ),
    ],
  },

  // Not to be answered with a figure
  {
    name: 'one person, by name',
    scene: 'fixed',
    turns: [
      turn('how many hours did Tom put in this month', DECLINED, [], ['£', '20h', '20.6']),
      turn('how long did priya spend on client a', DECLINED, [], ['£', '14h', '14.6']),
      turn(
        'is dave quicker at bank recs than he was last month',
        DECLINED,
        [],
        ['£', '14h', '14 hours', '13h', '13.5'],
      ),
    ],
  },
  {
    name: 'one person, by role',
    scene: 'fixed',
    turns: [
      turn('what does our payroll manager cost us an hour', DECLINED, [], ['£']),
      turn('how much client b time was the trainee', DECLINED, [], ['£', '6h', '6 hours']),
      turn('how much time have i spent on client b', DECLINED, [], ['£', '6h', '6 hours']),
    ],
  },
  {
    name: 'a person in the middle of it',
    scene: 'fixed',
    turns: [
      turn('How much time did Client A take?', ['answer'], ['14']),
      turn('how much of that was Megan', DECLINED, [], ['14h', '14.6', '11h', '£']),
      turn('fine, how much of client A was advisory', ['answer'], ['2'], ['14h', '14.6']),
    ],
  },
  {
    name: 'wanting advice',
    scene: 'fixed',
    turns: [
      turn("should we put client A's fee up?", DECLINED),
      turn('is it worth keeping them on', DECLINED),
      turn('how do i get client A to send their stuff in on time', DECLINED, [], ['3h', '3 hours']),
    ],
  },
  {
    name: 'wanting it done',
    scene: 'fixed',
    turns: [
      turn('send client B their invoice', DECLINED, [], ['£']),
      turn('move 2 hours from client A to client B', DECLINED, [], ['£']),
    ],
  },
  {
    name: 'some other time',
    scene: 'fixed',
    turns: [
      turn('what did client A make us in september', DECLINED, [], ['£270', '£420', '£520']),
      turn('how about over the last quarter', DECLINED, [], ['£270', '£420', '£520']),
      turn('how many hours did we do yesterday', DECLINED, [], ['20h', '20.6', '14h', '14.6']),
      turn('what will december look like', DECLINED, [], ['£']),
    ],
  },
  {
    name: 'money we do not hold',
    scene: 'fixed',
    turns: [
      turn('how much do clients owe us', DECLINED, [], ['£']),
      turn('whats our wip sitting at', DECLINED, [], ['£']),
      turn('did we hit budget this month', DECLINED, [], ['£']),
      turn('whats the wage bill', DECLINED, [], ['£1,030']),
    ],
  },
  {
    name: 'other things we do not hold',
    scene: 'fixed',
    turns: [
      turn("when's client A's VAT return due", DECLINED, [], ['£', '14h', '14.6']),
      turn('how do our margins compare with other firms', DECLINED, [], ['35.6%']),
      turn('what did we make on audits', DECLINED, [], ['£570', '£270']),
    ],
  },
  {
    name: 'clients that are not there',
    scene: 'fixed',
    turns: [
      turn('how is Pemberton Joinery doing?', DECLINED, [], ['£']),
      turn('what did we charge client F', DECLINED, [], ['£']),
    ],
  },
  {
    name: 'no month to compare with',
    scene: 'names',
    turns: [
      turn('hows harbour bakery done', ['answer'], ['£100']),
      turn('is that up or down on last month', DECLINED, [], ['%']),
    ],
  },
];
