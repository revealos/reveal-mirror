import '../../lib/fonts.css';
import '../../lib/theme.css';
import './dashboard.css';
import './costs.css';
import '../../lib/pages.css';
import { zoneFormat, zoneParts } from '@mirror/core';
import { type KeyboardEvent, StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { anyAppAllowed } from '../../lib/apps.ts';
import { DurationFigure } from '../../lib/DurationFigure.tsx';
import {
  addFact,
  dismiss,
  firstRecordedAt,
  type MirrorDB,
  observationReader,
  openMirrorDB,
  placeItem,
  setFee,
  setLabel,
  setLabourPence,
  setSoleClient,
  setTargetPence,
  setWeeklyHours,
} from '../../lib/db.ts';
import { findingCards, findingsReady } from '../../lib/findings.ts';
import {
  afterVisit,
  chooseInvitation,
  closeReminder,
  closeReview,
  type Invitation,
  type InvitationState,
  loadInvitations,
  reopenReview,
  reviewRequested,
  saveInvitations,
  showBand,
  type VisitFacts,
} from '../../lib/invitations.ts';
import { pageUrl } from '../../lib/links.ts';
import { LiveMark } from '../../lib/Mark.tsx';
import type { Message } from '../../lib/messages.ts';
import { PageHeader, RevealBand, SiteFooter } from '../../lib/PageChrome.tsx';
import { PAUSED, pausedLine, resumesAt } from '../../lib/pause.ts';
import { RequestSheet, type SheetRequest } from '../../lib/RequestSheet.tsx';
import {
  buildReport,
  type CheckItem,
  type ClientName,
  type ClientRow,
  type MonthPoint,
  monthStart,
  pounds,
  type Report,
  reportCsv,
} from '../../lib/report.ts';
import { selectAll } from '../../lib/select-all.ts';
import { formatDuration, PROVIDER_LABELS, WORKFLOW_LABELS } from '../../lib/summary.ts';
import { Costs } from './Costs.tsx';
import { download, downloadFeeTemplate, FeeImport, loadFeeFile } from './FeeImport.tsx';
import { FindingCards, ProgressLine, ReviewInvite } from './Guidance.tsx';
import { PracticePanel } from './PracticePanel.tsx';
import { Work } from './Work.tsx';

/** What this visit shows besides the figures. Decided once, when the dashboard opens. */
interface Visit {
  state: InvitationState;
  facts: VisitFacts;
  invitation: Invitation | null;
  firstRecordedAt: number | null;
  /** The review invitation was closed on this visit; `before` allows Undo. */
  reviewClosed: InvitationState | null;
  bandJustHidden: boolean;
}

const HOUR = 3_600_000;
const REFRESH_MS = 30_000;
const ROWS_SHOWN = 8;
const CHECKS_SHOWN = 4;
const TASK_COLOURS = ['#16A34A', '#0E7E6D', '#2563AE', '#6D3FC8', '#A0A0AA', '#4A4A55'];

/** Reads "£450", "450.00" or "1,200" as pence. Null when it is not a usable amount. */
function parsePounds(text: string): number | null {
  const cleaned = text.replace(/[£,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

/** A value that turns into a text box when clicked. Enter or leaving the box saves it. */
function useInlineEdit(save: (value: string) => Promise<boolean>) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const start = (initial: string) => {
    setDraft(initial);
    setEditing(true);
  };
  const commit = async () => {
    if (await save(draft)) setEditing(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') setEditing(false);
  };
  return { editing, draft, setDraft, start, commit, onKeyDown };
}

function KpiStrip({
  report,
  onTarget,
  onHours,
}: {
  report: Report;
  onTarget: (pence: number) => Promise<void>;
  onHours: (hours: number | null) => Promise<void>;
}) {
  const hours = useInlineEdit(async (value) => {
    const trimmed = value.trim();
    if (!trimmed) {
      await onHours(null);
      return true;
    }
    const n = Number(trimmed);
    if (!(n > 0 && n <= 100)) return false;
    await onHours(n);
    return true;
  });
  const target = useInlineEdit(async (value) => {
    const pence = parsePounds(value);
    if (pence === null || pence <= 0) return false;
    await onTarget(pence);
    return true;
  });
  const rated = report.below.of;
  return (
    <div className="strip-wrap">
      <dl className="kpis">
        <div className="kpi">
          <dt>Observed hours</dt>
          <dd className="value">
            <DurationFigure ms={report.activeMs} />
          </dd>
          <dd className="sub">
            <span className="green">{formatDuration(report.placedMs)}</span> placed with a client
          </dd>
          {report.manualMs >= 60_000 && (
            <dd className="sub">{formatDuration(report.manualMs)} entered by you</dd>
          )}
          {report.quietMs >= 60_000 && (
            <dd className="sub">{formatDuration(report.quietMs)} without keyboard or mouse</dd>
          )}
          <dd className="sub">
            {hours.editing ? (
              <label>
                Usual week{' '}
                <input
                  // biome-ignore lint/a11y/noAutofocus: opened by the user's own click
                  autoFocus
                  onFocus={selectAll}
                  inputMode="decimal"
                  aria-label="Hours you usually work in a week"
                  value={hours.draft}
                  onChange={(e) => hours.setDraft(e.target.value)}
                  onKeyDown={hours.onKeyDown}
                  onBlur={hours.commit}
                />{' '}
                hours
              </label>
            ) : report.expectedMs !== null ? (
              <>
                Of about {formatDuration(report.expectedMs)} you work ·{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => hours.start(String(report.weeklyHours ?? ''))}
                >
                  change
                </button>
              </>
            ) : (
              <button type="button" className="link" onClick={() => hours.start('')}>
                Add your usual weekly hours
              </button>
            )}
          </dd>
        </div>
        <div className="kpi">
          <dt>Effective hourly revenue</dt>
          <dd className="value">
            {report.medianPence === null ? (
              '—'
            ) : (
              <>
                {pounds(report.medianPence)}
                <span className="unit word">median</span>
              </>
            )}
          </dd>
          <dd className="sub">
            {rated === 0
              ? 'Add monthly fees below to see this'
              : `Fee ÷ observed time · ${rated} client${rated === 1 ? '' : 's'}`}
          </dd>
        </div>
        <div className="kpi">
          <dt>Below target</dt>
          <dd className="value">
            {rated === 0 ? (
              '—'
            ) : (
              <>
                {report.below.below}
                <span className="unit word">of {rated} clients</span>
              </>
            )}
          </dd>
          <dd className="sub">
            {target.editing ? (
              <label>
                Under £{' '}
                <input
                  // biome-ignore lint/a11y/noAutofocus: opened by the user's own click
                  autoFocus
                  onFocus={selectAll}
                  inputMode="decimal"
                  aria-label="Target per hour in pounds"
                  value={target.draft}
                  onChange={(e) => target.setDraft(e.target.value)}
                  onKeyDown={target.onKeyDown}
                  onBlur={target.commit}
                />{' '}
                an hour
              </label>
            ) : (
              <>
                Under {pounds(report.targetPence)} an hour ·{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => target.start(String(report.targetPence / 100))}
                >
                  change
                </button>
              </>
            )}
          </dd>
        </div>
        <div className="kpi">
          <dt>To check</dt>
          <dd className="value">
            <DurationFigure ms={report.toCheckMs} className={report.toCheckMs > 0 ? 'amber' : ''} />
          </dd>
          <dd className="sub">Kept out of client figures</dd>
        </div>
      </dl>
    </div>
  );
}

function Chart({ months }: { months: MonthPoint[] }) {
  const maxHours = Math.max(...months.map((m) => m.ms / HOUR));
  if (maxHours === 0) {
    return <p className="empty">Months appear here as time is measured.</p>;
  }
  const W = 640;
  const left = 36;
  const right = 624;
  const base = 292;
  const height = 252;
  const slot = (right - left) / months.length;
  const ceiling = Math.max(1, maxHours) * 1.12;
  const rates = months.flatMap((m) => (m.medianPence === null ? [] : [m.medianPence]));
  const lo = rates.length ? Math.min(...rates) : 0;
  const hi = rates.length ? Math.max(...rates) : 1;
  const pad = Math.max((hi - lo) * 0.35, 500);
  const rateY = (p: number) => base - 30 - ((p - (lo - pad)) / (hi + pad - (lo - pad))) * 200;

  const points = months.map((m, i) => ({
    x: left + i * slot + slot / 2,
    y: m.medianPence === null ? null : rateY(m.medianPence),
    m,
  }));
  const segments: string[] = [];
  let run: string[] = [];
  for (const p of points) {
    if (p.y === null) {
      if (run.length > 1) segments.push(run.join(' '));
      run = [];
    } else run.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
  }
  if (run.length > 1) segments.push(run.join(' '));

  const summary = months
    .map(
      (m) =>
        `${m.label}: ${Math.round(m.ms / HOUR)} hours${m.medianPence === null ? '' : `, ${pounds(m.medianPence)} an hour`}`,
    )
    .join('; ');

  return (
    <svg
      viewBox={`0 0 ${W} 352`}
      role="img"
      aria-label={`Hours and median rate by month. ${summary}`}
    >
      {[40, 124, 208, 292].map((y) => (
        <line key={y} x1={left} y1={y} x2={right} y2={y} stroke="rgba(255,255,255,.08)" />
      ))}
      {points.map(({ x, m }) => {
        const bh = (m.ms / HOUR / ceiling) * height;
        return (
          <g key={m.label}>
            <rect
              x={x - 26}
              y={base - bh}
              width={52}
              height={bh}
              rx={bh > 12 ? 6 : 2}
              fill={m.toDate ? 'rgba(255,255,255,.07)' : 'rgba(255,255,255,.16)'}
              stroke={m.toDate ? 'rgba(255,255,255,.28)' : undefined}
              strokeDasharray={m.toDate ? '3 3' : undefined}
            />
            <text
              x={x}
              y={316}
              textAnchor="middle"
              fontFamily="Space Grotesk, sans-serif"
              fontSize="11"
              fill="#8A8A95"
            >
              {m.label}
              {m.toDate ? ' *' : ''}
            </text>
            <text
              x={x}
              y={338}
              textAnchor="middle"
              fontFamily="Space Grotesk, sans-serif"
              fontSize="10.5"
              fill="#8A8A95"
            >
              {formatDuration(m.ms)
                .replace(/ \d+m$/, '')
                .replace(/^(\d+)m$/, '0h')}
            </text>
          </g>
        );
      })}
      {segments.map((pts) => (
        <polyline
          key={pts}
          points={pts}
          fill="none"
          stroke="#4ADE80"
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {points.map(({ x, y, m }) =>
        y === null || m.medianPence === null ? null : (
          <g key={`r${m.label}`}>
            <circle cx={x} cy={y} r={4.5} fill="#0A0A0F" stroke="#4ADE80" strokeWidth={2.5} />
            <text
              x={x}
              y={y - 12}
              textAnchor="middle"
              fontFamily="Space Grotesk, sans-serif"
              fontSize="11"
              fill="#C8C8D0"
            >
              {pounds(m.medianPence)}
            </text>
          </g>
        ),
      )}
    </svg>
  );
}

function ClientCell({
  row,
  onLabel,
}: {
  row: ClientRow;
  onLabel: (label: string) => Promise<void>;
}) {
  const edit = useInlineEdit(async (value) => {
    await onLabel(value);
    return true;
  });
  const sub = [PROVIDER_LABELS[row.provider] ?? row.provider, row.label]
    .filter(Boolean)
    .join(' · ');
  return (
    <th scope="row">
      {edit.editing ? (
        <input
          // biome-ignore lint/a11y/noAutofocus: opened by the user's own click
          autoFocus
          onFocus={selectAll}
          className="cell-input"
          aria-label={`Name for ${row.name}, ${row.nameShared ? 'shared with your practice' : 'kept on this computer'}`}
          placeholder="Your name for this client"
          value={edit.draft}
          onChange={(e) => edit.setDraft(e.target.value)}
          onKeyDown={edit.onKeyDown}
          onBlur={edit.commit}
        />
      ) : (
        <button
          type="button"
          className="client-name"
          title="Add your own name for this client"
          onClick={() => edit.start(row.label ?? '')}
        >
          {row.name}
        </button>
      )}
      <div className="client-sub">{sub}</div>
    </th>
  );
}

function FeeCell({
  row,
  onFee,
}: {
  row: ClientRow;
  onFee: (pence: number | null) => Promise<void>;
}) {
  const edit = useInlineEdit(async (value) => {
    if (value.trim() === '') {
      await onFee(null);
      return true;
    }
    const pence = parsePounds(value);
    if (pence === null) return false;
    await onFee(pence);
    return true;
  });
  if (edit.editing) {
    return (
      <td className="num">
        <input
          // biome-ignore lint/a11y/noAutofocus: opened by the user's own click
          autoFocus
          onFocus={selectAll}
          className="cell-input money"
          inputMode="decimal"
          aria-label={`Monthly fee for ${row.name} in pounds`}
          placeholder="£"
          value={edit.draft}
          onChange={(e) => edit.setDraft(e.target.value)}
          onKeyDown={edit.onKeyDown}
          onBlur={edit.commit}
        />
      </td>
    );
  }
  return (
    <td className="num">
      {row.feePence === null ? (
        <button type="button" className="add-fee" onClick={() => edit.start('')}>
          Add fee
        </button>
      ) : (
        <button
          type="button"
          className="fee-button"
          aria-label={`Change monthly fee for ${row.name}`}
          onClick={() => edit.start(String(row.feePence ? row.feePence / 100 : ''))}
        >
          {pounds(row.feePence)}
        </button>
      )}
    </td>
  );
}

function Clients({
  report,
  onFee,
  onLabel,
}: {
  report: Report;
  onFee: (orgKey: string, pence: number | null) => Promise<void>;
  onLabel: (orgKey: string, label: string) => Promise<void>;
}) {
  const [all, setAll] = useState(false);
  const rows = all ? report.clients : report.clients.slice(0, ROWS_SHOWN);
  return (
    <section className="card panel">
      <div className="panel-head">
        <h2>Lowest per hour</h2>
        <span className="meta">worst first</span>
        {report.clients.length > ROWS_SHOWN && (
          <button type="button" className="link end" onClick={() => setAll(!all)}>
            {all ? 'Fewer' : `All ${report.clients.length}`}
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="empty">
          No client time this month yet. Clients appear as Client 001, Client 002 and so on; you can
          add your own names, which{' '}
          {report.practiceRole === 'owner'
            ? 'are shared with your practice.'
            : 'stay on this computer.'}
        </p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th scope="col" style={{ width: '46%' }}>
                Client
              </th>
              <th scope="col" className="num" style={{ width: '16%' }}>
                Fee
              </th>
              <th scope="col" className="num" style={{ width: '18%' }}>
                Hours
              </th>
              <th scope="col" className="num" style={{ width: '20%' }}>
                Per hour
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const below = row.perHourPence !== null && row.perHourPence < report.targetPence;
              return (
                <tr key={row.orgKey}>
                  <ClientCell row={row} onLabel={(label) => onLabel(row.orgKey, label)} />
                  <FeeCell row={row} onFee={(pence) => onFee(row.orgKey, pence)} />
                  <td className="num">{formatDuration(row.ms)}</td>
                  <td className={`num rate${below ? ' below' : ''}`}>
                    {below && <span className="flag" aria-hidden="true" />}
                    {row.perHourPence === null ? '—' : pounds(row.perHourPence)}
                    {below && <span className="visually-hidden"> (below target)</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {rows.length > 0 && (
        <p className="table-note">
          Click a client to name it, or a fee to change it.
          {report.current && ' This month counts the share of each fee for the days so far.'}
        </p>
      )}
    </section>
  );
}

function clientOption(c: ClientName): string {
  return c.label ? `${c.name} · ${c.label}` : c.name;
}

function CheckRow({
  item,
  zone,
  clients,
  onAssign,
  onLeave,
}: {
  item: CheckItem;
  zone: string;
  clients: ClientName[];
  onAssign: (orgKey: string) => Promise<void>;
  onLeave: () => Promise<void>;
}) {
  const [choice, setChoice] = useState(item.suggestion?.orgKey ?? '');
  const others = clients.filter((c) => c.orgKey !== item.suggestion?.orgKey);
  const provider = PROVIDER_LABELS[item.provider] ?? item.provider;
  return (
    <li>
      <div className="check-text">
        <div className="check-head">
          <span className="check-time">{formatDuration(item.ms)}</span>
          <span className="check-when">
            {provider} · {zoneFormat(zone, { day: 'numeric', month: 'short' }).format(item.start)}
          </span>
        </div>
        <div className="check-why">
          The page didn’t show the organisation.
          {item.suggestion && ` Before it: ${clientOption(item.suggestion)}.`}
        </div>
      </div>
      <div className="check-actions">
        <button type="button" className="small-button" onClick={onLeave}>
          Leave unplaced
        </button>
        <select
          aria-label="Client to place this time with"
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
        >
          {!item.suggestion && <option value="">Choose a client</option>}
          {item.suggestion && (
            <option value={item.suggestion.orgKey}>{clientOption(item.suggestion)}</option>
          )}
          {others.map((c) => (
            <option key={c.orgKey} value={c.orgKey}>
              {clientOption(c)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="small-button dark"
          disabled={!choice}
          onClick={() => choice && onAssign(choice)}
        >
          Assign
        </button>
      </div>
    </li>
  );
}

function Checks({
  report,
  onAssign,
  onLeave,
}: {
  report: Report;
  onAssign: (item: CheckItem, orgKey: string) => Promise<void>;
  onLeave: (item: CheckItem) => Promise<void>;
}) {
  const [all, setAll] = useState(false);
  const items = all ? report.checks : report.checks.slice(0, CHECKS_SHOWN);
  // Time in the total above that is not in the list, so that the two always add up.
  const unlisted = report.toCheckMs - report.checks.reduce((ms, item) => ms + item.ms, 0);
  return (
    <section className="card panel" style={{ paddingBottom: 10 }}>
      <div className="panel-head">
        <h2>To check</h2>
        <span className="meta">never given to a client unless you say</span>
        {report.checks.length > CHECKS_SHOWN && (
          <button type="button" className="link end" onClick={() => setAll(!all)}>
            {all ? 'Fewer' : `All ${report.checks.length}`}
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="empty" style={{ marginBottom: 14 }}>
          {unlisted >= 1_000
            ? `Nothing to place. The ${formatDuration(unlisted)} with no client is in stretches under a minute, or time you left unplaced.`
            : 'Nothing to check. When a page doesn’t show which client it belongs to, the time waits here for you instead of being guessed.'}
        </p>
      ) : (
        <ul className="checks">
          {items.map((item) => (
            <CheckRow
              key={item.id}
              item={item}
              zone={report.zone}
              clients={report.allClients}
              onAssign={(orgKey) => onAssign(item, orgKey)}
              onLeave={() => onLeave(item)}
            />
          ))}
        </ul>
      )}
      {items.length > 0 && unlisted >= 1_000 && (
        <p className="empty" style={{ marginBottom: 14 }}>
          {formatDuration(unlisted)} more is in stretches under a minute, or time you left unplaced.
        </p>
      )}
    </section>
  );
}

function Tasks({ report }: { report: Report }) {
  const top = report.byWorkflow.slice(0, TASK_COLOURS.length);
  const max = top[0]?.ms ?? 0;
  return (
    <section className="card panel">
      <div className="panel-head">
        <h2>By task</h2>
        <span className="meta">from the area of the software in use</span>
      </div>
      {top.length === 0 ? (
        <p className="empty">Tasks appear here as time is measured.</p>
      ) : (
        <>
          <div className="stack" aria-hidden="true">
            {top.map((t, i) => (
              <span key={t.workflow} style={{ flex: `${t.ms} 1 0`, background: TASK_COLOURS[i] }} />
            ))}
          </div>
          <ul className="tasks">
            {top.map((t, i) => (
              <li key={t.workflow}>
                <div className="task-line">
                  <span>{WORKFLOW_LABELS[t.workflow] ?? t.workflow}</span>
                  <span>{formatDuration(t.ms)}</span>
                </div>
                <div className="track">
                  <div
                    style={{
                      width: `${Math.max(2, (t.ms / max) * 100)}%`,
                      background: TASK_COLOURS[i],
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function monthParam(ts: number, zone: string): string {
  const d = zoneParts(ts, zone);
  return `${d.year}-${String(d.month).padStart(2, '0')}`;
}

function Dashboard() {
  const dbRef = useRef<MirrorDB | null>(null);
  // Any moment in the month shown; the report works out where the month starts.
  const [month, setMonth] = useState(() => Date.now());
  const [report, setReport] = useState<Report | null>(null);
  const [pausedUntil, setPausedUntil] = useState<number | null>(null);
  const paused = pausedUntil !== null;
  // Whether any application is allowed; null until known.
  const [setUp, setSetUp] = useState<boolean | null>(null);
  const measuring = !paused && setUp === true;
  const [confirming, setConfirming] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportNames, setExportNames] = useState(false);
  const [importing, setImporting] = useState<Awaited<ReturnType<typeof loadFeeFile>> | null>(null);
  const [notice, setNotice] = useState('');
  const [previous, setPrevious] = useState<Report | null>(null);
  const [visit, setVisit] = useState<Visit | null>(null);
  const [sheet, setSheet] = useState<SheetRequest | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const [read] = useState(observationReader);
  const db = useCallback(async () => {
    dbRef.current ??= await openMirrorDB();
    return dbRef.current;
  }, []);

  // Counts refreshes, so that one overtaken by a later one does not put its month back.
  const turn = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++turn.current;
    const [stored, allowed] = await Promise.all([
      browser.storage.local.get(PAUSED),
      anyAppAllowed(),
    ]);
    setPausedUntil(resumesAt(stored[PAUSED], Date.now()));
    setSetUp(allowed);
    const d = await db();
    const now = Date.now();
    const shown = await buildReport(d, month, now, read);
    if (mine !== turn.current) return;
    setReport(shown);
    const before = shown.current
      ? null
      : await buildReport(d, monthStart(month, -1, shown.zone), now, read);
    if (mine === turn.current) setPrevious(before);
  }, [db, month, read]);

  // Decide once per visit which invitation, if any, to show, and remember that it was shown.
  useEffect(() => {
    (async () => {
      const d = await db();
      const now = Date.now();
      const thisMonth = await buildReport(d, now, now, read);
      const lastMonth = await buildReport(d, monthStart(now, -1, thisMonth.zone), now, read);
      const ready = findingsReady(thisMonth) || findingsReady(lastMonth);
      const first = await firstRecordedAt(d);
      const facts: VisitFacts = {
        now,
        firstRecordedAt: first,
        figuresEarly: !ready,
        findingsReady: ready,
        hasClientData: thisMonth.allClients.length > 0,
        zone: thisMonth.zone,
      };
      const before = await loadInvitations(d);
      const invitation = chooseInvitation(before, facts);
      const state = afterVisit(before, facts, invitation);
      await saveInvitations(d, state);
      setVisit({
        state,
        facts,
        invitation,
        firstRecordedAt: first,
        reviewClosed: null,
        bandJustHidden: false,
      });
    })();
  }, [db, read]);

  const updateVisit = (change: (v: Visit) => Visit) =>
    setVisit((current) => {
      if (!current) return current;
      const next = change(current);
      db().then((d) => saveInvitations(d, next.state));
      return next;
    });

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    // A pause may start or end anywhere, and takes a moment when the worker has to wake first.
    const onStored = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      const change = changes[PAUSED];
      if (area === 'local' && change) setPausedUntil(resumesAt(change.newValue, Date.now()));
    };
    browser.storage.onChanged.addListener(onStored);
    return () => {
      clearInterval(timer);
      browser.storage.onChanged.removeListener(onStored);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const after = (work: (d: MirrorDB) => Promise<void>) => async () => {
    await work(await db());
    await refresh();
  };

  const send = async (message: Message) => {
    await browser.runtime.sendMessage(message);
  };

  const deleteAll = async () => {
    await send({ type: 'delete-all' });
    setConfirming(false);
    await refresh();
  };

  const thisMonth = monthStart(Date.now(), 0, report?.zone);

  return (
    <div className="page">
      <PageHeader
        onDiscuss={() => setSheet({ kind: 'review', mode: 'video', source: 'help-menu' })}
      >
        <span
          className="label status"
          style={{ color: measuring ? 'var(--green-dark)' : 'var(--mute)' }}
        >
          <LiveMark on={measuring} colour={measuring ? 'var(--green)' : 'var(--mute-2)'} />
          {pausedUntil !== null
            ? pausedLine(pausedUntil)
            : setUp === false
              ? 'Not set up'
              : measuring && 'Measuring'}
        </span>
        <a className="small-button" href={pageUrl('week')}>
          Your week
        </a>
        {setUp === false ? (
          <a className="small-button" href={pageUrl('welcome')}>
            Set up Mirror
          </a>
        ) : (
          <button
            type="button"
            className="small-button"
            onClick={async () => {
              await send({ type: paused ? 'resume' : 'pause' });
              setTimeout(refresh, 300);
            }}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
        )}
      </PageHeader>

      {report && (
        <>
          <div className="title-row">
            <div>
              <span className="label" style={{ color: 'var(--mute)' }}>
                Practice overview · {report.range}
              </span>
              <h1>{report.title}</h1>
            </div>
            <div className="title-actions">
              <button
                type="button"
                className="button quiet-button icon-button"
                aria-label="Previous month"
                onClick={() => setMonth(monthStart(month, -1, report?.zone))}
              >
                ‹
              </button>
              <button
                type="button"
                className="button quiet-button icon-button"
                aria-label="Next month"
                disabled={month >= thisMonth}
                onClick={() => setMonth(monthStart(month, 1, report?.zone))}
              >
                ›
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".csv,text/csv"
                hidden
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) setImporting(await loadFeeFile(await db(), file));
                }}
              />
              <button
                type="button"
                className="button quiet-button"
                onClick={() => fileInput.current?.click()}
              >
                Import fees
              </button>
              <button
                type="button"
                className="button quiet-button"
                disabled={report.clients.length === 0}
                aria-expanded={exporting}
                onClick={() => setExporting(!exporting)}
              >
                Export CSV
              </button>
              <button
                type="button"
                className="button"
                onClick={() =>
                  browser.tabs.create({
                    url: browser.runtime.getURL(
                      `/report.html?month=${monthParam(report.from, report.zone)}`,
                    ),
                  })
                }
              >
                Open report
              </button>
            </div>
          </div>

          {exporting && (
            <div className="export-bar">
              <label>
                <input
                  type="checkbox"
                  checked={exportNames}
                  onChange={(e) => setExportNames(e.target.checked)}
                />
                Include client names
              </label>
              <button
                type="button"
                className="small-button dark"
                onClick={() => {
                  download(
                    `mirror-${monthParam(report.from, report.zone)}.csv`,
                    reportCsv(report, exportNames),
                  );
                  setExporting(false);
                }}
              >
                Download CSV
              </button>
              <button type="button" className="link" onClick={() => setExporting(false)}>
                Cancel
              </button>
              <span className="export-note">
                Fees, labour and margins are included. Once saved, the copy is yours to keep safe.
              </span>
            </div>
          )}

          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}

          {importing && (
            <FeeImport
              loaded={importing}
              db={db}
              onDone={async (saved) => {
                setImporting(null);
                setNotice(
                  saved > 0 ? `Saved fees for ${saved} client${saved === 1 ? '' : 's'}.` : '',
                );
                await refresh();
              }}
            />
          )}

          <KpiStrip
            report={report}
            onTarget={(p) => after((d) => setTargetPence(d, p))()}
            onHours={(h) => after((d) => setWeeklyHours(d, h))()}
          />

          {report.current && !findingsReady(report) && report.activeMs > 0 && (
            <ProgressLine
              report={report}
              firstRecordedAt={visit?.firstRecordedAt ?? null}
              remind={visit?.invitation === 'reminder'}
              onReminderClosed={(saved) =>
                updateVisit((v) => ({ ...v, state: closeReminder(v.state, saved) }))
              }
            />
          )}

          {visit?.invitation === 'review' && !visit.reviewClosed && (
            <ReviewInvite
              onChoose={(mode) => setSheet({ kind: 'review', mode, source: 'review-invite' })}
              onClose={() =>
                updateVisit((v) => ({
                  ...v,
                  reviewClosed: v.state,
                  state: closeReview(v.state, Date.now()),
                }))
              }
            />
          )}
          {visit?.reviewClosed && (
            <p className="quiet-line" role="status">
              {visit.state.review.ended ? 'Mirror won’t show this again.' : 'Hidden for 30 days.'}{' '}
              Discuss my results is always in the Help menu.{' '}
              <button
                type="button"
                className="link"
                onClick={() =>
                  updateVisit((v) => ({
                    ...v,
                    state: reopenReview(v.state, v.reviewClosed ?? v.state),
                    reviewClosed: null,
                  }))
                }
              >
                Undo
              </button>
            </p>
          )}

          {findingsReady(report) && <FindingCards cards={findingCards(report, previous)} />}

          <div className="grid">
            <section className="chart-panel panel">
              <div className="panel-head">
                <h2>Hours and effective rate</h2>
                <span className="meta">six months to {report.title.split(' ')[0]}</span>
                <div className="legend">
                  <span>
                    <span className="swatch-bar" />
                    Hours
                  </span>
                  <span>
                    <span className="swatch-line" />
                    Median per hour
                  </span>
                  {report.current && <span>* to date</span>}
                </div>
              </div>
              <div className="chart-body">
                <Chart months={report.months} />
              </div>
            </section>
            <Clients
              report={report}
              onFee={(orgKey, pence) => after((d) => setFee(d, orgKey, pence))()}
              onLabel={(orgKey, label) => after((d) => setLabel(d, orgKey, label))()}
            />
          </div>

          <Costs
            report={report}
            onLabour={async (text) => {
              const trimmed = text.trim();
              const pence = trimmed === '' ? null : parsePounds(trimmed);
              if (trimmed !== '' && (pence === null || pence === 0)) return false;
              await after((d) => setLabourPence(d, pence))();
              return true;
            }}
            onSole={(orgKey, sole) =>
              after((d) => setSoleClient(d, orgKey, report.monthKey, sole))()
            }
          />

          <PracticePanel report={report} db={db} />

          <div className="work-panel">
            <Work
              report={report}
              onState={(row, state) =>
                after((d) =>
                  addFact(d, {
                    kind: 'state',
                    ts: Date.now(),
                    orgKey: row.orgKey,
                    workflow: row.workflow,
                    state,
                  }),
                )()
              }
              onAnswer={(row, yes) =>
                after(async (d) => {
                  const q = row.question;
                  if (!q) return;
                  const base = { ts: Date.now(), orgKey: row.orgKey, workflow: row.workflow };
                  if (!yes) {
                    await addFact(d, { kind: 'dismiss', ...base, question: q.kind, at: q.at });
                  } else if (q.kind === 'waiting') {
                    await addFact(d, { kind: 'wait', ...base, start: q.start, end: q.end });
                  } else {
                    await addFact(d, { kind: 'state', ...base, state: 'done' });
                  }
                })()
              }
            />
          </div>

          <div className="grid">
            <Checks
              report={report}
              onAssign={(item, orgKey) => after((d) => placeItem(d, item, orgKey, Date.now()))()}
              onLeave={(item) => after((d) => dismiss(d, item))()}
            />
            <Tasks report={report} />
          </div>
        </>
      )}

      {visit && showBand(visit.state, visit.facts, visit.invitation) && (
        <RevealBand
          onHide={() =>
            updateVisit((v) => ({
              ...v,
              bandJustHidden: true,
              state: { ...v.state, bandHidden: true },
            }))
          }
        />
      )}
      {visit?.bandJustHidden && visit.state.bandHidden && (
        <p className="quiet-line" role="status">
          Hidden. Reveal stays in the Help menu.{' '}
          <button
            type="button"
            className="link"
            onClick={() =>
              updateVisit((v) => ({
                ...v,
                bandJustHidden: false,
                state: { ...v.state, bandHidden: false },
              }))
            }
          >
            Undo
          </button>
        </p>
      )}

      <footer className="foot">
        <p>
          Clients appear as references until you name them;{' '}
          {report?.practiceRole === 'owner'
            ? 'fees stay on this computer. Names you give clients are shared with your practice.'
            : report
              ? 'names and fees stay on this computer.'
              : 'fees stay on this computer.'}{' '}
          Time counts while the open tab in your browser is on an application you allowed in Mirror,
          even when you are working in another app beside it. It stops after 10 minutes with no
          keyboard or mouse use, or when you lock your screen; minutes before that with no input are
          shown apart, because they may be reading or may be time away. Per hour is the monthly fee
          divided by observed time, shown once a client has 15 minutes. Labour uses the staff cost
          per hour you give.
        </p>
        <div className="foot-links">
          <button
            type="button"
            className="link"
            onClick={async () => downloadFeeTemplate(await db())}
          >
            Fee template
          </button>
          {confirming ? (
            <span className="confirm" role="alert">
              <span>
                Delete all measured time, names, fees and contact details on this computer? This
                can’t be undone.{' '}
                {report?.practiceRole === 'owner' && (
                  <>
                    This does not close your practice. Close it in{' '}
                    <a href={pageUrl('settings')}>Settings</a> first, or nobody can.
                  </>
                )}
                {report?.practiceRole === 'member' &&
                  'Time already added stays in the practice total.'}
              </span>
              <button type="button" className="small-button" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="small-button dark"
                style={{ background: 'var(--red)' }}
                onClick={deleteAll}
              >
                Delete everything
              </button>
            </span>
          ) : (
            <button type="button" className="link danger" onClick={() => setConfirming(true)}>
              Delete all data
            </button>
          )}
        </div>
      </footer>
      <SiteFooter
        note={
          report?.practiceRole
            ? 'measured on this computer; client time is shared with your practice'
            : report
              ? 'measured and kept on this computer'
              : 'measured on this computer'
        }
      />
      <RequestSheet
        request={sheet}
        db={db}
        onClose={() => setSheet(null)}
        onSent={(r) => {
          if (r.source === 'review-invite' || r.kind === 'review') {
            updateVisit((v) => ({ ...v, state: reviewRequested(v.state) }));
          }
        }}
      />
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Dashboard />
    </StrictMode>,
  );
}
