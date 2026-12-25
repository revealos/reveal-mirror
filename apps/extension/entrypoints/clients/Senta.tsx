import { useEffect, useRef, useState } from 'react';
import { withSentaAccess } from '../../lib/apps.ts';
import { NEW_HERE, SENTA } from '../../lib/clients/connectors.ts';
import type { ImportSource } from '../../lib/clients/found.ts';
import { forgetStored, keepKey, keptKey } from '../../lib/clients/key.ts';
import { sentaAddress, sentaListOf, sentaSheet, sentaSource } from '../../lib/clients/senta.ts';
import type { Sheet } from '../../lib/clients/sheet.ts';
import { SENTA_FAULTS, SENTA_REFUSED_AGAIN } from '../../lib/clients/words.ts';
import type { MirrorDB } from '../../lib/db.ts';
import { addToLog } from '../../lib/net/requests.ts';
import { readSentaList, SentaError, type SentaList, sentaList } from '../../lib/net/senta.ts';
import { Logos } from './Logos.tsx';

/** A list as it was read, with what it takes to read it again. */
export interface SentaRead {
  list: SentaList;
  sheet: Sheet;
  key: string;
  keep: boolean;
}

/** Asks for the owner's own list and key, then reads it once. Nothing is stored by it. */
export function Senta({
  db,
  again,
  start,
  sources,
  onBack,
  onRead,
}: {
  db: () => Promise<MirrorDB>;
  again: ImportSource | null;
  /** What was given before, when coming back to change it. */
  start: SentaRead | undefined;
  sources: readonly ImportSource[];
  onBack: () => void;
  /** `known` is the import this list was brought in by before, if it was. */
  onRead: (read: SentaRead, known: ImportSource | null) => void;
}) {
  const before = sentaListOf(again);
  const first = start?.list ?? before;
  const [address, setAddress] = useState(first ? sentaAddress(first) : '');
  /** `kept`: it is the one Mirror has for this list, and not one just typed. */
  const [{ key, kept }, setSecret] = useState({ key: start?.key ?? '', kept: false });
  // What the box says until the person says otherwise is whether the key is kept now.
  const [stays, setStays] = useState(false);
  const [said, setSaid] = useState<boolean | null>(start?.keep ?? null);
  const keep = said ?? stays;
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  /** The address is what the error is about, rather than the key or the reading. */
  const [badList, setBadList] = useState(false);
  const stop = useRef<AbortController | null>(null);

  // The address of a list brought in before is that list, whichever way this was opened.
  const known = again ?? sentaSource(sources, sentaList(address));
  const knownId = known?.id;
  useEffect(() => {
    if (!knownId) return;
    let shown = true;
    (async () => {
      const saved = await keptKey(await db(), knownId);
      if (!saved || !shown) return;
      setSecret((s) => (s.key && s.key !== saved.key ? s : { key: saved.key, kept: true }));
      setStays(saved.onThisComputer);
    })();
    return () => {
      shown = false;
      // The key of one list is never sent to another address.
      setSecret((s) => (s.kept ? { key: '', kept: false } : s));
      setStays(false);
    };
  }, [db, knownId]);
  useEffect(() => () => stop.current?.abort(), []);

  const read = async (list: SentaList, secret: string, control: AbortController) => {
    if (control.signal.aborted) {
      setError(SENTA_FAULTS.stopped);
      return;
    }
    const log = { at: Date.now(), host: `${list.practice}.senta.co` };
    let result: 'Read' | 'Not read' = 'Not read';
    await addToLog(await db(), { ...log, what: 'Your client list', result: 'Started' });
    try {
      const sheet = sentaSheet(await readSentaList(list, secret, control.signal), list);
      result = 'Read';
      if (control.signal.aborted) return;
      if (sheet.rows.length === 0) setError('Senta says there are no clients in this list.');
      else onRead({ list, sheet, key: secret, keep }, known);
    } catch (e) {
      const fault = e instanceof SentaError ? e.fault : 'changed';
      if (!(e instanceof SentaError)) console.error('Mirror:', e);
      // A key Mirror has is not forgotten: Senta refuses a good one too, at an address it no
      // longer knows.
      setError(fault === 'key' && again ? SENTA_REFUSED_AGAIN : SENTA_FAULTS[fault]);
    } finally {
      await addToLog(await db(), { ...log, what: 'Your client list, with 1 request', result });
    }
  };

  const connect = async () => {
    setError('');
    const list = sentaList(address);
    setBadList(list === null);
    if (!list) {
      setError(
        'That is not the address of a Senta client list. Open the list in Senta and copy the whole address, which has /c/l/ in it.',
      );
      return;
    }
    const secret = key.trim();
    if (!/^[\x21-\x7e]{8,500}$/.test(secret)) {
      setError('That does not look like a key. Copy all of it from Senta.');
      return;
    }
    const control = new AbortController();
    stop.current = control;
    setReading(true);
    try {
      if (!(await withSentaAccess(list.practice, () => read(list, secret, control))))
        setError(`Mirror can read your clients only if you allow ${list.practice}.senta.co.`);
    } finally {
      setReading(false);
    }
  };

  return (
    <>
      <div className="with-logo">
        <Logos files={SENTA.logos} />
        <h1 className="page-title">Connect Senta</h1>
      </div>
      <form
        className="card setting"
        onSubmit={(e) => {
          e.preventDefault();
          connect();
        }}
      >
        <ol className="steps">
          {SENTA.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <div className="field">
          <label htmlFor="list">Address of the client list</label>
          <input
            id="list"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://yourpractice.senta.co/c/l/v…"
            // Another list would be another import. This one is being read again.
            // Nothing changes while one is read, so that what is shown is what was asked for.
            readOnly={before !== null || reading}
            value={address}
            aria-invalid={badList && error ? true : undefined}
            aria-describedby={badList && error ? 'key-error' : undefined}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>
        {kept ? (
          <div className="setting-row">
            <span>Mirror still has the key you gave it.</span>
            <button
              type="button"
              className="link"
              disabled={reading}
              onClick={() => setSecret({ key: '', kept: false })}
            >
              Use another key
            </button>
          </div>
        ) : (
          <div className="field">
            <label htmlFor="key">Senta API key</label>
            <input
              id="key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              readOnly={reading}
              value={key}
              aria-invalid={error && !badList ? true : undefined}
              aria-describedby={error && !badList ? 'key-error' : undefined}
              onChange={(e) => setSecret({ key: e.target.value, kept: false })}
            />
          </div>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={keep}
            disabled={reading}
            onChange={async (e) => {
              setSaid(e.target.checked);
              // Taken at its word at once, whether or not anything is read after it.
              if (!known) return;
              if (!e.target.checked) await forgetStored(await db(), known.id);
              else if (kept) await keepKey(await db(), known.id, key, true);
            }}
          />
          Keep the key on this computer, so I can read again without it. Otherwise Mirror forgets it
          when the browser closes.
        </label>
        {error && (
          <span id="key-error" className="error" role="alert">
            {error}
          </span>
        )}
        <span className="hint">{NEW_HERE}</span>
        <span className="hint">{SENTA.note}</span>
        <div className="next">
          <button
            type="button"
            className="button quiet-button"
            onClick={reading ? () => stop.current?.abort() : onBack}
          >
            {reading ? 'Stop' : 'Back'}
          </button>
          <button
            type="submit"
            className="button"
            disabled={reading || !key.trim() || !address.trim()}
          >
            {reading ? 'Reading' : 'Read my clients'}
          </button>
        </div>
      </form>
    </>
  );
}
