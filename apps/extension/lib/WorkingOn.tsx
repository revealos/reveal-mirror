import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { ADD_CLIENT, type ClientChoice } from './choices.ts';
import { minutes, TASK_CHOICES, type TodaySummary } from './summary.ts';

/** What the person says they are working on, on the page they are on. */
export interface WorkingSaid {
  provider: string;
  /** The client the page showed when they said it, by its number. */
  page: number | null;
  /** The client's number, or null when they do not say, or the page does. */
  client: number | null;
  /** A client they add by name instead. */
  name?: string;
  task: string;
  /** Give the time just before, which has no client, to the same one. */
  before: boolean;
}

/** Keeps what the person said. False if it was not kept. */
export type SayWorking = (said: WorkingSaid) => Promise<boolean>;

/** Where the keyboard goes once a change is drawn. Only a press moves it, never a refresh. */
type FocusNext = 'form' | 'change' | null;

/** Shorter than this, the time before goes with the rest without a question. */
const ASK_BEFORE_MS = 60_000;

/**
 * Who the work is for and what it is, said while doing it. Many applications never show Mirror the
 * client, and give all their pages one task. It is open while there is no client, and a press away
 * otherwise.
 */
export function WorkingOn(props: {
  current: NonNullable<TodaySummary['current']>;
  clients: ClientChoice[];
  onWorking: SayWorking;
}) {
  const { provider, clientRef } = props.current;
  const focusNext = useRef<FocusNext>(null);
  // Another client or application is another question, so what was chosen is dropped.
  return <Question key={`${provider}|${clientRef}`} {...props} focusNext={focusNext} />;
}

function Question({
  current,
  clients,
  focusNext,
  onWorking,
}: Parameters<typeof WorkingOn>[0] & { focusNext: RefObject<FocusNext> }) {
  const [opened, setOpened] = useState(false);
  // Null until the person chooses, so that what is suggested can still change.
  const [client, setClient] = useState<string | null>(null);
  const [task, setTask] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [before, setBefore] = useState(true);
  const [state, setState] = useState<'saving' | 'failed' | null>(null);
  const unplaced = current.clientRef === null;
  const form = useRef<HTMLFormElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const to =
      focusNext.current === 'form'
        ? form.current?.querySelector('select')
        : focusNext.current === 'change'
          ? change.current
          : null;
    if (!to) return;
    to.focus();
    focusNext.current = null;
  });

  if (!unplaced && !opened)
    return (
      <button
        type="button"
        ref={change}
        className="mark change"
        onClick={() => {
          focusNext.current = 'form';
          setOpened(true);
        }}
      >
        {current.shown ? 'Change task' : 'Change'}
      </button>
    );

  const taskNow = task ?? (unplaced ? (current.usualTask ?? current.workflow) : current.workflow);
  const chosen = client ?? String(current.suggested ?? '');
  // Never one that cannot be seen in the list.
  const clientNow =
    chosen === ADD_CLIENT || clients.some((c) => String(c.client) === chosen) ? chosen : '';
  const adding = clientNow === ADD_CLIENT || (clients.length === 0 && !current.shown);
  const said = adding ? name.trim() !== '' : clientNow !== '';
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (state === 'saving') return;
    setState('saving');
    // Once it is kept, the form gives way to the client and the button to change it.
    if (said || current.shown) focusNext.current = 'change';
    const kept = await onWorking({
      provider: current.provider,
      page: current.shown ? current.clientRef : null,
      client: current.shown || adding || !said ? null : Number(clientNow),
      ...(adding && said ? { name: name.trim() } : {}),
      task: taskNow,
      before: said && before,
    }).catch(() => false);
    setState(kept ? null : 'failed');
    if (!kept) focusNext.current = null;
    if (!kept) return;
    setOpened(false);
    setClient(null);
    setTask(null);
    setName('');
  };

  return (
    <form ref={form} className="working" onSubmit={save}>
      {!current.shown && !(adding && clients.length === 0) && (
        <select
          aria-label="Client you are working on"
          value={clientNow}
          onChange={(e) => setClient(e.target.value)}
        >
          <option value="">{unplaced ? 'Choose a client' : 'No client yet'}</option>
          {clients.map((c) => (
            <option key={c.client} value={c.client}>
              {c.name}
            </option>
          ))}
          <option value={ADD_CLIENT}>Add a client…</option>
        </select>
      )}
      {adding && (
        <input
          className="new-client"
          aria-label="Name of the client to add"
          placeholder="Client name"
          autoComplete="off"
          spellCheck={false}
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <select
        aria-label="What you are doing"
        value={taskNow}
        onChange={(e) => setTask(e.target.value)}
      >
        {TASK_CHOICES.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      {unplaced && current.beforeMs >= ASK_BEFORE_MS && (
        <label className="before">
          <input type="checkbox" checked={before} onChange={(e) => setBefore(e.target.checked)} />
          Include the {minutes(current.beforeMs)} before this
        </label>
      )}
      <div className="working-actions">
        <button
          type="submit"
          className="say"
          disabled={state === 'saving' || (unplaced && !said && taskNow === current.workflow)}
        >
          Save
        </button>
        {!unplaced && (
          <button
            type="button"
            className="mark"
            onClick={() => {
              focusNext.current = 'change';
              setOpened(false);
            }}
          >
            Cancel
          </button>
        )}
      </div>
      {state === 'failed' && (
        <p className="not-saved" role="alert">
          Not saved. The page may have changed. Try again.
        </p>
      )}
    </form>
  );
}
