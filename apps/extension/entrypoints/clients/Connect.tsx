import { useEffect, useRef, useState } from 'react';
import { NEW_HERE, SODIUM } from '../../lib/clients/connectors.ts';
import type { Found, ImportSource } from '../../lib/clients/found.ts';
import { forgetEverywhere, forgetStored, keepKey, keptKey } from '../../lib/clients/key.ts';
import type { Progress, SodiumPractice } from '../../lib/clients/sodium.ts';
import { count, LIVE_FAULTS } from '../../lib/clients/words.ts';
import type { MirrorDB } from '../../lib/db.ts';
import { addToLog } from '../../lib/net/requests.ts';
import { SodiumError } from '../../lib/net/sodium.ts';
import { Logos } from './Logos.tsx';

export interface Connected {
  found: Found;
  key: string;
  keep: boolean;
}

type Stage =
  | { at: 'key' }
  | { at: 'reading'; progress: Progress | null }
  | { at: 'practice'; practices: SodiumPractice[]; key: string };

/** Asks for the owner's own key, then reads. Nothing is stored until they confirm what was read. */
export function Connect({
  db,
  again,
  onBack,
  onRead,
}: {
  db: () => Promise<MirrorDB>;
  again: ImportSource | null;
  onBack: () => void;
  /** False when there was nothing to show, and why has been said. */
  onRead: (c: Connected) => Promise<boolean>;
}) {
  const [stage, setStage] = useState<Stage>({ at: 'key' });
  const [key, setKey] = useState('');
  const [kept, setKept] = useState(false);
  const [keep, setKeep] = useState(false);
  const [companies, setCompanies] = useState(true);
  const [error, setError] = useState('');
  const stop = useRef<AbortController | null>(null);

  useEffect(() => {
    let shown = true;
    (async () => {
      const saved = again && (await keptKey(await db(), again.id));
      if (!saved || !shown) return;
      setKey(saved.key);
      setKept(true);
      setKeep(saved.onThisComputer);
    })();
    return () => {
      shown = false;
      stop.current?.abort();
    };
  }, [db, again]);

  const read = async (secret: string, chosen: SodiumPractice | null) => {
    setError('');
    setStage({ at: 'reading', progress: null });
    const control = new AbortController();
    stop.current = control;
    const reader = SODIUM.open(secret, control.signal);
    let result: 'Read' | 'Not read' = 'Not read';
    // Listed from the start, so that it is there even if this page is closed part way.
    const log = { at: Date.now(), host: 'api.sodiumhq.com' };
    await addToLog(await db(), { ...log, what: 'Your client list', result: 'Started' });
    try {
      let practice = chosen;
      if (!practice) {
        const practices = await reader.practices();
        // Reading one again, another is never taken for it.
        practice = again?.practice
          ? (practices.find((p) => p.id === again.practice?.id) ?? null)
          : practices.length === 1
            ? (practices[0] as SodiumPractice)
            : null;
        if (!practice) {
          result = 'Read';
          if (practices.length === 0) throw new SodiumError('permission');
          setStage({ at: 'practice', practices, key: secret });
          return;
        }
      }
      const found = await reader.read(practice, {
        companies,
        onProgress: (progress) => setStage({ at: 'reading', progress }),
      });
      result = 'Read';
      if (!control.signal.aborted && !(await onRead({ found, key: secret, keep })))
        setStage({ at: 'key' });
    } catch (e) {
      const fault = e instanceof SodiumError ? e.fault : 'changed';
      if (!(e instanceof SodiumError)) console.error('Mirror:', e);
      // Another key that was refused says nothing about the one Mirror has.
      if (fault === 'key' && again && kept) {
        await forgetEverywhere(await db(), again.id);
        setKept(false);
        setKey('');
      }
      setError(LIVE_FAULTS[fault]);
      setStage({ at: 'key' });
    } finally {
      // Whatever ended it, nothing still waiting its turn is sent.
      control.abort();
      await addToLog(await db(), {
        ...log,
        what: `Your client list, with ${count(reader.requests(), 'request')}`,
        result,
      });
    }
  };

  const connect = async () => {
    const secret = key.trim();
    // A header can only hold plain characters, and a key has no others.
    if (!/^[\x21-\x7e]{8,500}$/.test(secret)) {
      setError('That does not look like a key. Copy all of it from Sodium.');
      return;
    }
    // Asked first, straight from the press: the browser shows its question only then.
    if (!(await browser.permissions.request({ origins: [SODIUM.origin] }))) {
      setError('Mirror can read your clients only if you allow api.sodiumhq.com.');
      return;
    }
    await read(secret, null);
  };

  /** Shows the field again. The key Mirror has is kept until another is used. */
  const another = () => {
    setKept(false);
    setKey('');
    setStage({ at: 'key' });
  };

  if (stage.at === 'reading') {
    const p = stage.progress;
    return (
      <>
        <h1 className="page-title">Reading from Sodium</h1>
        <section className="card setting">
          <span role="status">
            {p ? `${p.done} of ${count(p.of, 'client')}` : 'Finding your clients'}
          </span>
          <div className="track" aria-hidden="true">
            <div style={{ width: `${p?.of ? (100 * p.done) / p.of : 0}%` }} />
          </div>
          <span className="hint">
            Keep this page open. Sodium limits how fast it can be read, so {companies ? 75 : 150}{' '}
            clients or so take a minute.
          </span>
          <button
            type="button"
            className="small-button start"
            onClick={() => stop.current?.abort()}
          >
            Stop
          </button>
        </section>
      </>
    );
  }

  if (stage.at === 'practice') {
    const missing = stage.practices.some((p) => p.id === again?.practice?.id)
      ? null
      : again?.practice?.name;
    return (
      <>
        <h1 className="page-title">Which practice?</h1>
        <section className="card setting">
          <span className="hint">
            {missing
              ? `This key cannot read ${missing}. Go back to use another key, or bring in what it can read.`
              : 'This key can read more than one. Bring in one at a time.'}
          </span>
          {stage.practices.map((p) => (
            <button
              key={p.id}
              type="button"
              className="button quiet-button start"
              onClick={() => read(stage.key, p)}
            >
              {p.name}
            </button>
          ))}
        </section>
        <div className="next">
          <button
            type="button"
            className="button quiet-button"
            onClick={missing ? another : onBack}
          >
            Back
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="with-logo">
        <Logos files={SODIUM.logos} />
        <h1 className="page-title">Connect Sodium</h1>
      </div>
      <form
        className="card setting"
        onSubmit={(e) => {
          e.preventDefault();
          connect();
        }}
      >
        {kept ? (
          <div className="setting-row">
            <span>Mirror still has the key you gave it.</span>
            <button type="button" className="link" onClick={another}>
              Use another key
            </button>
          </div>
        ) : (
          <ol className="steps">
            <li>In Sodium, open your profile, then API Keys, and add a key.</li>
            <li>Choose this practice and the Viewer role, and switch on Block send.</li>
            <li>Copy the key, which Sodium shows once, and paste it here.</li>
          </ol>
        )}
        {!kept && (
          <div className="field">
            <label htmlFor="key">Sodium API key</label>
            <input
              id="key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'key-error' : undefined}
              onChange={(e) => setKey(e.target.value)}
            />
          </div>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={companies}
            onChange={(e) => setCompanies(e.target.checked)}
          />
          Read company numbers too. Matching is surer, and reading takes twice as long.
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={keep}
            onChange={async (e) => {
              setKeep(e.target.checked);
              // Taken at its word at once, whether or not anything is read after it.
              if (!again || !kept) return;
              if (e.target.checked) await keepKey(await db(), again.id, key, true);
              else await forgetStored(await db(), again.id);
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
        <span className="hint">
          Mirror asks Sodium for active clients, their services and prices. It never asks to change
          anything, and the key goes only to api.sodiumhq.com.
        </span>
        <div className="next">
          <button type="button" className="button quiet-button" onClick={onBack}>
            Back
          </button>
          <button type="submit" className="button" disabled={!key.trim()}>
            Read my clients
          </button>
        </div>
      </form>
    </>
  );
}
