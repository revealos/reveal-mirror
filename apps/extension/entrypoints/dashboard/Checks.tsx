import type { Activity, FamilyId, Remembered, WorkflowId } from '@mirror/core';
import { zoneFormat } from '@mirror/core';
import { useEffect, useRef, useState } from 'react';
import { NAMED_ACTIVITY_LABELS } from '../../lib/activities.ts';
import { ADD_CLIENT, choiceName, inChoiceOrder } from '../../lib/choices.ts';
import { clientNamed, forgetNamed } from '../../lib/clients/directory.ts';
import {
  addFact,
  dismiss,
  type MirrorDB,
  placeItem,
  restore,
  unplace,
  withdraw,
} from '../../lib/db.ts';
import { addElsewhere, type Elsewhere } from '../../lib/elsewhere.ts';
import { answerFact, giveTask, setFillsIn, takeBack, takeBackTasks } from '../../lib/fill.ts';
import { familyName, type Pages, readPages, whyTask } from '../../lib/learn.ts';
import type { CheckItem, ClientName, FilledItem, NoTaskItem, Report } from '../../lib/report.ts';
import {
  formatDuration,
  minutes,
  PROVIDER_LABELS,
  TASK_CHOICES,
  WORKFLOW_LABELS,
} from '../../lib/summary.ts';
import { useDb } from '../../lib/useDb.ts';

const CHECKS_SHOWN = 4;

type Change = (work: (db: MirrorDB) => Promise<unknown>) => Promise<unknown>;

const appName = (item: { provider: string }) => PROVIDER_LABELS[item.provider] ?? item.provider;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function ClientSelect({
  label,
  value,
  clients,
  empty,
  none,
  add = false,
  onChange,
}: {
  label: string;
  value: string;
  clients: ClientName[];
  empty?: string;
  /** Offers to say that it was for no client, in these words. */
  none?: string;
  /** Offers to add one that is not in the list. */
  add?: boolean;
  onChange: (orgKey: string) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {none !== undefined && <option value={NO_CLIENT}>{none}</option>}
      {inChoiceOrder(clients).map((c) => (
        <option key={c.orgKey} value={c.orgKey}>
          {choiceName(c)}
        </option>
      ))}
      {add && <option value={ADD_CLIENT}>Add a client…</option>}
    </select>
  );
}

/** Chosen when the time was for no client. */
const NO_CLIENT = 'none';

/** Who some time was for: a client from the list, or the name of one to add. */
interface Who {
  orgKey: string;
  name: string;
}

/** A client to choose or, where Mirror does not have them yet, to add by name. */
function WhoSelect({
  label,
  who,
  clients,
  none,
  onWho,
}: {
  label: string;
  who: Who;
  clients: ClientName[];
  none?: string;
  onWho: (who: Who) => void;
}) {
  return (
    <>
      <ClientSelect
        label={label}
        value={who.orgKey}
        clients={clients}
        empty="Choose a client"
        {...(none ? { none } : {})}
        add
        onChange={(orgKey) => onWho({ ...who, orgKey })}
      />
      {who.orgKey === ADD_CLIENT && (
        <input
          aria-label="Name of the client to add"
          placeholder="Client name"
          autoComplete="off"
          spellCheck={false}
          maxLength={120}
          value={who.name}
          onChange={(e) => onWho({ ...who, name: e.target.value })}
        />
      )}
    </>
  );
}

const isSaid = (who: Who) =>
  who.orgKey === ADD_CLIENT ? who.name.trim() !== '' : who.orgKey !== '';

/** The client's key, once one that was only named is added. Notes in `added` that it was. */
const keyOf = async (db: MirrorDB, who: Who, added: string[]): Promise<string | null> => {
  if (who.orgKey !== ADD_CLIENT) return who.orgKey === NO_CLIENT ? null : who.orgKey || null;
  const named = await clientNamed(db, who.name);
  if (named?.added) added.push(named.client.orgKey);
  return named?.client.orgKey ?? null;
};

/** Undoes an answer, and then the clients added for it that nothing else is about. */
const withNames =
  (undo: Done['undo'], added: readonly string[]): Done['undo'] =>
  async (db) => {
    await undo(db);
    for (const orgKey of added) await forgetNamed(db, orgKey);
  };

/** Does one thing at a time: a second press while the first is being kept does nothing. */
type Once = (work: () => Promise<void>) => Promise<void>;

/** What the person did last here, so that they can take it back. */
interface Done {
  text: string;
  undo: (db: MirrorDB) => Promise<unknown>;
}

/** Client and task for one item, as they stand: what the person chose, or what Mirror suggests. */
interface Answer {
  who: Who;
  /** Empty when the pages gave several tasks and each is to stay as it is. */
  task: string;
}

