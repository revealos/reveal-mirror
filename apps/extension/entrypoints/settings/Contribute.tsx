import {
  CAPTURE_TOOLS,
  CONSENT_VERSION,
  type Contribution,
  DOCUMENT_VOLUMES,
  openPeriod,
  PRACTICE_SIZES,
  type Purpose,
  periodStart,
  SERVICE_MIXES,
  type Traits,
} from '@mirror/core';
import { useCallback, useEffect, useState } from 'react';
import {
  agree,
  agreeAgain,
  leave,
  setPart,
  setPartPaused,
  type TakingPart,
  takingPart,
} from '../../lib/bench.ts';
import type { MirrorDB } from '../../lib/db.ts';
import { practiceTraits, setPracticeTraits } from '../../lib/metrics.ts';
import { practiceRole } from '../../lib/practice.ts';
import { PROVIDER_LABELS } from '../../lib/summary.ts';
import { nextToSend, type Preview, takeTurn } from '../../lib/take-part.ts';
import type { Sent } from '../../lib/taking-part.ts';
import { described, MIX_LABELS, SIZE_LABELS, VOLUME_LABELS } from '../../lib/taking-part-words.ts';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** The three parts, in the words agreed to. */
const PARTS: { id: Purpose; title: string; what: string }[] = [
  {
    id: 'peer',
    title: 'Monthly figures for the whole practice',
    what: 'Up to five, each rounded: the share of time finding invoices and chasing documents, the share on reconciliation, return visits, minutes for each client, and minutes on paperwork for each client.',
  },
  {
    id: 'outcome',
    title: 'Results of changes you measure',
    what: 'The kind of practice, the kind of change, what was measured, and how far it moved, to the nearest 5%, or why there is no result. For a change of software, which application you moved from and to.',
  },
  {
    id: 'correction',
    title: 'Counts of your answers about page suggestions',
    what: 'For a short list of known pages, how often you said Mirror’s task was right, was wrong and what the right one was, that you were not sure, or that none of the tasks fits, with how sure Mirror was and the version of its list of tasks. Only from this computer, and only counts of three or more.',
  },
];

/** Made up, and marked so where it is shown. */
const EXAMPLE: Contribution = {
  purpose: 'peer',
  period: '2027-02',
  body: {
    v: 1,
    traits: { mix: 'bookkeeping', size: '2-5', volume: 'under_500', capture: 'none' },
    values: { 'chasing_share@1': 15, 'minutes_per_client@1': 240 },
  },
};

function Choice<T extends string>({
  label,
  value,
  options,
  words,
  onChange,
  required = false,
}: {
  label: string;
  value: T | '';
  /** Once given it can be changed and not taken away. */
  required?: boolean;
  options: readonly T[];
  words: (v: T) => string;
  onChange: (v: T | undefined) => void;
}) {
  return (
    <label className="setting-row">
      <span>{label}</span>
      <select
        className="zone-select"
        value={value}
        onChange={(e) => onChange((e.target.value || undefined) as T | undefined)}
      >
        <option value="" disabled={required}>
          Choose
        </option>
        {options.map((o) => (
          <option key={o} value={o}>
            {words(o)}
          </option>
        ))}
      </select>
    </label>
  );
}

const CAPTURE = [...CAPTURE_TOOLS, 'several', 'none'] as const;
const captureWords = (c: (typeof CAPTURE)[number]) =>
  c === 'several' ? 'More than one' : c === 'none' ? 'None' : (PROVIDER_LABELS[c] ?? c);

/** What kind of practice this is, as its owner says. Used to choose which group to compare with. */
function AboutPractice({
  traits,
  takesPart,
  onChange,
}: {
  traits: Partial<Traits>;
  takesPart: boolean;
  onChange: (t: Partial<Traits>) => void;
}) {
  const set = <K extends keyof Traits>(key: K, value: Traits[K] | undefined) => {
    const { [key]: _, ...rest } = traits;
    onChange((value === undefined ? rest : { ...rest, [key]: value }) as Partial<Traits>);
  };
  return (
    <div className="about-practice">
      <Choice
        label="Mostly"
        value={traits.mix ?? ''}
        options={SERVICE_MIXES}
        words={(m) => MIX_LABELS[m]}
        required={takesPart}
        onChange={(v) => set('mix', v)}
      />
      <Choice
        label="People who do client work"
        value={traits.size ?? ''}
        options={PRACTICE_SIZES}
        words={(s) => SIZE_LABELS[s]}
        required={takesPart}
        onChange={(v) => set('size', v)}
      />
      <Choice
        label="Bills and receipts a month, if you know"
        value={traits.volume ?? ''}
        options={DOCUMENT_VOLUMES}
        words={(v) => VOLUME_LABELS[v]}
        onChange={(v) => set('volume', v)}
      />
      <Choice
        label="Application you read bills with, if you like"
        value={traits.capture ?? ''}
        options={CAPTURE}
        words={captureWords}
        onChange={(v) => set('capture', v)}
      />
    </div>
  );
}

