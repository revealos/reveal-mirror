import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { clientRef, NAME_LENGTH } from './db.ts';
import type { TodaySummary } from './summary.ts';

/** Keeps a name for the client with this number. False if it was not kept. */
export type NameClient = (client: number, name: string) => Promise<boolean>;

/**
 * The client being measured. Its number opens a box to name it. The box belongs to the client it
 * was opened for: it stays while the page is between clients, and closes if another one is shown,
 * so a name is never given to the wrong client.
 */
export function ClientName({
  current,
  onName,
}: {
  current: TodaySummary['current'];
  onName: NameClient;
}) {
  const [box, setBox] = useState<{ client: number; name: string } | null>(null);
  const number = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  const shown = current?.clientRef ?? null;

  useEffect(() => {
    if (box && shown !== null && shown !== box.client) setBox(null);
    // Back to where the person was, once the box has gone.
    if (!box && back.current) {
      back.current = false;
      number.current?.focus();
    }
  }, [box, shown]);

  const close = () => {
    back.current = true;
    setBox(null);
  };

  if (box && (shown === null || shown === box.client)) {
    const save = async (event: FormEvent) => {
      event.preventDefault();
      if (await onName(box.client, box.name)) close();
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
          // biome-ignore lint/a11y/noAutofocus: opened by the person's own click
          autoFocus
          aria-label={`Name for ${clientRef(box.client)}`}
          placeholder="Client name"
          maxLength={NAME_LENGTH}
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
              setBox({ client: current.clientRef as number, name: current.ownLabel ?? '' })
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
