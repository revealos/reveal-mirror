import '../../lib/fonts.css';
import '../../lib/theme.css';
import '../dashboard/dashboard.css';
import '../../lib/pages.css';
import './clients.css';
import { livePlan } from '@mirror/core';
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { dropSentaAccess } from '../../lib/apps.ts';
import { guessRoles, savedRoles, withMapping } from '../../lib/clients/columns.ts';
import { type FileConnector, SENTA, SODIUM } from '../../lib/clients/connectors.ts';
import {
  type Applied,
  applyImport,
  type Choice,
  type ImportPlan,
  importSources,
  NotOwnerError,
  planImport,
  removeImport,
  StaleError,
  savedMappings,
  saveMappings,
  serviceChoices,
} from '../../lib/clients/directory.ts';
import { type Found, type ImportSource, isLive } from '../../lib/clients/found.ts';
import {
  forgetEverywhere,
  forgetKey,
  giveUpAccess,
  keepKey,
  keptKey,
} from '../../lib/clients/key.ts';
import type { ReadOptions } from '../../lib/clients/read.ts';
import { sentaPractice, sentaRoles } from '../../lib/clients/senta.ts';
import type { ServiceChoices } from '../../lib/clients/services.ts';
import type { Sheet } from '../../lib/clients/sheet.ts';
import { clientTemplate, serviceTemplate } from '../../lib/clients/templates.ts';
import { count } from '../../lib/clients/words.ts';
import { allFacts, monthKeyOf, practiceZone } from '../../lib/db.ts';
import { download } from '../../lib/download.ts';
import { pageUrl } from '../../lib/links.ts';
import { PageHeader, SiteFooter } from '../../lib/PageChrome.tsx';
import { practiceRole } from '../../lib/practice.ts';
import { type ServiceName, servicesIn } from '../../lib/profit.ts';
import { useDb } from '../../lib/useDb.ts';
import { Columns, type SheetChoice } from './Columns.tsx';
import { Connect, type Connected } from './Connect.tsx';
import { Files } from './Files.tsx';
import { Review } from './Review.tsx';
import { Senta, type SentaRead } from './Senta.tsx';
import { Sources, Start, sourceName } from './Start.tsx';

interface FromFile {
  from: FileConnector;
  software: string | null;
  again: ImportSource | null;
}

type Step =
  | { at: 'start' }
  | { at: 'sodium'; again: ImportSource | null }
  /** `start` is what was given before, when coming back from the columns. It is never stored. */
  | { at: 'senta'; again: ImportSource | null; start?: SentaRead }
  | ({ at: 'files' } & FromFile)
  | ({
      at: 'columns';
      sheets: SheetChoice[];
      list: ImportSource | 'new';
      senta?: SentaRead;
    } & FromFile)
  | {
      at: 'review';
      plan: ImportPlan;
      said: ServiceChoices;
      services: ServiceName[];
      sheets: SheetChoice[];
      live: Connected | null;
      /** What was read, to work it out again if something changes before it is confirmed. */
      found: Found;
      software: string | null;
      turn: number;
    }
  | { at: 'done'; done: Applied; ended: boolean };

/** Reads the sheets with the saved mapping where there is one. */
const chosen = (sheet: Sheet, saved: Parameters<typeof savedRoles>[1]): SheetChoice => {
  const roles = savedRoles(sheet, saved);
  return {
    id: crypto.randomUUID(),
    sheet,
    roles: roles ?? guessRoles(sheet),
    use: true,
    remembered: roles !== null,
  };
};

