import type { FamilyId, Remembered, WorkflowId } from '@mirror/core';
import { zoneFormat } from '@mirror/core';
import { useEffect, useState } from 'react';
import { addFact, type MirrorDB, placeItem } from '../../lib/db.ts';
import { answerFact, giveTask, setFillsIn, takeBack, takeBackTasks } from '../../lib/fill.ts';
import { familyName, type Pages, readPages, whyTask } from '../../lib/learn.ts';
import type { CheckItem, ClientName, FilledItem, NoTaskItem, Report } from '../../lib/report.ts';
import { formatDuration, PROVIDER_LABELS, WORKFLOW_LABELS } from '../../lib/summary.ts';
import { useDb } from '../../lib/useDb.ts';

const CHECKS_SHOWN = 4;

type Change = (work: (db: MirrorDB) => Promise<unknown>) => Promise<unknown>;

const clientOption = (c: ClientName) => (c.label ? `${c.name} · ${c.label}` : c.name);
const appName = (item: { provider: string }) => PROVIDER_LABELS[item.provider] ?? item.provider;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function ClientSelect({
  label,
  value,
  clients,
  empty,
  onChange,
}: {
  label: string;
  value: string;
  clients: ClientName[];
  empty?: string;
  onChange: (orgKey: string) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty && <option value="">{empty}</option>}
      {clients.map((c) => (
        <option key={c.orgKey} value={c.orgKey}>
          {clientOption(c)}
        </option>
      ))}
    </select>
  );
}

function CheckRow({
  item,
  report,
  choice,
  onChoice,
  change,
}: {
  item: CheckItem;
  report: Report;
  choice: string;
  onChoice: (orgKey: string) => void;
  change: Change;
}) {
  return (
    <li>
      <div className="check-text">
        <div className="check-head">
          <span className="check-time">{formatDuration(item.ms)}</span>
          <span className="check-when">
            {appName(item)} ·{' '}
            {zoneFormat(report.zone, { day: 'numeric', month: 'short' }).format(item.start)}
          </span>
        </div>
        <div className="check-why">{item.why ?? 'The page didn’t show the organisation.'}</div>
      </div>
      <div className="check-actions">
        <button
          type="button"
          className="small-button"
          onClick={() => change((db) => takeBack(db, item, Date.now()))}
        >
          Leave unplaced
        </button>
        <ClientSelect
          label="Client to place this time with"
          value={choice}
          clients={report.allClients}
          empty="Choose a client"
          onChange={onChoice}
        />
        <button
          type="button"
          className="small-button dark"
          disabled={!choice}
          onClick={() => change((db) => placeItem(db, item, choice, Date.now()))}
        >
          Assign
        </button>
      </div>
    </li>
  );
}

/** Offers to use an answer again for one kind of page. */
export function RememberChoice({
  pages,
  fills,
  checked,
  onChange,
}: {
  /** "Xero’s files pages". */
  pages: string;
  /** The person asked Mirror to fill in what it is sure of. */
  fills: boolean;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Remember this for similar pages.{' '}
        <span className="hint">
          From now on Mirror {fills ? 'fills in' : 'suggests'} the same for time on {pages}. You can
          undo it in Settings.
        </span>
      </span>
    </label>
  );
}

/** Why a task is suggested, or why Mirror asks, where it rests on something remembered. */
export function RuleReason({ rule }: { rule: Remembered | null | undefined }) {
  if (!rule) return null;
  return (
    <span className="hint" style={{ display: 'block' }}>
      {whyTask(rule)}
    </span>
  );
}

