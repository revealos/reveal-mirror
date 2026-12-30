import { useState } from 'react';
import {
  type Charged,
  leftOut,
  type MappedSheet,
  mappingFaults,
  PLAIN_ROLES,
  type PlainRole,
  type Role,
  serviceOfHeading,
} from '../../lib/clients/columns.ts';
import { type ReadOptions, vatSaid } from '../../lib/clients/read.ts';
import { CHARGED_WORDS, count, mappingFault, ROLE_WORDS } from '../../lib/clients/words.ts';

export interface SheetChoice extends MappedSheet {
  id: string;
  use: boolean;
  /** These columns were confirmed before. */
  remembered: boolean;
}

const VAT: [ReadOptions['vat'], string, string][] = [
  ['exclusive', 'No', 'They are used as written'],
  ['inclusive', 'Yes', 'Mirror takes out 20%'],
  ['unknown', 'I am not sure', 'They are used as written, and Mirror says so'],
];
const CHARGED = Object.keys(CHARGED_WORDS) as Charged[];
const codeOf = (r: Role) => (r.is === 'fee' ? `fee:${r.every ?? ''}` : r.is);
const roleOf = (code: string, service: string | null): Role => {
  if (code === 'skip') return { is: 'skip' };
  if (code === 'frequency') return { is: 'frequency', service };
  if (code.startsWith('fee:'))
    return { is: 'fee', service, every: (code.slice(4) || null) as Charged | null };
  return { is: code as PlainRole };
};

