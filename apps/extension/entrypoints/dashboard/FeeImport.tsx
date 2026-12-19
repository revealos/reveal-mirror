import { useState } from 'react';
import { clientRef, feesByClient, type MirrorDB, setFee } from '../../lib/db.ts';
import {
  type FeeSheet,
  feeTemplateCsv,
  type ImportClient,
  readFeeSheet,
} from '../../lib/fees-import.ts';
import { csvCell, pounds } from '../../lib/report.ts';

/** Spreadsheets bigger than this are not fee lists. */
const MAX_BYTES = 1_000_000;

/** Saves text as a file the user downloads. Nothing is sent anywhere. */
export function download(name: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadFeeTemplate(db: MirrorDB): Promise<void> {
  const clients = await db.getAll('clients');
  download('mirror-fees.csv', feeTemplateCsv(clients, await feesByClient(db), csvCell));
}

interface Loaded {
  name: string;
  sheet: FeeSheet;
  clients: ImportClient[];
  current: Map<string, number>;
}

/** Reads a chosen file and returns what the import panel needs, or an explanation. */
export async function loadFeeFile(db: MirrorDB, file: File): Promise<Loaded> {
  const clients = await db.getAll('clients');
  const current = await feesByClient(db);
  if (file.size > MAX_BYTES) {
    return {
      name: file.name,
      sheet: { lines: [], basis: '', error: 'The file is too large to be a list of fees.' },
      clients,
      current,
    };
  }
  return { name: file.name, sheet: readFeeSheet(await file.text(), clients), clients, current };
}

export function FeeImport({
  loaded,
  db,
  onDone,
}: {
  loaded: Loaded;
  db: () => Promise<MirrorDB>;
  onDone: (saved: number) => void;
}) {
  const { sheet, clients, current } = loaded;
  const [choices, setChoices] = useState<Map<number, string>>(
    () => new Map(sheet.lines.map((l) => [l.row, l.orgKey ?? ''])),
  );
  const ready = sheet.lines.filter((l) => choices.get(l.row) && l.feePence !== null);
  const matched = sheet.lines.filter((l) => l.orgKey && l.feePence !== null).length;
  const unmatched = sheet.lines.filter((l) => !l.orgKey && l.feePence !== null).length;
  const sorted = [...clients].sort((a, b) => a.ref - b.ref);
  const name = (c: ImportClient) =>
    c.label ? `${clientRef(c.ref)} · ${c.label}` : clientRef(c.ref);

  const save = async () => {
    const d = await db();
    // Later rows win when a client appears twice.
    for (const line of ready) {
      const orgKey = choices.get(line.row);
      if (orgKey && line.feePence !== null) await setFee(d, orgKey, line.feePence);
    }
    onDone(new Set(ready.map((l) => choices.get(l.row))).size);
  };

  return (
    <section className="card panel import" aria-label="Import fees">
      <div className="panel-head">
        <h2>Fees from {loaded.name}</h2>
        {!sheet.error && (
          <span className="meta">
            {sheet.basis} · {matched} matched
            {unmatched > 0 && ` · ${unmatched} to choose`}
          </span>
        )}
        <button
          type="button"
          className="link end"
          onClick={async () => downloadFeeTemplate(await db())}
        >
          Download a template
        </button>
      </div>
      {sheet.error ? (
        <p className="empty">
          {sheet.error} Use a sheet with a client column, holding references such as Client 007 or
          the names you gave clients here, and a fee column. The template has every client listed.
        </p>
      ) : (
        <div className="import-scroll">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">In the file</th>
                <th scope="col">Client</th>
                <th scope="col" className="num">
                  Now
                </th>
                <th scope="col" className="num">
                  Monthly fee
                </th>
              </tr>
            </thead>
            <tbody>
              {sheet.lines.map((line) => {
                const chosen = choices.get(line.row) ?? '';
                const now = chosen ? current.get(chosen) : undefined;
                return (
                  <tr key={line.row}>
                    <th scope="row">
                      <div className="import-text">{line.text}</div>
                      <div className="client-sub">Row {line.row}</div>
                    </th>
                    <td>
                      <select
                        className="cell-input"
                        aria-label={`Client for row ${line.row}`}
                        value={chosen}
                        disabled={line.feePence === null}
                        onChange={(e) => setChoices(new Map(choices).set(line.row, e.target.value))}
                      >
                        <option value="">{line.orgKey ? 'Skip' : 'Choose or skip'}</option>
                        {sorted.map((c) => (
                          <option key={c.orgKey} value={c.orgKey}>
                            {name(c)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">{now === undefined ? '—' : pounds(now)}</td>
                    <td className={`num${line.feePence === null ? ' muted' : ''}`}>
                      {line.feePence === null ? 'No amount' : pounds(line.feePence)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="import-actions">
        <button type="button" className="small-button" onClick={() => onDone(0)}>
          Cancel
        </button>
        {!sheet.error && (
          <button
            type="button"
            className="small-button dark"
            disabled={ready.length === 0}
            onClick={save}
          >
            Save {ready.length} fee{ready.length === 1 ? '' : 's'}
          </button>
        )}
      </div>
    </section>
  );
}