/** Time whose pages did not say the task: one answer for each application. */
function NoTask({ report, change }: { report: Report; change: Change }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [remembered, setRemembered] = useState<Record<string, boolean>>({});
  const [pages, setPages] = useState<Pages | null>(null);
  const db = useDb();
  const items = report.noTask;
  // Read only when someone opens this, so that the dashboard itself never waits for it.
  useEffect(() => {
    if (!open) return;
    let current = true;
    (async () => {
      const read = await readPages(await db(), report.from, report.to);
      if (current) setPages(read);
    })();
    return () => {
      current = false;
    };
  }, [open, db, report]);
  if (items.length === 0) return null;
  const seen = new Map(items.map((i) => [i.provider, pages?.behind(i.cells)]));
  const pagesOf = (i: NoTaskItem) => seen.get(i.provider);
  /** What was remembered about these pages speaks before what is usual in the application. */
  const suggested = (i: NoTaskItem) => {
    const behind = pagesOf(i);
    if (behind?.declined) return '';
    const rule = behind?.rule;
    return (rule ? (rule.asks ? null : rule.to) : i.suggestion) ?? '';
  };
  const taskOf = (i: NoTaskItem) => chosen[i.provider] ?? suggested(i);
  const picks = items.filter((i) => taskOf(i));
  /** All on one kind of page, and not what is remembered of it already. */
  const canRemember = (i: NoTaskItem) => {
    const [task, of] = [taskOf(i), pagesOf(i)];
    const known = of?.rule && !of.rule.asks && of.rule.to === task;
    return Boolean(of?.family && task in WORKFLOW_LABELS && !known);
  };
  const ms = items.reduce((s, i) => s + i.ms, 0);
  return (
    <div className="fill-part">
      <p className="cost-sources">
        {formatDuration(ms)} has a client but no task.{' '}
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Say what it was'}
        </button>
      </p>
      {open && (
        <>
          <ul className="service-list">
            {items.map((i) => (
              <li key={i.provider}>
                <span>
                  <strong>{appName(i)}</strong> · {formatDuration(i.ms)} ·{' '}
                  {plural(i.clients, 'client')}
                  <RuleReason rule={pagesOf(i)?.rule} />
                </span>
                <select
                  aria-label={`Task for time in ${appName(i)}`}
                  value={taskOf(i)}
                  onChange={(e) => setChosen({ ...chosen, [i.provider]: e.target.value })}
                >
                  <option value="">Leave it</option>
                  {Object.entries(WORKFLOW_LABELS).flatMap(([id, label]) =>
                    id === 'other'
                      ? []
                      : [
                          <option key={id} value={id}>
                            {label}
                            {suggested(i) === id ? ' (as before)' : ''}
                          </option>,
                        ],
                  )}
                  {pagesOf(i)?.family && (
                    <>
                      <option value="unsure">I’m not sure</option>
                      <option value="unsupported">None of these</option>
                    </>
                  )}
                </select>
                {canRemember(i) && (
                  <RememberChoice
                    pages={familyName(pagesOf(i)?.family as FamilyId)}
                    fills={report.filling.on}
                    checked={remembered[i.provider] ?? false}
                    onChange={(on) => setRemembered({ ...remembered, [i.provider]: on })}
                  />
                )}
              </li>
            ))}
          </ul>
          <div className="split-actions">
            <button
              type="button"
              className="small-button dark"
              disabled={picks.length === 0}
              onClick={async () => {
                await change(async (db) => {
                  for (const i of picks) {
                    const [task, family] = [taskOf(i), pagesOf(i)?.family ?? null];
                    if (task === 'unsure' || task === 'unsupported') {
                      if (family) await addFact(db, answerFact(family, 'other', task, Date.now()));
                      continue;
                    }
                    const keep = canRemember(i) && remembered[i.provider] ? family : null;
                    // A task they did not choose themselves is not given to time they were asked
                    // about before.
                    const cells =
                      chosen[i.provider] === undefined ? (pagesOf(i)?.fresh ?? i.cells) : i.cells;
                    await giveTask(db, cells, task as WorkflowId, Date.now(), keep);
                  }
                });
                setChosen({});
                setRemembered({});
                setOpen(false);
              }}
            >
              Save {picks.length || ''}
            </button>
            <span className="cost-sources">
              Mirror suggests the same next time. The Week page can undo each day.
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/** What Mirror filled in, each open to change, and the offer to fill in. */
function Filled({ report, change }: { report: Report; change: Change }) {
  const [open, setOpen] = useState(false);
  const { on, record, ready, ms, items, tasks } = report.filling;
  const day = (i: FilledItem) =>
    zoneFormat(report.zone, { day: 'numeric', month: 'short' }).format(i.start);
  const any = items.length > 0 || tasks.length > 0;
  if (!on && !any && !ready) return null;
  return (
    <div className="fill-part">
      {!on && ready && (
        <p className="cost-sources">
          Mirror’s last {record.tried} suggestions matched your answer {record.right} times. It can
          fill in the ones it is sure of.{' '}
          <button
            type="button"
            className="link"
            onClick={() => change((db) => setFillsIn(db, true))}
          >
            Fill in for me
          </button>
        </p>
      )}
      {(on || any) && (
        <p className="cost-sources">
          {any
            ? `Mirror filled in ${formatDuration(ms)} from your earlier answers. `
            : 'Mirror fills in what your earlier answers make sure. Nothing yet this month. '}
          {any && (
            <button
              type="button"
              className="link"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? 'Close' : 'Check it'}
            </button>
          )}{' '}
          {on && (
            <button
              type="button"
              className="link"
              onClick={() => change((db) => setFillsIn(db, false))}
            >
              Stop filling in
            </button>
          )}
        </p>
      )}
      {open && any && (
        <ul className="service-list">
          {items.map((i) => (
            <li key={i.id}>
              <span>
                <strong>{formatDuration(i.ms)}</strong> · {appName(i)} · {day(i)}
              </span>
              <ClientSelect
                label={`Client for ${formatDuration(i.ms)} in ${appName(i)} on ${day(i)}`}
                value={i.client.orgKey}
                clients={report.allClients}
                onChange={(orgKey) => change((db) => placeItem(db, i, orgKey, Date.now()))}
              />
              <button
                type="button"
                className="link"
                onClick={() => change((db) => takeBack(db, i, Date.now()))}
              >
                Leave unplaced
              </button>
            </li>
          ))}
          {tasks.map((t) => (
            <li key={`${t.provider}|${t.workflow}`}>
              <span>
                <strong>{appName(t)}</strong> · {plural(t.days, 'day')} ·{' '}
                {WORKFLOW_LABELS[t.workflow] ?? t.workflow}
              </span>
              <button
                type="button"
                className="link"
                onClick={() => change((db) => takeBackTasks(db, t.ids))}
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Time that needs a client or a task. Mirror's guess is chosen already, so most of it takes one
 * press, and each answer makes the next guess better.
 */
export function Checks({ report, change }: { report: Report; change: Change }) {
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const items = all ? report.checks : report.checks.slice(0, CHECKS_SHOWN);
  const choiceOf = (i: CheckItem) => chosen[i.id] ?? i.suggestion?.orgKey ?? '';
  const ready = items.filter((i) => choiceOf(i));
  // Time in the total above that is not in the list, so that the two always add up.
  const unlisted = report.toCheckMs - report.checks.reduce((ms, item) => ms + item.ms, 0);
  return (
    <section className="card panel" style={{ paddingBottom: 10 }}>
      <div className="panel-head">
        <h2>To check</h2>
        <span className="meta">
          {report.filling.on
            ? 'filled in when sure, as you asked'
            : 'never given to a client unless you say'}
        </span>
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
            : report.filling.on
              ? 'Nothing to check. Time Mirror isn’t sure about waits here for you.'
              : 'Nothing to check. When a page doesn’t show which client it belongs to, the time waits here for you instead of being guessed.'}
        </p>
      ) : (
        <ul className="checks">
          {items.map((item) => (
            <CheckRow
              key={item.id}
              item={item}
              report={report}
              choice={choiceOf(item)}
              onChoice={(orgKey) => setChosen({ ...chosen, [item.id]: orgKey })}
              change={change}
            />
          ))}
        </ul>
      )}
      {ready.length > 1 && (
        <div className="split-actions place-all">
          <button
            type="button"
            className="small-button dark"
            onClick={() =>
              change(async (db) => {
                const now = Date.now();
                // A moment apart, so that each is an answer of its own.
                for (const [k, i] of ready.entries())
                  await placeItem(db, i, choiceOf(i), now - ready.length + k);
              })
            }
          >
            Place these {ready.length} as shown
          </button>
        </div>
      )}
      {items.length > 0 && unlisted >= 1_000 && (
        <p className="empty" style={{ marginBottom: 14 }}>
          {formatDuration(unlisted)} more is in stretches under a minute, or time you left unplaced.
        </p>
      )}
      <NoTask report={report} change={change} />
      <Filled report={report} change={change} />
    </section>
  );
}
