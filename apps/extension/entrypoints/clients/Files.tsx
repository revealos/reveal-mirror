import { useRef, useState } from 'react';
import { type FileConnector, GUIDES } from '../../lib/clients/connectors.ts';
import type { ImportSource } from '../../lib/clients/found.ts';
import { readSheets, type Sheet, SheetError } from '../../lib/clients/sheet.ts';
import { SHEET_FAULTS } from '../../lib/clients/words.ts';
import { Logos, markOf } from './Logos.tsx';
import { sourceName } from './Start.tsx';

const MAX_FILE = 25_000_000;

/** What the person exported, and how. Files are read here and nowhere else. */
export function Files({
  from,
  software,
  earlier,
  again,
  onBack,
  onSheets,
}: {
  from: FileConnector;
  software: string | null;
  /** Lists already brought in from the same software. */
  earlier: ImportSource[];
  again: ImportSource | null;
  onBack: () => void;
  onSheets: (sheets: Sheet[], list: ImportSource | 'new') => void;
}) {
  const guide = GUIDES.find((g) => g.id === software);
  const input = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<string | null>(
    again?.id ?? (earlier.length === 0 ? 'new' : null),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const take = async (files: File[]) => {
    if (files.length === 0) return;
    setError('');
    setBusy(true);
    const sheets: Sheet[] = [];
    try {
      for (const f of files) {
        try {
          if (f.size > MAX_FILE) throw new SheetError('too-large');
          sheets.push(...(await readSheets(f.name, new Uint8Array(await f.arrayBuffer()))));
        } catch (e) {
          const fault = e instanceof SheetError ? e.fault : 'not-a-sheet';
          setError(`${f.name}: ${SHEET_FAULTS[fault]}`);
          return;
        }
      }
    } finally {
      setBusy(false);
    }
    onSheets(sheets, earlier.find((s) => s.id === list) ?? 'new');
  };

  return (
    <>
      <div className="with-logo">
        <Logos {...markOf(guide ?? from)} />
        <h1 className="page-title">{guide?.name ?? from.name}</h1>
      </div>
      <section className="card setting">
        <ol className="steps">
          {(guide ? [`${guide.steps}`, 'Choose the file here.'] : from.steps).map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <span className="hint">
          {guide
            ? `${guide.fees} You can choose a second file with fees at the same time.`
            : from.note}
        </span>
        {earlier.length > 0 && !again && (
          <fieldset className="modes">
            <legend>You have brought in a list from here before. What is this one?</legend>
            {earlier.map((s) => (
              <label key={s.id} className="mode">
                <input
                  type="radio"
                  name="list"
                  checked={list === s.id}
                  onChange={() => setList(s.id)}
                />
                <span>
                  <span className="t">A newer copy of {sourceName(s)}</span>
                </span>
              </label>
            ))}
            <label className="mode">
              <input
                type="radio"
                name="list"
                checked={list === 'new'}
                onChange={() => setList('new')}
              />
              <span>
                <span className="t">A different list</span>
                <span className="d">Another practice, or different clients</span>
              </span>
            </label>
          </fieldset>
        )}
        {error && (
          <span className="error" role="alert">
            {error}
          </span>
        )}
        <input
          ref={input}
          type="file"
          multiple
          accept=".csv,.tsv,.txt,.xlsx,.zip"
          aria-label="Choose your files"
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            take(files);
          }}
        />
        <div className="next">
          <button type="button" className="button quiet-button" onClick={onBack}>
            Back
          </button>
          <button
            type="button"
            className="button"
            disabled={busy || list === null}
            onClick={() => input.current?.click()}
          >
            {busy ? 'Reading' : 'Choose files'}
          </button>
        </div>
      </section>
    </>
  );
}
