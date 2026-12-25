import type { Dimension, Figures, Selection } from '@mirror/core';
import { Fragment, useId, useState } from 'react';
import { type Months, noMonth } from '../../lib/ask.ts';
import {
  type Compare,
  coverText,
  type ExploreState,
  knownText,
  MEASURES,
  type Measure,
  missing,
  money,
  type ShownRow,
  show,
  showChange,
  shownRows,
  stepText,
  VIEWS,
  type View,
  valueFor,
  whereText,
} from '../../lib/explore.ts';
import { figuresIn, type ProfitMonth, type Scope, withheld } from '../../lib/profit.ts';
import type { ClientRow, Report } from '../../lib/report.ts';
import { LabourSetting } from './LabourSetting.tsx';
import { Records } from './Records.tsx';
import { ServiceQuestions } from './ServiceQuestions.tsx';
import { SplitEditor } from './SplitEditor.tsx';
import type { Open, Save } from './useRecords.ts';

/** What opens under a row: the other side of the same figures. */
const INSIDE: Record<Dimension, Dimension> = {
  client: 'service',
  service: 'client',
  activity: 'client',
};

const COLUMNS: Measure[] = ['hours', 'labour', 'fees', 'rate', 'contribution', 'margin'];

export interface ExplorerActions {
  onLabour: (text: string) => Promise<boolean>;
  onSole: (orgKey: string, sole: boolean) => Promise<void>;
  /** Runs a change to the stored records and loads the figures again. */
  save: Save;
  open: Open;
}

function Pick<T extends string>({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (value: T) => void;
}) {
  const id = useId();
  return (
    <span className="pick">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onPick(e.target.value as T)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </span>
  );
}

/** One figure, or a few words on why there is none. */
function Cell({ f, measure, where }: { f: Figures; measure: Measure; where: Selection }) {
  const value = valueFor(f, measure);
  const why = measure === 'contribution' ? missing(f, measure, where) : null;
  const negative = (measure === 'contribution' || measure === 'margin') && (value ?? 0) < 0;
  return (
    <td className={`num${negative ? ' negative' : ''}`}>
      {why ? <span className="unavailable">{why}</span> : show(value, measure)}
      {measure === 'contribution' && f.lowPence !== null && value !== null && (
        <div className="client-sub">could be {money(f.lowPence)}</div>
      )}
    </td>
  );
}

function Cells({
  f,
  past,
  where,
  state,
  columns,
  compared,
}: {
  f: Figures;
  past: Figures | null;
  where: Selection;
  state: ExploreState;
  columns: Measure[];
  compared: boolean;
}) {
  const measure = columns.includes(state.measure) ? state.measure : 'hours';
  const now = valueFor(f, measure);
  const then = past && valueFor(past, measure);
  return (
    <>
      {columns.map((m) => (
        <Cell key={m} f={f} measure={m} where={where} />
      ))}
      {compared && (
        <>
          <td className="num then">{show(then, measure)}</td>
          <td className="num then">{showChange(now, then, measure)}</td>
        </>
      )}
    </>
  );
}

