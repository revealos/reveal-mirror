import { useState } from 'react';
import { FILES, type FileConnector, GUIDES, SENTA, SODIUM } from '../../lib/clients/connectors.ts';
import { type ImportSource, isLive } from '../../lib/clients/found.ts';
import { count } from '../../lib/clients/words.ts';
import { Logos, markOf } from './Logos.tsx';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export const sourceName = (s: ImportSource): string => {
  if (s.source === 'sodium') return s.practice ? `Sodium, ${s.practice.name}` : 'Sodium';
  if (s.source === 'senta') return s.practice ? `Senta, ${s.practice.name}` : 'Senta';
  const software =
    GUIDES.find((g) => g.id === s.software)?.name ?? FILES.find((f) => f.id === s.source)?.name;
  return s.practice ? `${software}, ${s.practice.name}` : (software ?? 'A spreadsheet');
};
const markFor = (s: ImportSource) => {
  if (s.source === 'sodium') return markOf(SODIUM);
  if (s.source === 'senta') return markOf(SENTA);
  const from = GUIDES.find((g) => g.id === s.software) ?? FILES.find((f) => f.id === s.source);
  return from ? markOf(from) : { files: [] };
};

function Source({
  source,
  connected,
  onAgain,
  onDisconnect,
  onRemove,
}: {
  source: ImportSource;
  connected: boolean;
  /** Left out for someone who may only take away what is there. */
  onAgain?: () => void;
  onDisconnect: () => void;
  onRemove: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const live = isLive(source);
  return (
    <div className="source">
      <Logos {...markFor(source)} />
      <div className="source-text">
        <strong>{sourceName(source)}</strong>
        <span className="hint">
          {count(source.clients, 'client')}, {live ? 'read' : 'from a file read'} on{' '}
          {DAY.format(source.last)}.{' '}
          {live
            ? `Mirror asks ${source.source === 'senta' ? 'Senta' : 'Sodium'} again only when you press Read again.`
            : 'Export it again to bring it up to date.'}
        </span>
        {asking && (
          <span className="confirm" role="alert">
            <span>
              Remove the clients, names and fees this brought in? Time measured, and anything you
              typed or changed, stays.
            </span>
            <button type="button" className="small-button" onClick={() => setAsking(false)}>
              Keep them
            </button>
            <button type="button" className="small-button dark" onClick={onRemove}>
              Remove them
            </button>
          </span>
        )}
      </div>
      {!asking && (
        <div className="source-actions">
          {onAgain && (
            <button type="button" className="small-button" onClick={onAgain}>
              {live ? 'Read again' : 'Use a newer file'}
            </button>
          )}
          {connected && (
            <button type="button" className="link" onClick={onDisconnect}>
              Disconnect
            </button>
          )}
          <button type="button" className="link danger" onClick={() => setAsking(true)}>
            Remove
          </button>
        </div>
      )}
    </div>
  );
}

export function Sources({
  sources,
  connected,
  onAgain,
  onDisconnect,
  onRemove,
}: {
  sources: ImportSource[];
  /** Those Mirror still has a key or the browser's permission for. */
  connected: ReadonlySet<string>;
  onAgain?: (s: ImportSource) => void;
  onDisconnect: (s: ImportSource) => void;
  onRemove: (s: ImportSource) => Promise<void>;
}) {
  if (sources.length === 0) return null;
  return (
    <section className="card setting" aria-labelledby="sources">
      <h2 id="sources">Where your clients came from</h2>
      {sources.map((s) => (
        <Source
          key={s.id}
          source={s}
          connected={connected.has(s.id)}
          onAgain={onAgain && (() => onAgain(s))}
          onDisconnect={() => onDisconnect(s)}
          onRemove={() => onRemove(s)}
        />
      ))}
    </section>
  );
}

export function Start({
  sources,
  connected,
  inPractice,
  onSodium,
  onSenta,
  onFile,
  onTemplate,
  onDisconnect,
  onRemove,
}: {
  sources: ImportSource[];
  connected: ReadonlySet<string>;
  inPractice: boolean;
  onSodium: (again: ImportSource | null) => void;
  onSenta: (again: ImportSource | null) => void;
  onFile: (from: FileConnector, software: string | null, again: ImportSource | null) => void;
  onTemplate: (which: 'clients' | 'services') => void;
  onDisconnect: (s: ImportSource) => void;
  onRemove: (s: ImportSource) => Promise<void>;
}) {
  const [guide, setGuide] = useState<string | null>(null);
  const file = FILES.find((f) => f.id === 'file') as FileConnector;
  return (
    <>
      <div className="intro">
        <h1 className="page-title">Bring in your clients</h1>
        <p>
          Give Mirror your clients and what each has agreed to pay, and it can set their fees
          against the time spent on them. You check everything before it is used.
        </p>
      </div>

      <Sources
        sources={sources}
        connected={connected}
        onAgain={(s) =>
          s.source === 'sodium'
            ? onSodium(s)
            : s.source === 'senta'
              ? onSenta(s)
              : onFile(FILES.find((f) => f.id === s.source) ?? file, s.software, s)
        }
        onDisconnect={onDisconnect}
        onRemove={onRemove}
      />

      <section aria-label="Your practice software" className="choices">
        <button type="button" className="card choice" onClick={() => onSodium(null)}>
          <Logos files={SODIUM.logos} />
          <strong>Sodium</strong>
          <span>Connect with a key you make in Sodium. Mirror can only read.</span>
        </button>
        <button type="button" className="card choice" onClick={() => onSenta(null)}>
          <Logos files={SENTA.logos} />
          <strong>Senta</strong>
          <span>Connect one of your client lists with a key you make in Senta.</span>
        </button>
        {FILES.map((f) => (
          <button
            key={f.id}
            type="button"
            className="card choice"
            onClick={() => onFile(f, null, null)}
          >
            <Logos {...markOf(f)} />
            <strong>{f.name}</strong>
            <span>From a CSV or Excel file you choose.</span>
          </button>
        ))}
      </section>

      <section className="card setting" aria-labelledby="others">
        <h2 id="others">Other software</h2>
        <span className="hint">
          Mirror does not connect to these. Export your clients from one and choose the file.
        </span>
        <ul className="guides">
          {GUIDES.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                className="guide"
                aria-expanded={guide === g.id}
                onClick={() => setGuide(guide === g.id ? null : g.id)}
              >
                <Logos {...markOf(g)} />
                {g.name}
              </button>
              {guide === g.id && (
                <div className="guide-text">
                  <span>{g.steps}</span>
                  <span>{g.fees}</span>
                  <button
                    type="button"
                    className="small-button start"
                    onClick={() => onFile(file, g.id, null)}
                  >
                    Choose the file
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card setting" aria-labelledby="templates">
        <h2 id="templates">Start from a template</h2>
        <span className="hint">
          The first has a line for every client Mirror has seen, with the fees you have given. Fill
          in what is missing and choose it under Another spreadsheet. In the second, leave Fee basis
          and Quantity empty unless a fee is for each hour, day or item.
        </span>
        <div className="actions">
          <button type="button" className="small-button" onClick={() => onTemplate('clients')}>
            Client and fee template
          </button>
          <button type="button" className="small-button" onClick={() => onTemplate('services')}>
            Service template
          </button>
        </div>
      </section>

      <p className="quiet-line">
        Client lists and fees stay on this computer and are never sent to Reveal.
        {inPractice &&
          ' In a practice, the names you confirm for clients it shares are shown to the others in it, as names you type are.'}{' '}
        Company names and logos belong to their owners, who have not endorsed Mirror.
      </p>
    </>
  );
}
