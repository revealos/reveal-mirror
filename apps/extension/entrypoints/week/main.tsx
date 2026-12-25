import '../../lib/fonts.css';
import '../../lib/theme.css';
import '../dashboard/dashboard.css';
import '../../lib/pages.css';
import './week.css';
import {
  type Activity,
  type CellRef,
  type Correction,
  type FamilyId,
  NAMED_ACTIVITIES,
  REASONS,
  type Reason,
  type WorkflowId,
  type WorkLine,
  weekStart,
  zoneFormat,
  zoneParts,
  zoneTime,
} from '@mirror/core';
import {
  type FormEvent,
  type ReactNode,
  StrictMode,
  useCallback,
  useEffect,
  useState,
} from 'react';
import { createRoot } from 'react-dom/client';
import { activityLabel, REASON_LABELS, SOURCE_LABELS } from '../../lib/activities.ts';
import { DurationFigure } from '../../lib/DurationFigure.tsx';
import { addFact, clientRef, type MirrorDB, practiceZone, setBudget } from '../../lib/db.ts';
import { download } from '../../lib/download.ts';
import { answerFact, fillIn, fillsIn, rememberFact } from '../../lib/fill.ts';
import { familyName, type Pages, readPages } from '../../lib/learn.ts';
import { pageUrl } from '../../lib/links.ts';
import { PageHeader, SiteFooter } from '../../lib/PageChrome.tsx';
import { practiceRole } from '../../lib/practice.ts';
import { WORKFLOW_LABELS } from '../../lib/summary.ts';
import { useDb } from '../../lib/useDb.ts';
import {
  buildWeek,
  isoDay,
  minutes,
  timesheetCsv,
  type WeekClient,
  type WeekReport,
  weekToShow,
} from '../../lib/week.ts';
import { RememberChoice, RuleReason } from '../dashboard/Checks.tsx';

const MIN = 60_000;
const WORKFLOWS = Object.keys(WORKFLOW_LABELS) as WorkflowId[];
type Without<T> = T extends Correction ? Omit<T, 'id' | 'ts'> : never;
type NewCorrection = Without<Correction>;
/** Keeps a correction. With a kind of page, the task is remembered for it as well. */
type Change = (c: NewCorrection, remember?: FamilyId) => Promise<void>;
/** What is known of the pages behind the week's time, and what to do with it. */
interface Known {
  pages: Pages;
  /** The person asked Mirror to fill in what it is sure of. */
  fills: boolean;
  confirm: (family: FamilyId, task: WorkflowId) => Promise<void>;
}

interface Choice {
  orgKey: string;
  name: string;
}

const dayLabel = (day: number, zone: string) =>
  zoneFormat(zone, { weekday: 'short', day: 'numeric' }).format(day);
const longDay = (day: number, zone: string) =>
  zoneFormat(zone, { weekday: 'long', day: 'numeric', month: 'long' }).format(day);
const dash = (ms: number) => (ms > 0 ? minutes(ms) : '—');
const named = (c: { name: string; label: string | null }) =>
  c.label ? `${c.name} · ${c.label}` : c.name;

/** A moment in the week asked for by `?week=this` or `?week=2026-12-14`, or null. */
function requestedWeek(zone: string): number | null {
  const week = new URLSearchParams(location.search).get('week') ?? '';
  if (week === 'this') return Date.now();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(week);
  return m ? zoneTime(zone, Number(m[1]), Number(m[2]), Number(m[3]), 12) : null;
}