function PracticeTable({
  months,
  state,
  past,
}: {
  months: Months;
  state: ExploreState;
  past: ProfitMonth | null;
}) {
  const f = figuresIn(months.now, state.where);
  if (!f) return <p className="empty">{withheld(months.now, state.where)}</p>;
  const g = past && figuresIn(past, state.where);
  return (
    <table className="table cost-table">
      <thead>
        <tr>
          <th scope="col">
            {whereText(months.now, state.where).replace(/^./, (c) => c.toUpperCase())}
          </th>
          <th scope="col" className="num">
            {months.now.partial ? months.now.range : months.now.title}
          </th>
          {past && (
            <>
              <th scope="col" className="num">
                {past.partial ? past.range : past.title}
              </th>
              <th scope="col" className="num">
                Change
              </th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {(['fees', 'hours', 'labour', 'contribution', 'margin', 'rate'] as Measure[]).map((m) => {
          const value = valueFor(f, m);
          const then = g && valueFor(g, m);
          return (
            <tr key={m} className={m === state.measure ? 'chosen' : undefined}>
              <th scope="row">
                {MEASURES[m]}
                {m === 'contribution' && <div className="client-sub">Fees less labour</div>}
              </th>
              <td
                className={`num${(m === 'contribution' || m === 'margin') && (value ?? 0) < 0 ? ' negative' : ''}`}
              >
                {value === null ? (
                  <span className="unavailable">{missing(f, m, state.where)}</span>
                ) : (
                  show(value, m)
                )}
              </td>
              {past && (
                <>
                  <td className="num then">{show(then, m)}</td>
                  <td className="num then">{showChange(value, then, m)}</td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ClientDetail({
  client,
  row,
  months,
  report,
  actions,
}: {
  client: string;
  row: ClientRow | undefined;
  months: Months;
  report: Report;
  actions: ExplorerActions;
}) {
  const [splitting, setSplitting] = useState(false);
  const month = report.title.split(' ')[0] ?? report.title;
  const mine = report.allClients.some((c) => c.orgKey === client);
  const terms = months.now.profit.input.clients.find((c) => c.client === client);
  if (!mine) return null;
  return (
    <div className="cost-detail">
      {months.now.scope === 'device' && row?.economics.finding && (
        <p className="cost-finding">{row.economics.finding}</p>
      )}
      {terms?.assumed && (
        <p className="cost-sources">
          The fee is one you gave for a later month. Mirror takes it to have been the same in{' '}
          {month}.
        </p>
      )}
      {splitting ? (
        <SplitEditor
          // Another month has a split of its own, so what was typed for this one goes.
          key={months.now.monthKey}
          client={client}
          months={months}
          open={actions.open}
          save={actions.save}
          onClose={() => setSplitting(false)}
        />
      ) : (
        <button type="button" className="link" onClick={() => setSplitting(true)}>
          {terms?.parts ? 'Change how the fee is split' : 'Split the fee between services'}
        </button>
      )}
      {months.now.scope === 'device' && (
        <>
          <label className="sole">
            <input
              type="checkbox"
              checked={terms?.whole ?? false}
              onChange={(ev) => actions.onSole(client, ev.target.checked)}
            />
            Only I work on this client in {month}
          </label>
          <p className="cost-sources">
            {terms?.whole
              ? 'Mirror takes this time as all the work on the client this month, so it shows what the fee left.'
              : 'Until then the figures cover the time on this computer, which may not be all the work, so it is not set against the fee.'}
          </p>
        </>
      )}
    </div>
  );
}

function Rows({
  months,
  past,
  by,
  state,
  columns,
  report,
  actions,
  onOpen,
}: {
  months: Months;
  past: ProfitMonth | null;
  by: Dimension;
  state: ExploreState;
  columns: Measure[];
  report: Report;
  actions: ExplorerActions;
  onOpen: (where: Selection, view: View) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const measure = columns.includes(state.measure) ? state.measure : 'hours';
  const rows = shownRows(months.now, past, by, state.where, measure);
  const inside: Dimension | null =
    by === 'activity'
      ? state.where.client === undefined
        ? 'client'
        : state.where.service === undefined
          ? 'service'
          : null
      : INSIDE[by];
  const width = columns.length + 1 + (past ? 2 : 0);
  const cells = (r: ShownRow) => (
    <Cells
      f={r.figures}
      past={r.past}
      where={r.where}
      state={state}
      columns={columns}
      compared={past !== null}
    />
  );
  return (
    <tbody>
      {rows.map((r) => {
        const id = r.key ?? '';
        const expanded = open === id;
        const blocked = inside && withheld(months.now, r.where, inside);
        return (
          <Fragment key={id}>
            <tr>
              <th scope="row">
                {inside ? (
                  <button
                    type="button"
                    className="row-toggle"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : id)}
                  >
                    {r.name}
                  </button>
                ) : (
                  r.name
                )}
              </th>
              {cells(r)}
            </tr>
            {expanded && inside && (
              <>
                {blocked ? (
                  <tr className="inner">
                    <td colSpan={width}>{blocked}</td>
                  </tr>
                ) : (
                  shownRows(months.now, past, inside, r.where, measure).map((s) => (
                    <tr key={s.key ?? ''} className="inner">
                      <th scope="row">
                        <button
                          type="button"
                          className="link"
                          title="Show only this"
                          onClick={() => onOpen(s.where, by === 'activity' ? inside : 'activity')}
                        >
                          {s.name}
                        </button>
                      </th>
                      {cells(s)}
                    </tr>
                  ))
                )}
                <tr className="cost-detail-row">
                  <td colSpan={width}>
                    {by !== 'activity' && r.key !== null && (
                      <p className="cost-links">
                        <button
                          type="button"
                          className="link"
                          onClick={() => onOpen(r.where, 'activity')}
                        >
                          What the time went on
                        </button>
                        <button type="button" className="link" onClick={() => onOpen(r.where, by)}>
                          Show only {r.name}
                        </button>
                      </p>
                    )}
                    {by === 'client' && r.key !== null && (
                      <ClientDetail
                        client={r.key}
                        row={report.clients.find((c) => c.orgKey === r.key)}
                        months={months}
                        report={report}
                        actions={actions}
                      />
                    )}
                  </td>
                </tr>
              </>
            )}
          </Fragment>
        );
      })}
    </tbody>
  );
}

function Filters({
  month,
  where,
  onWhere,
}: {
  month: ProfitMonth;
  where: Selection;
  onWhere: (where: Selection) => void;
}) {
  const set = (['client', 'service', 'activity'] as const).filter((k) => where[k] !== undefined);
  if (set.length === 0) return null;
  const all = { client: 'all clients', service: 'all services', activity: 'all activities' };
  return (
    <p className="filters">
      Only <strong>{whereText(month, where)}</strong>.{' '}
      {set.length > 1 &&
        set.map((k) => (
          <button
            key={k}
            type="button"
            className="link"
            onClick={() => {
              const { [k]: _, ...rest } = where;
              onWhere(rest);
            }}
          >
            Show {all[k]}
          </button>
        ))}
      <button type="button" className="link" onClick={() => onWhere({})}>
        Clear {set.length > 1 ? 'all filters' : 'filter'}
      </button>
    </p>
  );
}

/** Fees, time and labour by client, service and activity, all from the same figures. */
export function Explorer({
  months,
  state,
  change,
  report,
  actions,
}: {
  months: Months;
  state: ExploreState;
  change: (next: Partial<ExploreState>) => void;
  report: Report;
  actions: ExplorerActions;
}) {
  const { now } = months;
  const { view, where } = state;
  const found = state.compare === 'none' ? null : months[state.compare];
  const past = found && found.profit.cells.length > 0 ? found : null;
  const activities = view === 'activity' || where.activity !== undefined;
  const columns = activities ? COLUMNS.slice(0, 2) : COLUMNS;
  const measure = columns.includes(state.measure) ? state.measure : 'hours';
  const by = view === 'practice' ? null : view;
  const blocked = by && withheld(now, where, by);
  const total = figuresIn(now, where);
  const known = total && knownText(total);
  const step = total && !activities ? stepText(now, total) : null;
  const cover = total && !activities ? coverText(total) : null;
  const period = now.partial ? now.range : now.title;
  return (
    <section className="card panel cost-panel" id="profit" aria-labelledby="profit-title">
      <div className="panel-head">
        <h2 id="profit-title">Profit and time</h2>
        <span className="meta">
          {period}
          {now.partial ? ', so far' : ''}
        </span>
        <LabourSetting report={report} onLabour={actions.onLabour} />
      </div>
      <div className="view-bar">
        <Pick
          label="View by"
          value={view}
          options={Object.entries(VIEWS) as [View, string][]}
          onPick={(v) => change({ view: v })}
        />
        <Pick
          label="Measure"
          value={measure}
          options={(activities ? columns : COLUMNS).map((m) => [m, MEASURES[m]])}
          onPick={(m) => change({ measure: m })}
        />
        <Pick
          label="Compare with"
          value={state.compare}
          options={
            [
              ['before', now.partial ? 'The same days last month' : 'The month before'],
              ['year', 'The same month last year'],
              ['none', 'Nothing'],
            ] as [Compare, string][]
          }
          onPick={(c) => change({ compare: c })}
        />
        {(now.practiceAvailable || now.scope === 'practice') && (
          <Pick
            label="Time from"
            value={state.scope}
            options={
              [
                ['device', 'This computer'],
                ['practice', 'The whole practice'],
              ] as [Scope, string][]
            }
            onPick={(s) => change({ scope: s })}
          />
        )}
      </div>
      <Filters month={now} where={where} onWhere={(w) => change({ where: w })} />
      {found && !past && (
        <p className="cost-sources">
          There is no time in {found.title}, so there is nothing to compare with.
        </p>
      )}
      {!found && state.compare !== 'none' && now.scope === 'practice' && (
        <p className="cost-sources">{noMonth(now, state.compare)}</p>
      )}
      <div className="cost-scroll">
        {by === null ? (
          <PracticeTable months={months} state={state} past={past} />
        ) : blocked ? (
          <p className="empty">{blocked}</p>
        ) : total && total.ms === 0 && total.feePence === null ? (
          <p className="empty">There is no time here for {period}.</p>
        ) : (
          <table className="table cost-table">
            <thead>
              <tr>
                <th scope="col">{VIEWS[view]}</th>
                {columns.map((m) => (
                  <th
                    key={m}
                    scope="col"
                    className={`num${m === measure ? ' chosen' : ''}`}
                    aria-sort={
                      m === measure
                        ? ['hours', 'labour', 'fees'].includes(m)
                          ? 'descending'
                          : 'ascending'
                        : undefined
                    }
                  >
                    {MEASURES[m]}
                  </th>
                ))}
                {past && (
                  <>
                    <th scope="col" className="num">
                      {past.partial
                        ? past.range
                        : past.title.replace(/ \d{4}$/, state.compare === 'year' ? '$&' : '')}
                    </th>
                    <th scope="col" className="num">
                      Change
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <Rows
              key={`${by}|${JSON.stringify(where)}|${state.scope}`}
              months={months}
              past={past}
              by={by}
              state={state}
              columns={columns}
              report={report}
              actions={actions}
              onOpen={(w, v) => change({ where: w, view: v })}
            />
            {total && (
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <Cells
                    f={total}
                    past={past && figuresIn(past, where)}
                    where={where}
                    state={state}
                    columns={columns}
                    compared={past !== null}
                  />
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>
      {(cover || known || step) && (
        <p className="cover">
          {[cover, known].filter(Boolean).join(': ')}
          {(cover || known) && '. '}
          {step}
        </p>
      )}
      {now.scope === 'device' && (
        <ServiceQuestions
          key={`${now.monthKey}|${where.client ?? ''}`}
          month={now}
          where={where}
          save={actions.save}
        />
      )}
      <Records month={now} where={where} open={actions.open} save={actions.save} />
      <p className="table-note">
        Labour is hours ×{' '}
        {report.labourPence === null
          ? 'the cost of an hour of staff time'
          : `your estimate of ${money(report.labourPence)} for an hour of staff time`}
        . Contribution is fees less labour, before overheads, and margin is contribution ÷ fees.
        {now.scope === 'device'
          ? ' Both show only for clients you say only you work on, since time on other computers is not here.'
          : ` The practice total comes from ${now.contributors} Mirror${now.contributors === 1 ? '' : 's'} and can be a day behind.`}
        {activities && ' Activities have no fee of their own, so they show time and cost only.'}
        {report.current &&
          ` The month is still running, so ${report.feeDays} of ${report.monthDays} days of each fee are used.`}
      </p>
    </section>
  );
}