function CheckRow({
  item,
  report,
  answer,
  onAnswer,
  onSave,
  onLeave,
}: {
  item: CheckItem;
  report: Report;
  answer: Answer;
  onAnswer: (answer: Partial<Answer>) => void;
  onSave: () => void;
  onLeave: () => void;
}) {
  const when = zoneFormat(report.zone, { day: 'numeric', month: 'short' }).format(item.start);
  const about = `${formatDuration(item.ms)} in ${appName(item)} on ${when}`;
  return (
    <li>
      <div className="check-text">
        <div className="check-head">
          <span className="check-time">{formatDuration(item.ms)}</span>
          <span className="check-when">
            {appName(item)} · {when}
          </span>
        </div>
        <div className="check-why">{item.why ?? 'The page didn’t show the client.'}</div>
      </div>
      <form
        className="check-actions"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <WhoSelect
          label={`Client for ${about}`}
          who={answer.who}
          clients={report.allClients}
          onWho={(who) => onAnswer({ who })}
        />
        <select
          aria-label={`Task for ${about}`}
          value={answer.task}
          onChange={(e) => onAnswer({ task: e.target.value })}
        >
          {item.tasks.length > 1 && <option value="">Tasks as measured</option>}
          {TASK_CHOICES.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" className="small-button dark" disabled={!isSaid(answer.who)}>
          Save
        </button>
        <button type="button" className="link" onClick={onLeave}>
          Leave out
        </button>
      </form>
    </li>
  );
}

/** One day's time outside the allowed applications, to be added as work or left out. */
function ElsewhereRow({
  item,
  report,
  change,
  once,
  onDone,
}: {
  item: Elsewhere;
  report: Report;
  change: Change;
  once: Once;
  onDone: (done: Done) => void;
}) {
  const [who, setWho] = useState<Who>({ orgKey: '', name: '' });
  const [activity, setActivity] = useState('');
  // Null until they change it, so that it follows a day that is still going on.
  const [typed, setTyped] = useState<string | null>(null);
  const day = zoneFormat(report.zone, { weekday: 'short', day: 'numeric', month: 'short' });
  const clock = zoneFormat(report.zone, { hour: '2-digit', minute: '2-digit', hour12: false });
  const most = Math.round(item.ms / 60_000);
  const length = typed ?? String(most);
  const mins = Math.round(Number(length));
  const about = `${minutes(item.ms)} on ${day.format(item.day)}`;
  return (
    <li>
      <div className="check-text">
        <div className="check-head">
          <span className="check-time">{minutes(item.ms)}</span>
          <span className="check-when">{day.format(item.day)}</span>
        </div>
        <div className="check-why">
          Between {clock.format(item.spans[0]?.start ?? item.day)} and {clock.format(item.end)}
        </div>
      </div>
      <form
        className="check-actions"
        onSubmit={(e) => {
          e.preventDefault();
          once(async () => {
            let id = '';
            const added: string[] = [];
            await change(async (db) => {
              const orgKey = await keyOf(db, who, added);
              const work = { orgKey, activity: activity as Activity, ms: mins * 60_000 };
              id = await addElsewhere(db, item, work, Date.now());
            });
            onDone({
              text: `Added ${minutes(mins * 60_000)}.`,
              undo: withNames((db) => withdraw(db, [id]), added),
            });
          });
        }}
      >
        <label className="check-minutes">
          <input
            type="number"
            aria-label={`Minutes to add of ${about}`}
            min={1}
            max={most}
            required
            value={length}
            onChange={(e) => setTyped(e.target.value)}
          />
          min
        </label>
        <WhoSelect
          label={`Client for ${about}`}
          who={who}
          clients={report.allClients}
          none="Not for a client"
          onWho={setWho}
        />
        <select
          aria-label={`What ${about} was`}
          value={activity}
          onChange={(e) => setActivity(e.target.value)}
        >
          <option value="">What was it?</option>
          {[...TASK_CHOICES, ...Object.entries(NAMED_ACTIVITY_LABELS)].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="small-button dark"
          disabled={!(mins >= 1 && mins <= most) || !isSaid(who) || !activity}
        >
          Add
        </button>
        <button
          type="button"
          className="link"
          onClick={() =>
            once(async () => {
              let before: number | null | undefined;
              await change(async (db) => {
                before = await dismiss(db, item);
              });
              onDone({
                text: `Left out ${about}.`,
                undo: (db) => restore(db, item.id, before),
              });
            })
          }
        >
          Leave out
        </button>
      </form>
    </li>
  );
}

/** Time the computer was in use that no figure has, because Mirror was not allowed to see where. */
function ElsewhereList({
  report,
  change,
  once,
  onDone,
}: {
  report: Report;
  change: Change;
  once: Once;
  onDone: (done: Done) => void;
}) {
  const [all, setAll] = useState(false);
  const days = report.elsewhere;
  if (days.length === 0) return null;
  const ms = days.reduce((s, d) => s + d.ms, 0);
  return (
    <div className="fill-part elsewhere-part">
      <h3>Active outside your applications</h3>
      <p className="cost-sources">
        You were active for {minutes(ms)} more{days.length > 1 ? ` on ${days.length} days` : ''},
        outside the applications you allowed. It is in none of your figures. Mirror can’t see what
        it was. Add what was work, or{' '}
        <a className="link" href={browser.runtime.getURL('/welcome.html')}>
          allow another application
        </a>
        .
      </p>
      <ul className="checks">
        {(all ? days : days.slice(0, 1)).map((d) => (
          <ElsewhereRow
            key={d.id}
            item={d}
            report={report}
            change={change}
            once={once}
            onDone={onDone}
          />
        ))}
      </ul>
      {days.length > 1 && (
        <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Fewer days' : `All ${days.length} days`}
        </button>
      )}
    </div>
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
  const [chosen, setChosen] = useState<Record<string, Partial<Answer>>>({});
  const [done, setDone] = useState<Done | null>(null);
  const busy = useRef(false);
  const once: Once = async (work) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await work();
    } finally {
      busy.current = false;
    }
  };
  const items = all ? report.checks : report.checks.slice(0, CHECKS_SHOWN);
  const answerOf = (i: CheckItem): Answer => {
    const said = chosen[i.id];
    const who = said?.who ?? { orgKey: i.suggestion?.orgKey ?? '', name: '' };
    const known = who.orgKey === ADD_CLIENT ? null : who.orgKey || null;
    const measured = i.tasks.length > 1 ? '' : (i.tasks[0] ?? '');
    return { who, task: said?.task ?? i.taskFor(known) ?? measured };
  };
  const ready = items.filter((i) => isSaid(answerOf(i).who));
  /** Keeps the answers shown for these items, each as an answer of its own. */
  const save = async (list: readonly CheckItem[]) => {
    const keys: number[] = [];
    const added: string[] = [];
    await change(async (db) => {
      const now = Date.now();
      for (const [k, i] of list.entries()) {
        const { who, task } = answerOf(i);
        const orgKey = await keyOf(db, who, added);
        if (orgKey)
          keys.push(
            ...(await placeItem(
              db,
              i,
              orgKey,
              now - list.length + k,
              (task as WorkflowId) || undefined,
            )),
          );
      }
    });
    const ms = list.reduce((s, i) => s + i.ms, 0);
    setDone({
      text: `Saved ${formatDuration(ms)}.`,
      undo: withNames((db) => unplace(db, keys), added),
    });
  };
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
      {done && (
        <p className="cost-sources done-line" role="status">
          {done.text}{' '}
          <button
            type="button"
            className="link"
            onClick={() =>
              once(async () => {
                await change(done.undo);
                setDone(null);
              })
            }
          >
            Undo
          </button>
        </p>
      )}
      {items.length === 0 ? (
        <p className="empty" style={{ marginBottom: 14 }}>
          {unlisted >= 1_000
            ? `Nothing to place. The ${formatDuration(unlisted)} with no client is in stretches under a minute, or time you left out.`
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
              answer={answerOf(item)}
              onAnswer={(part) =>
                setChosen((now) => ({ ...now, [item.id]: { ...now[item.id], ...part } }))
              }
              onSave={() => once(() => save([item]))}
              onLeave={() =>
                once(async () => {
                  let keys: number[] = [];
                  await change(async (db) => {
                    keys = await takeBack(db, item, Date.now());
                  });
                  setDone({
                    text: `Left out ${formatDuration(item.ms)}.`,
                    undo: async (db) => {
                      await unplace(db, keys);
                      await restore(db, item.id);
                    },
                  });
                })
              }
            />
          ))}
        </ul>
      )}
      {ready.length > 1 && (
        <div className="split-actions place-all">
          <button
            type="button"
            className="small-button dark"
            onClick={() => once(() => save(ready))}
          >
            Save these {ready.length} as shown
          </button>
        </div>
      )}
      {items.length > 0 && unlisted >= 1_000 && (
        <p className="empty" style={{ marginBottom: 14 }}>
          {formatDuration(unlisted)} more is in stretches under a minute, or time you left out.
        </p>
      )}
      <ElsewhereList report={report} change={change} once={once} onDone={setDone} />
      <NoTask report={report} change={change} />
      <Filled report={report} change={change} />
    </section>
  );
}
