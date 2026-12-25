import type { Selection } from '@mirror/core';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { askedToDo, carryOut, type Tools } from '../../lib/act.ts';
import {
  type Advise,
  adviceAnswer,
  asksForAdvice,
  type Known,
  NOTHING_KNOWN,
  suggestionFor,
} from '../../lib/advice.ts';
import {
  type Answer,
  answer,
  type Context,
  contextAfter,
  type Months,
  NO_CONTEXT,
  OPENERS,
  type Operation,
  TIME_OPENERS,
} from '../../lib/ask.ts';
import { answerAboutChange } from '../../lib/ask-change.ts';
import { everyName } from '../../lib/clients/directory.ts';
import type { MirrorDB } from '../../lib/db.ts';
import {
  type Asked,
  adviceMeant,
  type Choice,
  choicesFor,
  NONE_OF_THESE,
  picked,
  whileAsked,
} from '../../lib/did-you-mean.ts';
import { download } from '../../lib/download.ts';
import { clientText, type ExploreState, phraseFor } from '../../lib/explore.ts';
import { type Help, helpAnswer, helpAsked, helpMeant } from '../../lib/help.ts';
import { putAway } from '../../lib/insights.ts';
import { clientsIn, interpret, respelt } from '../../lib/interpret.ts';
import { LINKS } from '../../lib/links.ts';
import { Mark } from '../../lib/Mark.tsx';
import { practiceRole } from '../../lib/practice.ts';
import { type AskedOf, letterOf, questionFile } from '../../lib/question-file.ts';
import { hasReader, openReader, readByModel } from '../../lib/question-model.ts';
import type { SheetRequest } from '../../lib/RequestSheet.tsx';
import { readTwice, readyWeights } from '../../lib/second-reader.ts';
import { type Idea, ideaOf, ideas, sameWords } from '../../lib/suggest.ts';
import { type Understood, understood } from '../../lib/understood.ts';
import { Next, type Offer, Reply } from './AskReply.tsx';

interface Turn {
  id: number;
  question: string;
  operation: Operation;
  /** What it could take as already said. */
  from: Selection;
  /** An answer from a change being measured, which these figures are no part of. */
  about?: Answer;
  /** What the person asked for advice on. Worked out afresh, like the figures. */
  advise?: Advise;
  /** What Mirror asks back when it is not clear enough what was meant. */
  asked?: Asked;
  /** Read from what was typed, so it may have been misread. */
  typed?: true;
  /** The person said it meant something else, which is what `operation` now is. */
  changed?: { first: Operation };
  /** A question about Mirror itself. */
  help?: Help;
  /** Several of those, when it is not clear which. */
  offerHelp?: Help[];
  /** Something asked to be done. Nothing is done until its button is pressed. */
  offer?: Offer;
  /** What is missing before it could be offered. */
  say?: string;
}

/** An answer in one line, with no figures. */
const plainly = (lead: string, next: string[] = []): Answer => ({
  kind: 'clarify',
  lead,
  support: [],
  caution: null,
  slice: null,
  scope: '',
  next,
});
const UNDO =
  /^((please|ok|no|oh|wait|sorry|actually) )*(undo|undo (that|it|this)|put (it|that) back|change it back)( please)?$/;
const DO_IT =
  /^((yes|yep|yeah|ok|okay|sure|please|go on|just) )*(y|yes|yep|yeah|ok|okay|sure|go ahead|go on|go for it|do it|do that|please do|please|confirm)( please| then| thanks)*$/;
const LEAVE_IT =
  /^((no|nope|oh|actually|please|sorry) )*(n|no|nope|(cancel|stop)( it| that)?|dont|dont do (it|that)|leave it|never mind|forget it|not now)( please| thanks| thank you)*$/;
const CHASING = new Set(['chasing_documents', 'finding_invoices']);

/** After "None of these". */
const NOT_THOSE: Answer = {
  kind: 'help',
  lead: 'Sorry, Mirror didn’t follow that.',
  support: [
    'Try naming a client or a service, and what you want to know: time, cost, fee or profit.',
  ],
  caution: null,
  slice: null,
  scope: '',
  next: [],
};