function Clients() {
  const db = useDb();
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [role, setRole] = useState<Awaited<ReturnType<typeof practiceRole>> | undefined>();
  const [sources, setSources] = useState<ImportSource[]>([]);
  const [connected, setConnected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [vat, setVat] = useState<ReadOptions['vat']>('unknown');
  const [zeroIsFee, setZeroIsFee] = useState(false);
  const main = useRef<HTMLElement>(null);

  const refresh = useCallback(async () => {
    const d = await db();
    const all = await importSources(d);
    const keys = await Promise.all(
      all.map(async (s) => (isLive(s) && (await keptKey(d, s.id)) ? [s.id] : [])),
    );
    const live = all.filter((s) => s.source === 'sodium');
    const site = { origins: [SODIUM.origin] };
    const allowed = await browser.permissions.contains(site).catch(() => false);
    // Nothing was brought in with it, so there is nothing to keep it for.
    if (allowed && live.length === 0) await browser.permissions.remove(site).catch(() => false);
    await dropSentaAccess();
    setRole(await practiceRole(d));
    setSources(all);
    // The browser's permission can outlast every key, and is given up in the same way.
    const held = keys.flat();
    const none = !live.some((s) => held.includes(s.id));
    setConnected(new Set(allowed && none ? [...held, ...live.map((s) => s.id)] : held));
  }, [db]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const go = (next: Step) => {
    setError('');
    if (next.at !== 'start') setNotice('');
    setStep(next);
  };
  // A new step starts at its top, and says so to someone who cannot see the page change.
  useEffect(() => {
    if (step.at === 'start') return;
    window.scrollTo(0, 0);
    const heading = main.current?.querySelector('h1');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
  }, [step.at]);

  /** Shows what a reading would change. Nothing is stored by it. */
  const review = async (
    found: Found,
    software: string | null,
    sheets: SheetChoice[],
    live: Connected | null,
  ): Promise<boolean> => {
    try {
      const d = await db();
      const now = Date.now();
      const month = monthKeyOf(now, await practiceZone(d));
      const plan = await planImport(d, found, software, month, now);
      if (plan.rows.length === 0 && plan.gone.length === 0) {
        setError(
          live
            ? found.source === 'senta'
              ? 'No clients were found in this list. Check which column has the client’s name.'
              : 'Sodium has no active clients that this key can see.'
            : 'No clients were found. Check which column has the client’s name.',
        );
        return false;
      }
      const said = await serviceChoices(d);
      const services = servicesIn(livePlan(await allFacts(d)));
      go({ at: 'review', plan, said, services, sheets, live, found, software, turn: now });
      return true;
    } catch (e) {
      if (!(e instanceof NotOwnerError)) console.error('Mirror:', e);
      setError(
        e instanceof NotOwnerError
          ? 'Only the owner of the practice can bring in clients and fees.'
          : 'This could not be read. Nothing was changed.',
      );
      return false;
    }
  };

  const confirm = async (
    at: Extract<Step, { at: 'review' }>,
    choices: ReadonlyMap<string, Choice>,
    said: ServiceChoices,
    endFees: boolean,
  ) => {
    setBusy(true);
    setError('');
    let done: Applied;
    try {
      done = await applyImport(await db(), at.plan, choices, said, { endFees });
    } catch (e) {
      if (e instanceof StaleError) {
        if (await review(at.found, at.software, at.sheets, at.live))
          setNotice('Something changed in Mirror while this was open. Check it again below.');
      } else {
        console.error('Mirror:', e);
        setError('This could not be saved, and nothing was changed. Try again.');
      }
      setBusy(false);
      return;
    }
    // The clients are stored. What follows only makes the next time easier.
    try {
      const d = await db();
      const used = at.sheets.filter((s) => s.use);
      if (used.length > 0) {
        let saved = await savedMappings(d);
        for (const s of used) saved = withMapping(saved, s.sheet, [...s.roles]);
        await saveMappings(d, saved);
      }
      if (at.live) await keepKey(d, at.plan.source.id, at.live.key, at.live.keep);
      await refresh();
      go({ at: 'done', done, ended: endFees });
    } catch (e) {
      console.error('Mirror:', e);
      go({ at: 'done', done, ended: endFees });
      setError(
        'Your clients are saved. Mirror could not remember how they were read, so it will ask again next time.',
      );
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    go({ at: 'start' });
    refresh();
  };

  const onDisconnect = async (s: ImportSource) => {
    const d = await db();
    const also = await forgetEverywhere(d, s.id);
    await giveUpAccess(d, s, sources);
    await refresh();
    const others = sources.filter((o) => also.includes(o.id)).map(sourceName);
    setNotice(
      `Disconnected. Mirror no longer has the key${
        others.length ? `, which was also the one for ${others.join(' and ')}` : ''
      }. To end it for good, ${
        s.source === 'senta'
          ? 'deactivate the integration in Senta under Settings, Users'
          : 'delete it in Sodium under API Keys'
      }. The clients you brought in stay.`,
    );
  };
  const onRemove = async (s: ImportSource) => {
    const d = await db();
    if (isLive(s)) {
      await forgetKey(d, s.id);
      await giveUpAccess(d, s, sources);
    }
    const { clients, kept } = await removeImport(d, s.id);
    setNotice(
      `Removed what ${sourceName(s)} brought in: ${count(clients, 'client')}${
        kept > 0 ? `. ${count(kept, 'client')} stayed, because you have used them since` : ''
      }.`,
    );
    await refresh();
  };

  const body = () => {
    if (role === undefined) return null;
    if (role === 'member')
      return (
        <>
          <section className="card setting">
            <h1 className="page-title">Bring in your clients</h1>
            <p>
              Only the owner of your practice can bring in clients and what they pay.
              {sources.length > 0 && ' You can still take away what you brought in before.'}
            </p>
          </section>
          <Sources
            sources={sources}
            connected={connected}
            onDisconnect={onDisconnect}
            onRemove={onRemove}
          />
        </>
      );
    switch (step.at) {
      case 'start':
        return (
          <Start
            sources={sources}
            connected={connected}
            inPractice={role === 'owner'}
            onSodium={(again) => go({ at: 'sodium', again })}
            onSenta={(again) => go({ at: 'senta', again })}
            onFile={(from, software, again) => go({ at: 'files', from, software, again })}
            onTemplate={async (which) => {
              const d = await db();
              if (which === 'services') download('mirror-services.csv', serviceTemplate());
              else {
                const month = monthKeyOf(Date.now(), await practiceZone(d));
                download('mirror-clients.csv', await clientTemplate(d, month));
              }
            }}
            onDisconnect={onDisconnect}
            onRemove={onRemove}
          />
        );
      case 'sodium':
        return (
          <Connect
            db={db}
            again={step.again}
            onBack={start}
            onRead={(c) => review(c.found, null, [], c)}
          />
        );
      case 'senta':
        return (
          <Senta
            db={db}
            again={step.again}
            start={step.start}
            sources={sources}
            onBack={start}
            onRead={async (read, known) => {
              // A list brought in before is read as it was then, however it was opened.
              setVat(known?.read?.vat ?? 'unknown');
              setZeroIsFee(known?.read?.zeroIsFee ?? false);
              const one = chosen(read.sheet, await savedMappings(await db()));
              go({
                at: 'columns',
                from: SENTA,
                software: 'senta',
                again: step.again,
                list: known ?? 'new',
                senta: read,
                sheets: [one.remembered ? one : { ...one, roles: sentaRoles(read.sheet) }],
              });
            }}
          />
        );
      case 'files': {
        const { from, software, again } = step;
        return (
          <Files
            from={from}
            software={software}
            again={again}
            earlier={sources.filter((s) => s.source === from.id && s.software === software)}
            onBack={start}
            onSheets={async (sheets, list) => {
              // The same list is read as it was before. Nothing is known of the prices in a new one.
              const before = list === 'new' ? undefined : list.read;
              setVat(before?.vat ?? 'unknown');
              setZeroIsFee(before?.zeroIsFee ?? false);
              const saved = await savedMappings(await db());
              go({
                at: 'columns',
                from,
                software,
                again,
                list,
                sheets: sheets.map((s) => chosen(s, saved)),
              });
            }}
          />
        );
      }
      case 'columns':
        return (
          <Columns
            sheets={step.sheets}
            live={step.from.can.how === 'live'}
            vat={vat}
            zeroIsFee={zeroIsFee}
            onVat={setVat}
            onZero={setZeroIsFee}
            onChange={(sheets) => setStep({ ...step, sheets })}
            onBack={() =>
              step.senta
                ? go({ at: 'senta', again: step.again, start: step.senta })
                : go({ at: 'files', from: step.from, software: step.software, again: step.again })
            }
            onNext={() => {
              const used = step.sheets.filter((s) => s.use);
              const found = step.from.read(used, { source: step.from.id, vat, zeroIsFee });
              if (step.senta) {
                const { list, key, keep } = step.senta;
                const all = { ...found, practice: sentaPractice(list) };
                review(all, step.software, step.sheets, { found: all, key, keep });
                return;
              }
              // The first list from a place has no name of its own. A second one is told apart.
              const first = !sources.some(
                (s) => s.source === step.from.id && s.software === step.software,
              );
              const practice =
                step.list !== 'new'
                  ? step.list.practice
                  : first
                    ? null
                    : { id: crypto.randomUUID(), name: used[0]?.sheet.name ?? 'another list' };
              review({ ...found, practice }, step.software, step.sheets, null);
            }}
          />
        );
      case 'review':
        return (
          <Review
            key={step.turn}
            plan={step.plan}
            services={step.services}
            firstSaid={step.said}
            busy={busy}
            onBack={start}
            onConfirm={(choices, said, endFees) => confirm(step, choices, said, endFees)}
          />
        );
      case 'done': {
        const { done } = step;
        return (
          <>
            <h1 className="page-title">Your clients are in</h1>
            <section className="card setting">
              <span>
                {count(done.clients, 'client')} matched or added, {done.created} of them new to
                Mirror. {count(done.fees, 'fee')} set{step.ended ? ' or ended' : ''}.
                {done.left > 0 && ` ${count(done.left, 'client')} left out.`}
              </span>
              <span className="hint">
                A client you brought in shows earnings once time has been measured for it. The first
                time you open its records, give it the same name in Mirror, and its time and fee
                come together. Companies House pages are matched for you by company number.
              </span>
              <div className="actions">
                <a className="button" href={pageUrl('dashboard')}>
                  Open the dashboard
                </a>
                <button type="button" className="button quiet-button" onClick={start}>
                  Bring in more
                </button>
              </div>
            </section>
          </>
        );
      }
    }
  };

  return (
    <div className="page narrow clients">
      <PageHeader />
      <main ref={main}>
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="notice bad" role="alert">
            {error}
          </p>
        )}
        {body()}
      </main>
      <SiteFooter />
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Clients />
    </StrictMode>,
  );
}