function OneSheet({
  choice,
  live,
  onChange,
}: {
  choice: SheetChoice;
  live: boolean;
  onChange: (c: SheetChoice) => void;
}) {
  const { sheet, roles } = choice;
  // Kept as it was when the file was opened, so a column does not move as it is set.
  const [used] = useState(() => new Set(roles.flatMap((r, i) => (r.is === 'skip' ? [] : [i]))));
  const [all, setAll] = useState(used.size === 0);
  // Left out by Mirror though each may be a fee or a date, so the person sees them.
  const [unread] = useState(() => (choice.remembered ? new Map() : leftOut(sheet, roles)));
  const rest = sheet.header.length - used.size - unread.size;
  const faults = choice.use ? mappingFaults(roles) : [];
  const set = (i: number, role: Role) =>
    onChange({ ...choice, roles: roles.map((r, n) => (n === i ? role : r)) });
  const columns = [...sheet.header.keys()].filter((i) => all || used.has(i) || unread.has(i));

  return (
    <section className="card setting" aria-label={sheet.name}>
      <div className="setting-row">
        <h2>{sheet.name}</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={choice.use}
            onChange={(e) => onChange({ ...choice, use: e.target.checked })}
          />
          Use this {live ? 'list' : 'sheet'}
        </label>
      </div>
      <span className="hint">
        {count(sheet.rows.length, 'line')}.{' '}
        {choice.remembered
          ? 'The columns are as you confirmed them last time.'
          : 'Mirror worked these out from the headings and values. Change any that are wrong.'}
      </span>
      {choice.use && (
        <>
          <div className="wide-table">
            <table className="table columns">
              <thead>
                <tr>
                  <th scope="col">In the {live ? 'list' : 'file'}</th>
                  <th scope="col">For example</th>
                  <th scope="col">What it is</th>
                </tr>
              </thead>
              <tbody>
                {columns.map((i) => {
                  const role = roles[i] as Role;
                  const name = sheet.header[i] || `Column ${i + 1}`;
                  const money = role.is === 'fee' || role.is === 'frequency';
                  return (
                    <tr key={i}>
                      <th scope="row">{name}</th>
                      <td className="example">{sheet.rows.find((r) => r[i])?.[i] ?? 'Empty'}</td>
                      <td>
                        <span className="role">
                          <select
                            aria-label={`What ${name} is`}
                            value={codeOf(role)}
                            onChange={(e) =>
                              set(
                                i,
                                roleOf(
                                  e.target.value,
                                  money ? role.service : serviceOfHeading(sheet.header[i] ?? ''),
                                ),
                              )
                            }
                          >
                            <option value="skip">Not used</option>
                            <optgroup label="Fee">
                              {CHARGED.map((c) => (
                                <option key={c} value={`fee:${c}`}>
                                  Fee, {CHARGED_WORDS[c]}
                                </option>
                              ))}
                              <option value="fee:">Fee, with how often in another column</option>
                              <option value="frequency">How often the fee is charged</option>
                            </optgroup>
                            <optgroup label="Client and service">
                              {PLAIN_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {ROLE_WORDS[r]}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                          {money && (
                            <input
                              aria-label={`Service ${name} is for`}
                              placeholder="For every service"
                              value={role.service ?? ''}
                              onChange={(e) =>
                                set(i, { ...role, service: e.target.value.trimStart() || null })
                              }
                            />
                          )}
                        </span>
                        {unread.has(i) && role.is === 'skip' && (
                          <span className="hint">
                            {unread.get(i) === 'unread'
                              ? 'Not used, because most of it could not be read. Set it if it matters.'
                              : unread.get(i) === 'other-money'
                                ? 'Not used, because it is not in pounds.'
                                : 'Not used, though it may be a fee. Set it if it is charged now.'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rest > 0 && !all && (
            <button type="button" className="link" onClick={() => setAll(true)}>
              Show {count(rest, 'column')} not used
            </button>
          )}
          {faults.map((f) => (
            <span key={JSON.stringify(f)} className="error" role="alert">
              {mappingFault(f, sheet.header)}
            </span>
          ))}
        </>
      )}
    </section>
  );
}

export function Columns({
  sheets,
  live,
  vat,
  zeroIsFee,
  onVat,
  onZero,
  onChange,
  onBack,
  onNext,
}: {
  sheets: SheetChoice[];
  /** It is a list the software gave, rather than a file. */
  live: boolean;
  vat: ReadOptions['vat'];
  zeroIsFee: boolean;
  onVat: (vat: ReadOptions['vat']) => void;
  onZero: (is: boolean) => void;
  onChange: (sheets: SheetChoice[]) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const used = sheets.filter((s) => s.use);
  const priced = used.some((s) => s.roles.some((r) => r.is === 'fee'));
  // Asked unless a VAT column answers for every line that has a fee.
  const vatColumn = used.some((s) => s.roles.some((r) => r.is === 'vat'));
  const saysVat = used.every(({ sheet, roles }) => {
    const at = roles.findIndex((r) => r.is === 'vat');
    const fees = roles.flatMap((r, i) => (r.is === 'fee' ? [i] : []));
    return sheet.rows.every(
      (row) =>
        !fees.some((i) => row[i]) || (at >= 0 && vatSaid(row[at] ?? '', sheet.header[at]) !== null),
    );
  });
  const ready = used.length > 0 && used.every((s) => mappingFaults(s.roles).length === 0);
  return (
    <>
      <h1 className="page-title">Check the columns</h1>
      {sheets.map((s) => (
        <OneSheet
          key={s.id}
          choice={s}
          live={live}
          onChange={(c) => onChange(sheets.map((x) => (x.id === s.id ? c : x)))}
        />
      ))}
      {priced && (
        <section className="card setting" aria-labelledby="prices">
          <h2 id="prices">The fees</h2>
          {!saysVat && (
            <fieldset className="modes">
              <legend>
                {vatColumn
                  ? 'Do those have VAT in them where the VAT column does not say?'
                  : 'Do they have VAT in them?'}
              </legend>
              {VAT.map(([id, t, d]) => (
                <label key={id} className="mode">
                  <input type="radio" name="vat" checked={vat === id} onChange={() => onVat(id)} />
                  <span>
                    <span className="t">{t}</span>
                    <span className="d">{d}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <label className="check">
            <input type="checkbox" checked={zeroIsFee} onChange={(e) => onZero(e.target.checked)} />
            £0 means the client pays nothing. Leave this off if it only means no fee was entered.
          </label>
          {used.some((s) => s.roles.some((r) => r.is === 'fee' && r.service)) && (
            <span className="hint">
              An empty cell in a column for one service is taken as a client without that service.
            </span>
          )}
        </section>
      )}
      <div className="next">
        <button type="button" className="button quiet-button" onClick={onBack}>
          Back
        </button>
        <button type="button" className="button" disabled={!ready} onClick={onNext}>
          Show the clients
        </button>
      </div>
    </>
  );
}