/** Asks which of the likely readings was meant. No figure is given until one is chosen. */
const askedBack = ({ choices, note }: Asked, months: Months): Answer => {
  const which = choices.length > 1 ? 'one of these' : 'this';
  const said = note && answer(note, months).lead;
  return {
    kind: 'clarify',
    lead: said ?? `Did you mean ${which}?`,
    support: said ? [`Or did you mean ${which}?`] : [],
    caution: null,
    slice: null,
    scope: '',
    next: [...choices.map((c) => c.text), NONE_OF_THESE],
  };
};

/** Read once, when someone goes to type a question. Without them the rules answer alone. */
let loaded: Promise<ReturnType<typeof readyWeights> | null> | undefined;
const weights = () => {
  loaded ??= import('../../lib/reader-weights.json').then(
    (m) => readyWeights(m.default),
    () => null,
  );
  return loaded;
};

/**
 * Questions about the figures shown, answered on this page. Only what was asked is kept, and only
 * while the page is open: answers are worked out afresh, so they always match the figures now.
 */
export function Ask({
  db,
  months,
  where,
  zone,
  tools,
  onShow,
  onTalk,
  onDone,
  onMention,
}: {
  db: () => Promise<MirrorDB>;
  months: Months;
  /** What the figures below are narrowed to, which the first question starts from. */
  where: Selection;
  zone: string;
  tools: Tools;
  onShow: (slice: ExploreState) => void;
  /** Opens the form to contact Reveal. */
  onTalk: (request: SheetRequest) => void;
  /** Something in the records was changed. */
  onDone: () => Promise<unknown>;
  /** Asks to offer a question about Reveal, which is seldom allowed. Yes counts as having done it. */
  onMention: () => Promise<boolean>;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [known, setKnown] = useState<Known>(NOTHING_KNOWN);
  /** The one answer that offers a question about Reveal, if any. */
  const [mention, setMention] = useState<number | null>(null);
  /** Closed until something is typed again. */
  const [closed, setClosed] = useState(false);
  const [at, setAt] = useState(-1);
  const [file, setFile] = useState<string | null>(null);
  /** The question being read, shown until there is an answer to it. */
  const [reading, setReading] = useState<string | null>(null);
  /** Whether that is taking long enough to say so. */
  const [slow, setSlow] = useState(false);
  const count = useRef(0);
  /** Every name a client has had while this was open: a question may use one since changed. */
  const named = useRef(new Set<string>());
  for (const { label } of months.now.names.values()) if (label) named.current.add(label);
  const busy = useRef<'asking' | 'doing' | null>(null);
  /** Counts the questions asked. One that was cleared away before its answer came is not answered. */
  const run = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const sent = turns.length;
  // A new message is brought to the top of the thread, so that its answer is read from the start.
  useEffect(() => {
    const newest = box.current?.lastElementChild;
    if ((sent > 0 || reading) && newest instanceof HTMLElement)
      box.current?.scrollTo({ top: newest.offsetTop - 18 });
  }, [sent, reading]);
  useEffect(() => {
    if (reading === null) return;
    const timer = setTimeout(() => setSlow(true), 400);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [reading]);
  const starters = months.now.profit.input.clients.some((c) => c.feePence !== null)
    ? OPENERS
    : TIME_OPENERS;
  let context: Context = { ...NO_CONTEXT, where: turns[0]?.from ?? where };
  const given = turns.map((t) => {
    const before = context;
    const blank = { ...t, suggestion: null, taken: null };
    // Help says nothing of the figures, so what is being talked about stays as it was.
    if (t.help) return { ...blank, a: helpAnswer(t.help) };
    if (t.offerHelp) {
      const asks = t.offerHelp.map((h) => h.ask);
      return {
        ...blank,
        a: plainly(`Did you mean ${asks.length > 1 ? 'one of these' : 'this'}?`, [
          ...asks,
          NONE_OF_THESE,
        ]),
      };
    }
    if (t.say) return { ...blank, a: plainly(t.say) };
    if (t.offer) {
      const { action, lead, support } = t.offer.proposal;
      if ('orgKey' in action)
        context = { ...context, where: { client: action.orgKey }, focus: null };
      const open = t.offer.state === 'open' || t.offer.state === 'busy';
      return { ...blank, a: { ...plainly(lead), support: open ? support : [] } };
    }
    // No figure is given until one is chosen. What was named is still what is being talked about.
    if (t.asked) {
      context = whileAsked(t.operation, t.asked, context);
      return { ...blank, a: askedBack(t.asked, months) };
    }
    if (t.about) return { ...blank, a: t.about };
    if (t.advise) {
      const a = adviceAnswer(months, t.advise, known);
      // After an answer held back, a question starts from everything again.
      const where = a.kind === 'refused' ? {} : (a.focus ?? t.advise.where);
      const operation = { op: 'figure', measure: 'contribution', where, period: 'now' } as const;
      context = { operation, where, focus: null, advised: true };
      return { ...blank, a };
    }
    const a = answer(t.operation, months);
    context = contextAfter(t.operation, a, context);
    return {
      ...t,
      a: withStep(t.operation, a, months),
      suggestion: suggestionFor(t.operation, a, months, known),
      taken: t.typed ? takenAs(t, before, months) : null,
    };
  });
  // Where time went on finding and chasing, what Reveal does bears on it. Asked of the first one.
  const chased = given.find(({ a, operation: o }) => {
    const activity = a.focus?.activity ?? ('where' in o ? o.where.activity : undefined);
    return a.kind === 'answer' && activity !== undefined && CHASING.has(activity);
  })?.id;
  const asksToMention = useRef(onMention);
  asksToMention.current = onMention;
  useEffect(() => {
    if (chased === undefined) return;
    asksToMention.current().then(
      (may) => may && setMention(chased),
      () => undefined,
    );
  }, [chased]);
  // Something worth doing is said once in a conversation, not after every answer about it.
  const said = new Set<string>();
  const thread = given.map((t) => {
    if (t.id === mention) t.a = { ...t.a, next: [...t.a.next, 'Could Reveal do the chasing?'] };
    const again = t.suggestion !== null && said.has(t.suggestion.step);
    for (const step of [t.a.lead, t.suggestion?.step]) if (step) said.add(step);
    return again ? { ...t, suggestion: null } : t;
  });
  const about = Object.keys(where).length > 0 ? phraseFor(months.now, where) : null;
  const fits = closed || busy.current ? [] : ideas(text, months);
  /** Empties the box for the next question, and puts the person back in it. */
  const next = () => {
    setText('');
    setAt(-1);
    input.current?.focus({ preventScroll: true });
  };
  const put = (turn: Omit<Turn, 'id' | 'from'>) => {
    const made: Turn = { ...turn, id: ++count.current, from: context.where };
    setTurns((all) => [...all, made]);
    setFile(null);
  };
  /** For what was pressed. While a typed question is being read, that comes first. */
  const add = (turn: Omit<Turn, 'id' | 'from'>) => {
    if (busy.current) return;
    put(turn);
    next();
  };
  const lost: Operation = { op: 'unclear' };
  const helped = (help: Help, question = help.ask) => add({ question, operation: lost, help });
  /** One of the questions suggested. It stands for one answer already, so it is not read. */
  const pick = (idea: Idea) =>
    'help' in idea ? helped(idea.help) : add({ question: idea.text, operation: idea.operation });
  const setOffer = (id: number, change: Partial<Offer>) =>
    setTurns((all) =>
      all.map((t) => (t.id === id && t.offer ? { ...t, offer: { ...t.offer, ...change } } : t)),
    );
  /** Does what was offered, or puts it back. The only place in the chat that changes a record. */
  const onOffer = async (turn: Turn, say: 'yes' | 'no' | 'undo') => {
    const { offer } = turn;
    if (!offer || busy.current) return;
    if (say === 'no') return setOffer(turn.id, { state: 'declined' });
    busy.current = 'doing';
    setOffer(turn.id, say === 'yes' ? { state: 'busy' } : {});
    let now: Partial<Offer>;
    try {
      const d = await db();
      if (say === 'yes')
        now = { state: 'done', done: await carryOut(d, offer.proposal.action, tools) };
      else if (await offer.done?.undo?.(d)) now = { state: 'undone' };
      else
        now = {
          done: { said: 'It has been changed again since, so it was left. You can set it above.' },
        };
    } catch {
      now = {
        state: 'done',
        done: { said: 'That could not be saved. Nothing more was changed; try it on the page.' },
      };
    }
    // Said once the figures have caught up, so that the next question is about the new ones. If
    // they could not be read again, what was saved is saved all the same.
    await onDone().catch(() => {});
    busy.current = null;
    setOffer(turn.id, now);
  };
  /** A question offered as a button is known to the rules. A typed one is read twice. */
  const ask = async (question: string, typed = false) => {
    const asked = question.trim().slice(0, 300);
    // One at a time: a question typed while the last is being answered stays in the box.
    if (!asked || busy.current) return;
    const bare = asked
      .toLowerCase()
      .replace(/['’.,!]/g, '')
      .trim();
    const newest = turns.at(-1);
    if (typed && newest?.offer?.state === 'open' && (DO_IT.test(bare) || LEAVE_IT.test(bare))) {
      setText('');
      return onOffer(newest, DO_IT.test(bare) ? 'yes' : 'no');
    }
    const undoable = turns.findLast((t) => t.offer?.state === 'done' && t.offer.done?.undo);
    if (typed && UNDO.test(bare) && undoable) {
      setText('');
      return onOffer(undoable, 'undo');
    }
    if (typed && newest?.offerHelp) {
      const chosen = picked(
        asked,
        newest.offerHelp.map((h) => ({ text: h.ask, operation: lost })),
      );
      const help = newest.offerHelp.find(
        (h) => typeof chosen === 'object' && h.ask === chosen?.text,
      );
      if (help) return helped(help);
      if (chosen === 'none') return choose(null);
    }
    const now = Date.now();
    const waiting = turns.at(-1)?.asked;
    const reply = typed && waiting ? picked(asked, waiting.choices) : null;
    if (reply && waiting) {
      if (reply === 'again') {
        return add({ question: asked, operation: lost, asked: waiting });
      }
      return choose(reply === 'none' ? null : reply);
    }
    // Mirror's own questions are known. One typed word for word is taken as if it were pressed.
    if (typed) {
      const choices = turns.findLast((t) => t.asked)?.asked?.choices;
      const choice = choices?.find((c) => sameWords(c.text, asked));
      if (choice) return choose(choice);
      const newest = thread.at(-1);
      const offered = newest ? newest.a.next : starters;
      if (!newest?.asked && !newest?.offerHelp && offered.some((q) => sameWords(q, asked)))
        return ask(asked);
      const idea = ideaOf(asked, months, context);
      if (idea) return pick(idea);
    }
    busy.current = 'asking';
    const mine = ++run.current;
    // Whatever is typed from here on is the next question, and stays in the box.
    next();
    const ready = typed ? await weights() : null;
    // Shown as it was typed, and read with its commonest slips put right.
    const read = typed ? respelt(asked, months.now) : asked;
    const done = (turn: Omit<Turn, 'id' | 'from'>) => {
      if (run.current !== mine) return;
      busy.current = null;
      setReading(null);
      put(typed ? { ...turn, typed } : turn);
    };
    const d = await db().catch(() => null);
    // Asked to do something: it is offered, and done only when its button is pressed.
    const before = turns.at(-1)?.question;
    const task =
      d &&
      (await askedToDo(d, read, context, months.now, now, zone, before, asked).catch(() => null));
    if (task)
      return done({
        question: asked,
        operation: lost,
        ...('say' in task ? task : { offer: { proposal: task.proposal, state: 'open' } }),
      });
    const { rest } = clientsIn(read, months.now);
    const help = helpAsked(rest, context);
    if (help) return done({ question: asked, operation: lost, help });
    const operation = typed
      ? readTwice(read, context, months.now, now, ready)
      : interpret(read, context, months.now, now);
    const last = turns.findLast((t) => !t.asked)?.advise ?? null;
    const advice = asksForAdvice(read, context, months, last, Date.now());
    let about = advice && 'answer' in advice ? advice.answer : null;
    try {
      const d = await db();
      about ??= await answerAboutChange(d, read, Date.now(), operation, months).catch(() => null);
      setKnown({ away: await putAway(d), owner: (await practiceRole(d)) === 'owner' });
    } catch {
      // The figures can answer without it.
    }
    const turn = { question: asked, operation };
    const seen = [read, operation, context, months.now, last, now, ready] as const;
    const advise =
      advice && 'where' in advice ? advice : about || advice ? null : adviceMeant(...seen);
    if (about) return done({ ...turn, about });
    const near =
      typed && !advise ? helpMeant(read, operation, context, months.now, now, ready) : null;
    if (near && 'help' in near) return done({ ...turn, operation: lost, help: near.help });
    const back = advise ? null : choicesFor(...seen);
    if (typed && hasReader && run.current === mine) {
      setReading(asked);
      const said = turns.findLast((t) => t.question !== NONE_OF_THESE)?.question ?? null;
      const asking = { typed: asked, question: read, before: said, context, last, months, now };
      const meant = advise ? { advise } : { operation };
      const made = await readByModel({ meant, asked: back }, asking);
      if (made === 'not-followed')
        return done({
          question: asked,
          operation: lost,
          ...(near ? { offerHelp: near.offer } : {}),
        });
      if (typeof made === 'object') {
        if ('asked' in made) return done({ ...turn, asked: made.asked });
        return done({ ...turn, ...made.meant });
      }
    }
    if (advise) return done({ ...turn, advise });
    if (back) return done({ ...turn, asked: back });
    done(near ? { ...turn, operation: lost, offerHelp: near.offer } : turn);
  };
  /** One of the readings Mirror offered, or none of them. It is answered as it is, not read again. */
  const choose = (choice: Choice | null) =>
    add({
      question: choice?.text ?? NONE_OF_THESE,
      operation: choice && 'operation' in choice ? choice.operation : lost,
      ...(choice && 'advise' in choice ? { advise: choice.advise } : {}),
      ...(choice ? {} : { about: NOT_THOSE }),
    });
  const onKey = (e: KeyboardEvent) => {
    if (fits.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      // One place more than there are, which is the person's own words again.
      setAt((i) => ((i + 1 + step + fits.length + 1) % (fits.length + 1)) - 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setClosed(true);
      setAt(-1);
    }
  };
  const letter = file === null ? null : letterOf(file);
  const asksOf = (): AskedOf[] =>
    turns
      .filter((t) => t.question !== NONE_OF_THESE)
      .map((t) => ({
        question: t.question,
        operation: t.operation,
        typed: t.typed === true,
        came: t.help
          ? 'help'
          : t.offer || t.say
            ? 'did'
            : t.asked || t.offerHelp
              ? 'offered'
              : t.changed
                ? 'changed'
                : t.operation.op === 'unclear' && !t.about && !t.advise
                  ? 'missed'
                  : 'answered',
      }));
  return (
    <section className="card panel ask-panel" aria-labelledby="ask-title">
      <div className="panel-head">
        <h2 id="ask-title">Ask about these figures</h2>
        <span className="meta">
          worked out on this computer; nothing is sent. Typed questions are experimental: check that
          each answer is about what you asked
        </span>
        {turns.length > 0 && (
          <button
            type="button"
            className="link end"
            onClick={() => {
              if (busy.current === 'asking') {
                run.current++;
                busy.current = null;
                setReading(null);
              }
              setTurns([]);
              setFile(null);
              input.current?.focus({ preventScroll: true });
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="thread" aria-live="polite" ref={box}>
        {turns.length === 0 && (
          <div className="reply">
            <Mark width={26} className="reply-mark" />
            <div className="bubble from-mirror">
              <p className="reply-lead">
                What would you like to know about {about ?? months.now.title}?
              </p>
            </div>
            <Next questions={starters} onAsk={ask} />
          </div>
        )}
        {thread.map((t, i) => (
          <fieldset key={t.id} className="turn" role="presentation" disabled={reading !== null}>
            <p className="bubble from-you">
              <span className="visually-hidden">You: </span>
              {t.question}
            </p>
            <Reply
              given={t.a}
              suggestion={t.suggestion}
              latest={i === thread.length - 1}
              taken={t.taken}
              go={t.help?.go ?? []}
              offer={t.offer ?? null}
              onAsk={(q) => {
                if (t.asked) return choose(t.asked.choices.find((c) => c.text === q) ?? null);
                if (!t.offerHelp) return ask(q);
                const help = t.offerHelp.find((h) => h.ask === q);
                return help ? helped(help) : choose(null);
              }}
              onShow={onShow}
              onChange={(operation) =>
                setTurns((all) =>
                  all.map((o) =>
                    o.id === t.id
                      ? { ...o, operation, changed: o.changed ?? { first: o.operation } }
                      : o,
                  ),
                )
              }
              onTalk={onTalk}
              onOffer={(say) => onOffer(t, say)}
            />
          </fieldset>
        ))}
        {reading !== null && (
          <div className="turn-waiting" aria-hidden="true">
            <p className="bubble from-you">{reading}</p>
            {slow && <p className="reading">Reading your question…</p>}
          </div>
        )}
      </div>
      <p className="visually-hidden" role="status">
        {slow && 'Reading your question…'}
      </p>
      {fits.length > 0 && (
        <div id="ask-ideas" className="ask-ideas" role="listbox" aria-label="Questions like that">
          {fits.map((idea, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the box answers to the keys.
            <div
              key={idea.text}
              id={`ask-idea-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === at}
              className={i === at ? 'on' : undefined}
              // The box keeps the focus.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(idea)}
            >
              {idea.text}
            </div>
          ))}
        </div>
      )}
      <form
        className="ask-form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          const idea = fits[at];
          if (idea) pick(idea);
          else ask(text, true);
        }}
      >
        <input
          ref={input}
          aria-label="Your question"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={fits.length > 0}
          aria-controls="ask-ideas"
          aria-activedescendant={at >= 0 && fits[at] ? `ask-idea-${at}` : undefined}
          autoComplete="off"
          placeholder={
            turns.length
              ? 'Ask something else'
              : about
                ? `About ${about}, or anything else here`
                : 'Ask about these figures, or how Mirror works'
          }
          maxLength={300}
          value={text}
          onFocus={() => {
            weights();
            openReader();
          }}
          onBlur={() => setClosed(true)}
          onKeyDown={onKey}
          onChange={(e) => {
            setText(e.target.value);
            setClosed(false);
            setAt(-1);
          }}
        />
        <button type="submit" className="button" disabled={!text.trim() || reading !== null}>
          Ask
        </button>
      </form>
      {turns.some((t) => t.typed) && (
        <div className="ask-file">
          {file === null ? (
            <button
              type="button"
              className="link"
              onClick={async () => {
                const held = await everyName(await db());
                setFile(questionFile(asksOf(), months.now, [...held, ...named.current]));
              }}
            >
              Help Mirror learn from these questions
            </button>
          ) : (
            <>
              <p>
                These are your questions and how Mirror read them, with none of the answers. Names
                and amounts it knows are taken out: check for any others, and change what you like.
                Nothing goes until you send it from your own email. We use what you send only to
                teach Mirror to read questions better.{' '}
                {letter
                  ? `If no email opens, save the file and send it to ${LINKS.email}.`
                  : `This is too long to put in an email for you, so save the file and send it to ${LINKS.email}.`}
              </p>
              <textarea
                aria-label="Your questions"
                rows={Math.min(12, file.split('\n').length + 1)}
                value={file}
                onChange={(e) => setFile(e.target.value)}
              />
              <div className="reply-go">
                {letter && (
                  <a className="small-button dark" href={letter}>
                    Write the email
                  </a>
                )}
                <button
                  type="button"
                  className={letter ? 'small-button' : 'small-button dark'}
                  onClick={() => download('mirror-questions.txt', file, 'text/plain;charset=utf-8')}
                >
                  Save the file
                </button>
                <button type="button" className="small-button" onClick={() => setFile(null)}>
                  Close
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** What a typed question was taken to mean, with the way back once that has been changed. */
function takenAs(t: Turn, before: Context, months: Months): Understood | null {
  const taken = understood(t.question, t.operation, before, months);
  const first = t.changed?.first;
  if (!taken || !first || first === t.operation) return taken;
  const back = { text: 'As it was read at first', operation: first };
  return { ...taken, changes: [back, ...taken.changes].slice(0, 3) };
}

/** After a fee was tried, setting it for real is one of the things to do next. */
function withStep(o: Operation, a: Answer, months: Months): Answer {
  if (o.op !== 'fee-change' || o.where.client === undefined || a.kind !== 'answer') return a;
  const fee = /That is a fee of (£[\d,.]+) in place of/.exec(a.support[0] ?? '')?.[1];
  if (!fee) return a;
  return {
    ...a,
    next: [`Set ${clientText(months.now, o.where.client)}’s fee to ${fee}`, ...a.next],
  };
}
