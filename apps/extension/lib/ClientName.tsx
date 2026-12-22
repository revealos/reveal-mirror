import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { clientRef } from './db.ts';
import type { TodaySummary } from './summary.ts';

/** Keeps a name for the client with this number. False if it was not kept. */
export type NameClient = (client: number, name: string) => Promise<boolean>;

/**
 * The client being measured. Its number opens a box to name it. The box belongs to the client it
 * was opened for: it stays while the page is between clients, and is put away while another one is
 * shown, so a name is never given to the wrong client. It comes back with its text.
 */
export function ClientName({
  current,
  onName,
}: {
  current: TodaySummary['current'];
  onName: NameClient;
}) {
  const [box, setBox] = useState<{ client: number; name: string; shared: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const number = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  /** Where the keyboard goes once the change is drawn. Only a press moves it, never a refresh. */
  const focusNext = useRef<'box' | 'number' | null>(null);
  /** Which opening of the box this is, so a slow save acts only on the one it was made in. */
  const opened = useRef(0);
  const shown = current?.clientRef ?? null;

  useEffect(() => {
    if (focusNext.current === 'box') input.current?.focus();
    if (focusNext.current === 'number') number.current?.focus();
    focusNext.current = null;
  });

  const open = (client: number, name: string, shared: boolean) => {
    focusNext.current = 'box';
    opened.current++;
    setFailed(false);
    setBox({ client, name, shared });
  };
  const close = () => {
    focusNext.current = 'number';
    opened.current++;
    setBox(null);
  };

  if (box && (shown === null || shown === box.client)) {
    const save = async (event: FormEvent) => {
      event.preventDefault();
      setFailed(false);
      const mine = opened.current;
      const kept = await onName(box.client, box.name).catch(() => false);
      if (mine !== opened.current) return;
      if (kept) close();
      else setFailed(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      // While an input method is composing a word, Escape belongs to it.
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
      // Closes the box only, not the popup around it.
      event.preventDefault();
      close();
    };
    return (
      <form className="now-client name-box" onSubmit={save} onKeyDown={onKeyDown}>
        <input
          ref={input}
          aria-label={`Name for ${clientRef(box.client)}${box.shared ? ', shared with your practice' : ''}`}
          placeholder="Client name"
          // Kept from the browser's saved form entries and online spelling check.
          autoComplete="off"
          spellCheck={false}
          value={box.name}
          onChange={(event) => setBox({ ...box, name: event.target.value })}
        />
        <button type="submit" className="mark save">
          Save
        </button>
        <button type="button" className="mark" onClick={close}>
          Cancel
        </button>
        {box.shared && !failed && <p className="name-shared">Shared with your practice</p>}
        {failed && (
          <p className="not-saved" role="alert">
            Not saved. Reload the page and try again.
          </p>
        )}
      </form>
    );
  }

  return (
    <div className="now-client">
      {!current ? (
        <span className="client idle">—</span>
      ) : current.clientName && current.clientRef !== null ? (
        <>
          <button
            type="button"
            ref={number}
            className="client client-number"
            title="Name this client"
            onClick={() =>
              open(current.clientRef as number, current.ownLabel ?? '', current.nameShared)
            }
          >
            {current.clientName}
          </button>
          {current.clientLabel && <span className="client-label">{current.clientLabel}</span>}
        </>
      ) : (
        <span className="client unplaced">Not placed · to check</span>
      )}
    </div>
  );
}