/** One contribution in words, with exactly what is sent underneath. */
function Body({ of }: { of: Contribution }) {
  return (
    <div className="sent-body">
      <ul>
        {described(of).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <details>
        <summary>The figures as sent</summary>
        <p className="hint">
          Sent with a random code that stands for your practice, the same each time, a number that
          goes up with each request, and the version of these words you agreed to.
        </p>
        <pre>
          {JSON.stringify({ purpose: of.purpose, period: of.period, body: of.body }, null, 2)}
        </pre>
      </details>
    </div>
  );
}

/** What is agreed to. The same words are shown before agreeing and afterwards. */
function Terms() {
  return (
    <ul className="terms">
      <li>
        <strong>Why we ask.</strong> Mirror works on your computer, so it only knows your practice.
        It can’t tell you whether your figures are usual, or learn from a mistake it made somewhere
        else. If practices choose to share a few rounded figures and corrections, everyone gets
        fairer comparisons and better suggestions. It never includes client names, staff, fees or
        page contents. You can use Mirror fully without taking part.
      </li>
      <li>
        <strong>When.</strong> Once a month, between the 8th and the 15th, for the month before.
        Results of changes go only in January and July, for the half-year before. Only months that
        begin after you agree. Nothing earlier is ever sent.
      </li>
      <li>
        <strong>What for.</strong> Making Mirror better for everyone who uses it: the comparisons it
        shows, and finding pages it gets wrong. Reveal runs the service, but does not use it for its
        other products, sell it or use it for marketing, and never publishes one practice’s figures.
      </li>
      <li>
        <strong>Never sent.</strong> Names, clients, staff, fees, costs, notes, web addresses, page
        contents, or the dates and times of any work.
      </li>
      <li>
        <strong>Who can see it.</strong> Reveal gives out the invitations, so it can tell which
        practice sent what. Anyone with the service’s address can see a summary of at least 20
        practices, never one practice’s figures. That makes it very hard to tell who is in it, not
        impossible.
      </li>
      <li>
        <strong>How long.</strong> Monthly figures are kept for 120 days after the month, and
        results and counts for 400 days. A practice that sends nothing for 400 days is forgotten,
        and needs a new invitation.
      </li>
      <li>
        <strong>Stopping.</strong> Pause or stop here at any time. Stopping removes everything you
        sent. Summaries already made can’t be taken back; the ones after it leave you out. If you
        uninstall Mirror first it can’t ask for that: write to Reveal, or it goes by itself when its
        time is up.
      </li>
      <li>
        <strong>Your colleagues.</strong> Mirror asks each person in the practice. No figure made
        from their time is sent until everyone whose time is in it has agreed. A month needs three
        Mirrors, or only yours. That counts copies of Mirror, not people, so if someone uses two,
        fewer than three people can be in it. Your own answers about pages, and a change whose
        months Mirror does not have, have nobody’s time in them and do not wait.
      </li>
    </ul>
  );
}

/** Two kinds of change can go for the same half-year. */
const keyFor = (c: Pick<Contribution, 'purpose' | 'period' | 'body'>) =>
  [c.purpose, c.period, 'change' in c.body ? c.body.change : ''].join('-');

/** Whether the next turn could still send something nobody has answered. */
const triesAgain = (part: TakingPart, s: Sent) =>
  !part.paused &&
  part.consent === CONSENT_VERSION &&
  openPeriod(s.purpose, Date.now()) === s.period &&
  periodStart(s.period) > (part.parts[s.purpose] ?? Number.POSITIVE_INFINITY);

const WHY_NOT: Record<string, string> = {
  invite: 'That is not an invitation to take part. Copy it again from the message it came in.',
  leaving: 'Mirror is still removing what was sent before. Try again once that is done.',
  'not-owner': 'Only the owner of a practice can agree to this.',
  nothing: 'Tick at least one part.',
};

/** Taking part in comparisons with other practices. Shown only in a build that has them. */
export function ContributeSetting({
  db,
  onLog,
  practiceTurn,
}: {
  db: () => Promise<MirrorDB>;
  onLog: () => void;
  /** Goes up when the practice above changes, so that this follows it. */
  practiceTurn: number;
}) {
  const [owner, setOwner] = useState<boolean | null>(null);
  const [part, setTakingPart] = useState<TakingPart | null>(null);
  const [traits, setTraits] = useState<Partial<Traits>>({});
  const [next, setNext] = useState<Preview | null>(null);
  const [invite, setInvite] = useState('');
  const [ticked, setTicked] = useState<Purpose[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);

  const refresh = useCallback(async () => {
    const d = await db();
    setOwner((await practiceRole(d)) === 'owner');
    setTakingPart(await takingPart(d));
    setTraits((await practiceTraits(d)) ?? {});
    setNext(await nextToSend(d, Date.now()));
  }, [db]);
  // Read again after each turn of the practice, which can change what may be sent.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the turn is what it waits for.
  useEffect(() => {
    refresh();
  }, [refresh, practiceTurn]);

  /** Sends or removes what is due now, so that what the page says is what happened. */
  const turn = async () => {
    setBusy(true);
    const d = await db();
    await takeTurn(d, Date.now()).catch(() => undefined);
    await browser.runtime.sendMessage({ type: 'practice-changed' }).catch(() => undefined);
    setBusy(false);
    await refresh();
    onLog();
  };

  const takePart = async (parts: readonly Purpose[]) => {
    const result = await agree(await db(), invite, parts, Date.now());
    setProblem(result === 'agreed' ? null : (WHY_NOT[result] ?? null));
    if (result !== 'agreed') return;
    setInvite('');
    await turn();
  };

  if (owner === null) return null;
  if (part?.state === 'leaving') {
    return (
      <div className="setting-row" role="status">
        <span>
          You have stopped taking part and nothing more is sent. Mirror is waiting to hear that what
          you sent has been removed, and asks again each day until it has.
        </span>
        <button type="button" className="small-button" disabled={busy} onClick={turn}>
          {busy ? 'Asking…' : 'Ask again now'}
        </button>
      </div>
    );
  }
  if (!owner) {
    return (
      <p className="practice-note">
        For the owner of a practice. Start a practice above first, even if you work alone.
      </p>
    );
  }

  const about = (
    <AboutPractice
      traits={traits}
      takesPart={Boolean(part && !part.refused)}
      onChange={async (t) => {
        setTraits(t);
        await setPracticeTraits(await db(), t);
        setNext(await nextToSend(await db(), Date.now()));
      }}
    />
  );
  const ready = Boolean(traits.mix && traits.size);

  if (!part || part.refused) {
    return (
      <>
        <p className="practice-lede">
          See where your practice differs from others like it, in the practice review. Looking sends
          nothing about you. The comparisons are made from practices that take part, by sending a
          few rounded figures about themselves once a month.
        </p>
        {about}
        <span className="hint">
          This says which practices to compare yours with. It stays on this computer unless you take
          part.
        </span>
        <h3>If you take part, Mirror sends</h3>
        <ul className="terms">
          {PARTS.map((p) => (
            <li key={p.id}>
              <strong>{p.title}.</strong> {p.what}
            </li>
          ))}
        </ul>
        <details>
          <summary>An example, with made-up figures</summary>
          <Body of={EXAMPLE} />
        </details>
        {next && next.items.length > 0 && (
          <details>
            <summary>What yours would look like, from your last full month</summary>
            {next.items.map((c) => (
              <Body key={c.purpose} of={c} />
            ))}
            <p className="hint">Shown only here. This month will not be sent.</p>
          </details>
        )}
        <h3>What you are agreeing to</h3>
        <Terms />
        {part?.refused && (
          <p className="practice-wrong" role="alert">
            {part.state === 'on'
              ? 'Reveal no longer has a place for this practice, so nothing more is sent. That happens when nothing has been sent for over a year, or when Reveal has removed it. Ask Reveal for a new invitation.'
              : 'The invitation was not accepted. It may have been used or have run out. Ask Reveal for a new one.'}
          </p>
        )}
        <label className="practice-link">
          Your invitation from Reveal
          <input
            name="bench-invite"
            autoComplete="off"
            spellCheck={false}
            value={invite}
            onChange={(e) => {
              setInvite(e.target.value);
              setProblem(null);
            }}
          />
        </label>
        {!ready && <span className="hint">Say what kind of practice it is first, above.</span>}
        {problem && (
          <span className="practice-wrong" role="alert">
            {problem}
          </span>
        )}
        <div className="practice-actions">
          <button
            type="button"
            className="button"
            disabled={busy || !ready || !invite.trim()}
            onClick={() => takePart(PARTS.map((p) => p.id))}
          >
            Agree and take part in all three
          </button>
        </div>
        <details>
          <summary>Choose which parts</summary>
          <div className="part-choices">
            {PARTS.map((p) => (
              <label key={p.id} className="check">
                <input
                  type="checkbox"
                  checked={ticked.includes(p.id)}
                  onChange={(e) =>
                    setTicked(
                      e.target.checked ? [...ticked, p.id] : ticked.filter((id) => id !== p.id),
                    )
                  }
                />
                {p.title}
              </label>
            ))}
            <button
              type="button"
              className="small-button"
              disabled={busy || !ready || !invite.trim() || ticked.length === 0}
              onClick={() => takePart(ticked)}
            >
              Agree to the parts I ticked
            </button>
          </div>
        </details>
      </>
    );
  }

  return (
    <>
      <div className="setting-row">
        <span>
          {part.state === 'joining'
            ? 'You have agreed to take part. Mirror has not reached Reveal yet and tries again each day.'
            : part.paused
              ? 'Paused. Nothing is sent, and a month missed is not sent later.'
              : 'Your practice takes part.'}
        </span>
        <button
          type="button"
          className="small-button"
          onClick={async () => {
            await setPartPaused(await db(), !part.paused);
            await refresh();
          }}
        >
          {part.paused ? 'Carry on' : 'Pause'}
        </button>
      </div>
      {next?.newWords && (
        <div className="practice-notice" role="status">
          <strong>What you are agreeing to has changed.</strong>
          <p>Nothing is sent until you have read it, below, and agreed again.</p>
          <button
            type="button"
            className="small-button"
            onClick={async () => {
              await agreeAgain(await db(), Date.now());
              await turn();
            }}
          >
            Agree and carry on
          </button>
        </div>
      )}
      <div className="part-choices">
        {PARTS.map((p) => (
          <label key={p.id} className="check">
            <input
              type="checkbox"
              checked={p.id in part.parts}
              disabled={busy}
              onChange={async (e) => {
                await setPart(await db(), p.id, e.target.checked, Date.now());
                await turn();
              }}
            />
            {p.title}
          </label>
        ))}
      </div>
      <span className="hint">
        Turning a part off removes what was sent for it. Turning it on counts from the next month.
      </span>
      {part.drops.length > 0 && !busy && (
        <p className="practice-note" role="status">
          Mirror has not heard yet that what was sent for{' '}
          {part.drops.map((d) => `“${PARTS.find((p) => p.id === d)?.title ?? d}”`).join(' and ')}{' '}
          has been removed. It asks again each day until it has.
        </p>
      )}
      {about}
      <details>
        <summary>What is due next</summary>
        {next && (
          <>
            {next.items.map((c) => (
              <Body key={keyFor(c)} of={c} />
            ))}
            {next.notes.map((note) => (
              <p key={note} className="hint">
                {note}
              </p>
            ))}
            {next.due && (
              <button type="button" className="small-button" disabled={busy} onClick={turn}>
                {busy ? 'Sending…' : 'Send it now'}
              </button>
            )}
          </>
        )}
      </details>
      <details>
        <summary>What has been sent</summary>
        {part.sent.length === 0 ? (
          <p className="hint">
            {part.drops.length > 0 ? 'Nothing for the parts that are on.' : 'Nothing yet.'}
          </p>
        ) : (
          part.sent.map((s) => (
            <div key={`${s.at}-${keyFor(s)}`}>
              <p className="hint">
                {s.unsure
                  ? `Tried on ${DAY.format(s.at)}. Mirror has not heard whether it arrived${
                      triesAgain(part, s) ? ', and will try again' : ''
                    }.`
                  : `Sent on ${DAY.format(s.at)}`}
              </p>
              <Body of={s as Contribution} />
            </div>
          ))
        )}
      </details>
      <details>
        <summary>What you agreed to</summary>
        <Terms />
      </details>
      {stopping ? (
        <div className="confirm">
          <span>
            Stop taking part? Mirror sends nothing more from now, and asks Reveal to remove
            everything your practice sent. You need a new invitation to take part again.
          </span>
          <button
            type="button"
            className="small-button dark"
            onClick={async () => {
              await leave(await db(), Date.now());
              setStopping(false);
              await turn();
            }}
          >
            Stop and remove
          </button>
          <button type="button" className="link" onClick={() => setStopping(false)}>
            Keep taking part
          </button>
        </div>
      ) : (
        <div className="practice-actions">
          <button type="button" className="link danger" onClick={() => setStopping(true)}>
            Stop and remove what was sent
          </button>
        </div>
      )}
    </>
  );
}