/** Whole minutes from a form field; null when empty or not a positive number. */
function readMinutes(value: FormDataEntryValue | null): number | null {
  const n = Number(String(value ?? '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** The recorded cells (day, client, task) a list of lines comes from. */
function cellsOf(lines: WorkLine[]): { cell: CellRef; lines: WorkLine[] }[] {
  const out = new Map<string, { cell: CellRef; lines: WorkLine[] }>();
  for (const l of lines) {
    if (l.source === 'manual') continue;
    const key = `${l.day}|${l.orgKey}|${l.workflow}`;
    const entry = out.get(key) ?? {
      cell: { day: l.day, orgKey: l.orgKey, workflow: l.workflow },
      lines: [],
    };
    entry.lines.push(l);
    out.set(key, entry);
  }
  return [...out.values()];
}

function describe(c: Correction, zone: string, names: Map<string, string>): string {
  const client = (k: string | null) => (k === null ? 'time to check' : (names.get(k) ?? 'Client'));
  switch (c.kind) {
    case 'split':
      return `${longDay(c.cell.day, zone)}: ${minutes(c.ms)} of ${client(c.cell.orgKey)} given to ${activityLabel(c.activity).toLowerCase()}`;
    case 'reassign':
      return `${longDay(c.cell.day, zone)}: ${WORKFLOW_LABELS[c.cell.workflow]} for ${client(c.cell.orgKey)} moved to ${client(c.orgKey)}, ${WORKFLOW_LABELS[c.workflow]}${c.by ? ', filled in by Mirror' : ''}`;
    case 'exclude':
      return `${longDay(c.cell.day, zone)}: ${c.ms === null ? 'all' : minutes(c.ms)} of ${client(c.cell.orgKey)} left out`;
    case 'manual':
      return `${longDay(c.start ?? c.day, zone)}: ${minutes(c.ms)} entered, ${activityLabel(c.activity).toLowerCase()}, ${c.orgKey === null ? 'not for a client' : client(c.orgKey)}`;
    case 'reason':
      return `${longDay(c.day, zone)}: ${client(c.orgKey)} came back because of ${REASON_LABELS[c.reason].toLowerCase()}`;
    default:
      return '';
  }
}

function CellActions({
  cell,
  base,
  clients,
  known,
  onChange,
}: {
  cell: CellRef;
  /** Measured time in the cell not yet given to a named activity. */
  base: number;
  clients: Choice[];
  known: Known | null;
  onChange: Change;
}) {
  const [mode, setMode] = useState<'split' | 'move' | 'exclude' | null>(null);
  const [task, setTask] = useState<WorkflowId>(cell.workflow);
  const [remember, setRemember] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const seen = known?.pages.behind([cell]);
  const family = seen?.family ?? null;
  const again = seen?.rule && !seen.rule.asks && seen.rule.to === task;
  const canRemember = family !== null && cell.workflow === 'other' && task !== 'other' && !again;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (mode === 'split') {
      const ms = readMinutes(data.get('minutes'));
      if (ms === null) return;
      onChange({
        kind: 'split',
        cell,
        activity: data.get('activity') as Activity,
        ms: Math.min(ms * MIN, base),
      });
    } else if (mode === 'move') {
      onChange(
        {
          kind: 'reassign',
          cell,
          orgKey: String(data.get('client')),
          workflow: task,
          onlyMoved: true,
        },
        canRemember && remember ? family : undefined,
      );
    } else if (mode === 'exclude') {
      const ms = readMinutes(data.get('minutes'));
      onChange({ kind: 'exclude', cell, ms: ms === null ? null : ms * MIN });
    }
    setMode(null);
  };

  if (mode === null) {
    return (
      <span className="cell-actions">
        {base > 0 && (
          <button type="button" className="link" onClick={() => setMode('split')}>
            Split time
          </button>
        )}
        <button
          type="button"
          className="link"
          onClick={() => {
            setTask(cell.workflow);
            setRemember(false);
            setMode('move');
          }}
        >
          {cell.orgKey === null ? 'Give to a client' : 'Move'}
        </button>
        <button type="button" className="link" onClick={() => setMode('exclude')}>
          Leave out
        </button>
        {known && family && seen?.recognised && !agreed && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setAgreed(true);
              known.confirm(family, cell.workflow);
            }}
          >
            Task is right
          </button>
        )}
      </span>
    );
  }
  return (
    <form className="cell-form" onSubmit={submit}>
      {mode === 'split' && (
        <>
          <label>
            Give{' '}
            <input
              name="minutes"
              type="number"
              min={1}
              max={Math.round(base / MIN)}
              required
              className="minutes-input"
              aria-label="Minutes"
            />{' '}
            minutes to
          </label>
          <select name="activity" className="state-select" aria-label="Activity">
            {NAMED_ACTIVITIES.map((a) => (
              <option key={a} value={a}>
                {activityLabel(a)}
              </option>
            ))}
          </select>
        </>
      )}
      {mode === 'move' && (
        <>
          <select
            name="client"
            className="state-select"
            aria-label="Client"
            defaultValue={cell.orgKey ?? clients[0]?.orgKey}
          >
            {clients.map((c) => (
              <option key={c.orgKey} value={c.orgKey}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            name="workflow"
            className="state-select"
            aria-label="Task"
            value={task}
            onChange={(e) => setTask(e.target.value as WorkflowId)}
          >
            {WORKFLOWS.map((w) => (
              <option key={w} value={w}>
                {WORKFLOW_LABELS[w]}
              </option>
            ))}
          </select>
        </>
      )}
      {mode === 'exclude' && (
        <label>
          Leave out{' '}
          <input
            name="minutes"
            type="number"
            min={1}
            className="minutes-input"
            aria-label="Minutes to leave out"
            placeholder="all"
          />{' '}
          minutes
        </label>
      )}
      <button type="submit" className="small-button">
        Save
      </button>
      <button type="button" className="link" onClick={() => setMode(null)}>
        Cancel
      </button>
      {mode === 'move' && <RuleReason rule={seen?.rule} />}
      {mode === 'move' && canRemember && (
        <RememberChoice
          pages={familyName(family)}
          fills={known?.fills ?? false}
          checked={remember}
          onChange={setRemember}
        />
      )}
    </form>
  );
}

function Lines({
  lines,
  zone,
  clients,
  known,
  onChange,
}: {
  lines: WorkLine[];
  zone: string;
  clients: Choice[];
  known: Known | null;
  onChange: Change;
}) {
  const days = [...new Set(lines.map((l) => l.day))].sort((a, b) => a - b);
  return (
    <ul className="day-lines">
      {days.map((day) => {
        const own = lines.filter((l) => l.day === day);
        return (
          <li key={day}>
            <span className="day-name">{longDay(day, zone)}</span>
            <ul>
              {cellsOf(own).map(({ cell, lines: cellLines }) => {
                const base =
                  cellLines.find((l) => l.source === 'recorded' && l.activity === l.workflow)?.ms ??
                  0;
                return (
                  <li key={cell.workflow} className="cell">
                    {cellLines.map((l) => (
                      <span key={`${l.activity}|${l.source}`} className="line">
                        <span className="line-time">{minutes(l.ms)}</span>{' '}
                        {activityLabel(l.activity)}
                        <span className={`source ${l.source}`}>{SOURCE_LABELS[l.source]}</span>
                      </span>
                    ))}
                    <CellActions
                      cell={cell}
                      base={base}
                      clients={clients}
                      known={known}
                      onChange={onChange}
                    />
                  </li>
                );
              })}
              {own
                .filter((l) => l.source === 'manual')
                .map((l) => (
                  <li key={`${l.activity}|manual`} className="cell">
                    <span className="line">
                      <span className="line-time">{minutes(l.ms)}</span> {activityLabel(l.activity)}
                      <span className="source manual">{SOURCE_LABELS.manual}</span>
                    </span>
                  </li>
                ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

function BudgetEditor({
  client,
  onSave,
}: {
  client: WeekClient;
  onSave: (budget: { period: 'week' | 'month'; minutes: number } | null) => Promise<void>;
}) {
  const b = client.budget;
  return (
    <form
      className="cell-form"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const hours = Number(String(data.get('hours') ?? '').trim());
        onSave(
          hours > 0
            ? {
                period: data.get('period') === 'month' ? 'month' : 'week',
                minutes: Math.round(hours * 60),
              }
            : null,
        );
      }}
    >
      <label>
        Budget{' '}
        <input
          name="hours"
          type="number"
          min={0}
          step={0.25}
          className="minutes-input"
          aria-label="Budget in hours"
          defaultValue={b ? b.minutes / 60 : ''}
        />{' '}
        hours a
      </label>
      <select
        name="period"
        className="state-select"
        aria-label="Budget period"
        defaultValue={b?.period ?? 'week'}
      >
        <option value="week">week</option>
        <option value="month">month</option>
      </select>
      <button type="submit" className="small-button">
        Save budget
      </button>
      {b && (
        <button type="button" className="link" onClick={() => onSave(null)}>
          Remove
        </button>
      )}
    </form>
  );
}

function ClientDetail({
  client,
  week,
  clients,
  known,
  onChange,
  onBudget,
}: {
  client: WeekClient;
  week: WeekReport;
  clients: Choice[];
  known: Known | null;
  onChange: Change;
  onBudget: (budget: { period: 'week' | 'month'; minutes: number } | null) => Promise<void>;
}) {
  const workedDays = week.days.filter((_, i) => (client.byDay[i] ?? 0) > 0);
  return (
    <div className="client-detail">
      <Lines
        lines={client.lines}
        zone={week.zone}
        clients={clients}
        known={known}
        onChange={onChange}
      />
      <div className="detail-tools">
        <form
          className="cell-form"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            onChange({
              kind: 'reason',
              day: Number(data.get('day')),
              orgKey: client.orgKey,
              reason: data.get('reason') as Reason,
            });
          }}
        >
          <span>Came back to it because of</span>
          <select name="reason" className="state-select" aria-label="Reason">
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {REASON_LABELS[r]}
              </option>
            ))}
          </select>
          <select name="day" className="state-select" aria-label="Day">
            {(workedDays.length ? workedDays : week.days).map((d) => (
              <option key={d} value={d}>
                {longDay(d, week.zone)}
              </option>
            ))}
          </select>
          <button type="submit" className="small-button">
            Add reason
          </button>
        </form>
        {client.reasons.length > 0 && (
          <p className="reasons">
            {client.reasons
              .map((r) => `${dayLabel(r.day, week.zone)}: ${REASON_LABELS[r.reason]}`)
              .join(' · ')}
          </p>
        )}
        <BudgetEditor client={client} onSave={onBudget} />
      </div>
    </div>
  );
}

function OfflineForm({
  week,
  clients,
  onChange,
}: {
  week: WeekReport;
  clients: Choice[];
  onChange: (c: NewCorrection) => Promise<void>;
}) {
  return (
    <form
      className="offline-form"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const ms = readMinutes(data.get('minutes'));
        if (ms === null) return;
        const day = Number(data.get('day'));
        const time = /^(\d{2}):(\d{2})$/.exec(String(data.get('start') ?? ''));
        const p = zoneParts(day, week.zone);
        const start = time
          ? zoneTime(week.zone, p.year, p.month, p.day, Number(time[1]), Number(time[2]))
          : null;
        const client = String(data.get('client'));
        onChange({
          kind: 'manual',
          day,
          start,
          ms: ms * MIN,
          orgKey: client === '' ? null : client,
          activity: data.get('activity') as Activity,
        });
        form.reset();
      }}
    >
      <label>
        Day
        <select name="day" className="state-select">
          {week.days
            .filter((d) => d < week.to)
            .map((d) => (
              <option key={d} value={d}>
                {longDay(d, week.zone)}
              </option>
            ))}
        </select>
      </label>
      <label>
        Start (optional)
        <input name="start" type="time" className="time-input" />
      </label>
      <label>
        Minutes
        <input name="minutes" type="number" min={1} required className="minutes-input" />
      </label>
      <label>
        Client
        <select name="client" className="state-select">
          <option value="">Not for a client</option>
          {clients.map((c) => (
            <option key={c.orgKey} value={c.orgKey}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        What
        <select name="activity" className="state-select" defaultValue="client_contact">
          {[...NAMED_ACTIVITIES, ...WORKFLOWS].map((a) => (
            <option key={a} value={a}>
              {activityLabel(a)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="small-button">
        Add
      </button>
    </form>
  );
}

function Week() {
  const db = useDb();
  const [zone, setZone] = useState<string | null>(null);
  const [weekTs, setWeekTs] = useState<number | null>(null);
  const [week, setWeek] = useState<WeekReport | null>(null);
  const [clients, setClients] = useState<Choice[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [withNames, setWithNames] = useState(false);
  const [notice, setNotice] = useState('');
  const [inPractice, setInPractice] = useState(false);
  const [known, setKnown] = useState<Known | null>(null);

  useEffect(() => {
    (async () => {
      const z = await practiceZone(await db());
      setInPractice((await practiceRole(await db())) !== null);
      setZone(z);
      setWeekTs(requestedWeek(z) ?? (await weekToShow(await db(), Date.now(), z)));
    })();
  }, [db]);

  const refresh = useCallback(async () => {
    if (weekTs === null) return;
    const d = await db();
    await fillIn(d, Date.now()).catch((error: unknown) => console.error('Mirror:', error));
    const built = await buildWeek(d, weekTs, Date.now());
    setWeek(built);
    setKnown({
      pages: await readPages(d, built.from, built.to),
      fills: await fillsIn(d),
      confirm: async (family, task) => {
        await addFact(d, answerFact(family, task, 'right', Date.now()));
        setNotice('Saved. Thank you.');
      },
    });
    const records = await d.getAll('clients');
    setClients(
      records
        .sort((a, b) => a.ref - b.ref)
        .map((c) => ({
          orgKey: c.orgKey,
          name: c.label ? `${clientRef(c.ref)} · ${c.label}` : clientRef(c.ref),
        })),
    );
  }, [db, weekTs]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const go = (offset: number) => {
    if (weekTs === null || zone === null) return;
    const next = weekStart(weekTs, zone, offset);
    history.replaceState(null, '', `?week=${isoDay(next, zone)}`);
    setOpen(null);
    setWeekTs(next);
  };

  const change: Change = async (c, remember) => {
    const d: MirrorDB = await db();
    // One moment for both, so that they are one answer.
    const ts = Date.now();
    await addFact(d, { ...c, id: crypto.randomUUID(), ts } as Correction);
    if (remember && c.kind === 'reassign') await addFact(d, rememberFact(remember, c.workflow, ts));
    setNotice('Saved. The figures are updated.');
    await refresh();
  };

  if (!week || zone === null) return null;
  const names = new Map(clients.map((c) => [c.orgKey, c.name]));
  const thisWeek = weekStart(Date.now(), zone);

  return (
    <div className="page week-page">
      <PageHeader>
        <a className="small-button" href={pageUrl('dashboard')}>
          Dashboard
        </a>
      </PageHeader>
      <p className="visually-hidden" aria-live="polite">
        {notice}
      </p>

      <div className="title-row">
        <div>
          <span className="label" style={{ color: 'var(--mute)' }}>
            {week.range}
            {week.current && ' · this week so far'}
          </span>
          <h1>Your week</h1>
        </div>
        <div className="title-actions">
          <button
            type="button"
            className="button quiet-button icon-button"
            aria-label="Previous week"
            onClick={() => go(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="button quiet-button icon-button"
            aria-label="Next week"
            disabled={week.from >= thisWeek}
            onClick={() => go(1)}
          >
            ›
          </button>
        </div>
      </div>

      <section className="card lead-card" aria-label="This week in one line">
        <p className="lead-text">{week.lead.text}</p>
        {week.lead.basis.length > 0 && (
          <ul className="lead-basis">
            {week.lead.basis.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
      </section>

      <div className="strip-wrap">
        <dl className="kpis">
          <div className="kpi">
            <dt>Time</dt>
            <dd className="value">
              <DurationFigure ms={week.ms} />
            </dd>
            <dd className="sub">
              {minutes(week.placedMs)} with a client
              {week.previousMs !== null && ` · ${minutes(week.previousMs)} the week before`}
            </dd>
          </div>
          <div className="kpi">
            <dt>Clients</dt>
            <dd className="value">{week.clients.length}</dd>
            <dd className="sub">
              {week.returnVisits} return {week.returnVisits === 1 ? 'visit' : 'visits'}
            </dd>
          </div>
          <div className="kpi">
            <dt>Over budget</dt>
            <dd className="value">
              {week.clients.some((c) => c.budget?.period === 'week')
                ? week.overBudget.clients
                : '—'}
            </dd>
            <dd className="sub">
              {!week.clients.some((c) => c.budget?.period === 'week')
                ? 'open a client to give it a weekly budget'
                : week.overBudget.ms > 0
                  ? `${minutes(week.overBudget.ms)} over weekly budgets`
                  : 'within weekly budgets'}
            </dd>
          </div>
          <div className="kpi">
            <dt>To check</dt>
            <dd className="value">
              <DurationFigure ms={week.toCheck.ms} />
            </dd>
            <dd className="sub">not yet given to a client</dd>
          </div>
        </dl>
      </div>

      <section className="card panel" aria-labelledby="grid-title">
        <div className="panel-head">
          <h2 id="grid-title">Time by client</h2>
          <span className="meta">open a client to split, move or leave out time</span>
        </div>
        {week.ms === 0 ? (
          <p className="empty">
            No time this week. Mirror measures time in the applications you allowed, while it is not
            paused.
          </p>
        ) : (
          <div className="grid-scroll">
            <table className="table week-grid">
              <caption className="visually-hidden">Time per client and day, {week.range}</caption>
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  {week.days.map((d) => (
                    <th key={d} scope="col" className="num">
                      {dayLabel(d, zone)}
                    </th>
                  ))}
                  <th scope="col" className="num">
                    Total
                  </th>
                  <th scope="col" className="num">
                    Budget
                  </th>
                </tr>
              </thead>
              <tbody>
                {week.clients.map((c) => (
                  <ClientRows
                    key={c.orgKey}
                    client={c}
                    week={week}
                    open={open === c.orgKey}
                    onToggle={() => setOpen(open === c.orgKey ? null : c.orgKey)}
                  >
                    <ClientDetail
                      client={c}
                      week={week}
                      clients={clients}
                      known={known}
                      onChange={change}
                      onBudget={async (b) => {
                        await setBudget(await db(), c.orgKey, b);
                        setNotice(b ? 'Budget saved.' : 'Budget removed.');
                        await refresh();
                      }}
                    />
                  </ClientRows>
                ))}
                {week.internal.ms > 0 && (
                  <PlainRow label="Not for a client" totals={week.internal} week={week} />
                )}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  {week.byDay.map((ms, i) => (
                    <td key={week.days[i]} className="num">
                      {dash(ms)}
                    </td>
                  ))}
                  <td className="num strong">{minutes(week.ms)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {week.toCheck.ms > 0 && (
        <section className="card panel" aria-labelledby="check-title">
          <div className="panel-head">
            <h2 id="check-title">To check</h2>
            <span className="meta">
              {minutes(week.toCheck.ms)} with no client · suggestions are on the dashboard
            </span>
          </div>
          <Lines
            lines={week.toCheck.lines}
            zone={zone}
            clients={clients}
            known={known}
            onChange={change}
          />
        </section>
      )}

      <section className="card panel" aria-labelledby="offline-title">
        <div className="panel-head">
          <h2 id="offline-title">Work away from the browser</h2>
          <span className="meta">calls, paper, desktop software</span>
        </div>
        <p className="hint-line">
          Mirror cannot see this time. Add it here and it is shown as entered by you, not measured.
          With a start time, it takes the place of any measured time in the same span.
        </p>
        {week.days.some((d) => d < week.to) ? (
          <OfflineForm week={week} clients={clients} onChange={change} />
        ) : null}
      </section>

      {week.changes.length > 0 && (
        <section className="card panel" aria-labelledby="changes-title">
          <div className="panel-head">
            <h2 id="changes-title">Changes this week</h2>
            <span className="meta">what Mirror measured is kept; undo puts it back</span>
          </div>
          <ul className="changes">
            {week.changes.map((c) => (
              <li key={c.id}>
                <span>{describe(c, zone, names)}</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => change({ kind: 'withdraw', target: c.id })}
                >
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card panel export" aria-labelledby="export-title">
        <div className="panel-head">
          <h2 id="export-title">Timesheet</h2>
          <span className="meta">saved to this computer; once saved, the copy is yours</span>
        </div>
        <div className="export-row">
          <label className="check">
            <input
              type="checkbox"
              checked={withNames}
              onChange={(e) => setWithNames(e.target.checked)}
            />
            Include client names
          </label>
          <button
            type="button"
            className="small-button"
            onClick={() =>
              download(`mirror-week-${isoDay(week.from, zone)}.csv`, timesheetCsv(week, withNames))
            }
          >
            Download CSV
          </button>
          <button type="button" className="small-button" onClick={() => window.print()}>
            Print
          </button>
        </div>
        <p className="hint-line">
          {week.pausedMs > 0 && `Paused for ${minutes(week.pausedMs)}. `}
          {week.excludedMs > 0 && `${minutes(week.excludedMs)} left out by you. `}
          {week.replacedMs > 0 &&
            `${minutes(week.replacedMs)} of measured time replaced by work you entered. `}
          Mirror sees only the applications you allowed, so time elsewhere is not here.
        </p>
      </section>

      <SiteFooter
        note={
          inPractice
            ? 'Your timesheet is kept on this device. Once a day, client time after your corrections is added to the practice’s sealed total, as part of one sum for the practice.'
            : 'Your timesheet is kept on this device. Nothing on this page is sent anywhere.'
        }
      />
    </div>
  );
}

function ClientRows({
  client,
  week,
  open,
  onToggle,
  children,
}: {
  client: WeekClient;
  week: WeekReport;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const b = client.budget;
  return (
    <>
      <tr className={open ? 'open' : undefined}>
        <th scope="row">
          <button
            type="button"
            className="row-toggle"
            aria-expanded={open}
            aria-controls={`detail-${client.orgKey}`}
            onClick={onToggle}
          >
            {named(client)}
          </button>
        </th>
        {client.byDay.map((ms, i) => (
          <td key={week.days[i]} className="num">
            {dash(ms)}
          </td>
        ))}
        <td className="num strong">{minutes(client.ms)}</td>
        <td className="num">
          {b === null ? (
            '—'
          ) : b.period === 'month' ? (
            `${minutes(b.minutes * MIN)} a month`
          ) : (client.overMs ?? 0) > 0 ? (
            <span className="over">{`${minutes(client.overMs ?? 0)} over`}</span>
          ) : (
            `of ${minutes(b.minutes * MIN)}`
          )}
        </td>
      </tr>
      {open && (
        <tr className="detail-row" id={`detail-${client.orgKey}`}>
          <td colSpan={week.days.length + 3}>{children}</td>
        </tr>
      )}
    </>
  );
}

function PlainRow({
  label,
  totals,
  week,
}: {
  label: string;
  totals: { byDay: number[]; ms: number };
  week: WeekReport;
}) {
  return (
    <tr className="plain-row">
      <th scope="row">{label}</th>
      {totals.byDay.map((ms, i) => (
        <td key={week.days[i]} className="num">
          {dash(ms)}
        </td>
      ))}
      <td className="num strong">{minutes(totals.ms)}</td>
      <td />
    </tr>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Week />
    </StrictMode>,
  );
}
