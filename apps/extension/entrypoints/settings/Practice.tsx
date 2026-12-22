import { useCallback, useEffect, useState } from 'react';
import type { MirrorDB } from '../../lib/db.ts';
import { logged, practiceServer, shareLogged, stopSharingLogged } from '../../lib/net/practice.ts';
import {
  closePractice,
  joinPractice,
  type Membership,
  markNoticeSeen,
  membership,
  renewPractice,
  type SyncStatus,
  syncPractice,
  syncStatus,
} from '../../lib/practice.ts';
import { inviteCode, newPractice, parseInvite } from '../../lib/practice-crypto.ts';
import { SEND_FROM_DAY, type Sharing, sharing, startSharing } from '../../lib/sharing.ts';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const WHEN = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const WHAT = 'Practice total, sealed';

const changed = () =>
  browser.runtime.sendMessage({ type: 'practice-changed' }).catch(() => undefined);

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const monthName = (key: string) => MONTH.format(new Date(`${key}-15T12:00:00Z`));

/** The owner's choice to share the practice's monthly hours per activity with Reveal. */
function ShareSetting({
  db,
  onChange,
}: {
  db: () => Promise<MirrorDB>;
  onChange: () => Promise<void>;
}) {
  const [share, setShare] = useState<Sharing | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => setShare(await sharing(await db())), [db]);
  useEffect(() => {
    load();
  }, [load]);
  if (share === undefined) return null;
  const on = Boolean(share && !share.stopping);
  return (
    <div className="practice-share">
      <label className="check">
        <input
          type="checkbox"
          name="share"
          checked={on}
          onChange={async (e) => {
            // Read before awaiting: React puts a controlled box back until the state changes.
            const want = e.target.checked;
            const d = await db();
            setFailed(false);
            // A removal that has not gone through is finished before sharing can start again.
            const removed = want && !share?.stopping ? true : await stopSharingLogged(d);
            setFailed(!removed);
            if (want && removed) await startSharing(d, Date.now());
            await load();
            await onChange();
          }}
        />
        <span>Share the practice’s monthly hours per activity with Reveal</span>
      </label>
      <p className="hint">
        Off unless you switch it on. Once a month, from the {SEND_FROM_DAY}th, this Mirror sends
        Reveal last month’s hours for each activity across the whole practice, such as “Bank
        reconciliation, 41.5 hours”. No clients, names, people, numbers of staff or individual
        visits are sent, and nothing else from the practice total. The figures carry a random number
        of their own, unrelated to the practice code, so that they can be removed: switching this
        off asks Reveal to remove everything shared. Reveal uses these figures to compare how long
        accounting tasks take across practices, and keeps them for 400 days.
      </p>
      {share?.sent.length ? (
        <p className="hint">Shared so far: {share.sent.map(monthName).join(', ')}.</p>
      ) : null}
      {(failed || share?.stopping) && (
        <p className="practice-wrong" role="alert">
          Removing what was shared has not gone through yet. Mirror tries again at its next turn.
        </p>
      )}
    </div>
  );
}

function JoinForm({ onJoin }: { onJoin: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  return (
    <form
      className="practice-join"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await onJoin(text);
        setWrong(!ok);
        if (ok) setText('');
      }}
    >
      <label>
        Joining a practice? Paste the code the owner gave you
        <input
          name="invite"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setWrong(false);
          }}
        />
      </label>
      <button type="submit" className="small-button" disabled={!text.trim()}>
        Join
      </button>
      {wrong && (
        <span className="practice-wrong" role="alert">
          That is not a Mirror practice code. Ask the owner to copy it again.
        </span>
      )}
    </form>
  );
}

/** Starting, joining and running a practice. */
export function PracticeSetting({ db, onLog }: { db: () => Promise<MirrorDB>; onLog: () => void }) {
  const [member, setMember] = useState<Membership | null | undefined>(undefined);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<'close' | 'renew' | null>(null);
  const [joined, setJoined] = useState<'continued' | 'already' | null>(null);

  const refresh = useCallback(async () => {
    const d = await db();
    setMember(await membership(d));
    setStatus(await syncStatus(d));
  }, [db]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const addNow = async () => {
    setBusy(true);
    setJoined(null);
    const d = await db();
    await logged(d, WHAT, () => syncPractice(d, practiceServer, Date.now()));
    await shareLogged(d, Date.now());
    setBusy(false);
    await refresh();
    onLog();
  };

  if (member === undefined) return null;

  if (!member || member.closed) {
    return (
      <>
        {member?.closed && (
          <p className="practice-note">
            The practice owner closed the practice or gave it a new code, so this Mirror no longer
            adds to it. If the owner has given you a new code, paste it below to carry on.
          </p>
        )}
        <p className="practice-lede">
          Bring the practice’s time together. Each Mirror that joins adds its client time, including
          time entered by hand, to one total for the practice, sealed so that only Mirrors with the
          practice key can open it. The total has no figure for any one person: it is a sum. The
          owner sees it on their dashboard. If you start the practice, the names you give clients,
          including ones you have already given, are shared with everyone in it, sealed, once you
          next open the client.
        </p>
        <div className="setting-row">
          <span>Run the practice from this Mirror</span>
          <button
            type="button"
            className="small-button dark"
            onClick={async () => {
              await joinPractice(await db(), newPractice(), 'owner', Date.now());
              await changed();
              await refresh();
            }}
          >
            Start a practice
          </button>
        </div>
        <JoinForm
          onJoin={async (text) => {
            const secret = parseInvite(text);
            if (!secret) return false;
            const result = await joinPractice(await db(), secret, 'member', Date.now());
            setJoined(result === 'joined' ? null : result);
            await changed();
            await refresh();
            return true;
          }}
        />
      </>
    );
  }

  const last = status ? (
    <span>
      Last added {WHEN.format(status.at)}
      {status.ok ? '' : ', but it did not go through; Mirror tries again tomorrow'}
    </span>
  ) : (
    <span>Nothing added yet. Mirror adds once a day, at a time it picks at random.</span>
  );

  return (
    <>
      {joined && (
        <p className="practice-note" role="status">
          {joined === 'continued'
            ? 'This Mirror carries on with the new code. Its time is added again at its next turn, or now with Add now.'
            : 'This Mirror is already part of this practice.'}
        </p>
      )}
      {member.role === 'member' && !member.noticeSeen && (
        <div className="practice-notice" role="status">
          <strong>This Mirror is now part of your practice.</strong>
          <p>
            Once a day it adds your client time to one shared total for the practice, after your
            corrections and including time you enter yourself, with how often each client’s work was
            returned to and any reasons you gave for going back to it. The total holds no figure for
            you alone, only the sum, and only the owner sees it. In a practice of two, or for a
            client only you work on, the owner can work out your time from it. Your day-by-day
            timesheet and the names you give clients stay on this computer. The owner can choose to
            share the practice’s monthly hours per activity with Reveal, with no clients or people
            in them.
          </p>
          <p>
            Pause still stops measuring, and paused time is not added. Delete everything still
            removes what is on this computer; time already added stays in the total. Only the owner
            can close the practice.
          </p>
          <button
            type="button"
            className="small-button"
            onClick={async () => {
              await markNoticeSeen(await db());
              await refresh();
            }}
          >
            I’ve read this
          </button>
        </div>
      )}
      <div className="setting-row">
        <span>
          {member.role === 'owner' ? 'You started this practice' : 'Part of a practice'} on{' '}
          {DAY.format(member.joinedAt)}. Time from then on counts.
        </span>
      </div>
      <div className="setting-row">
        {last}
        <button type="button" className="small-button" disabled={busy} onClick={addNow}>
          {busy ? 'Adding…' : 'Add now'}
        </button>
      </div>
      {member.role === 'owner' && (
        <>
          <label className="practice-link">
            Code for the practice’s other computers
            <input readOnly value={inviteCode(member)} onFocus={(e) => e.target.select()} />
          </label>
          <div className="setting-row">
            <span className="hint">
              On each computer, open Mirror’s Settings and paste the code under Join. The code holds
              the practice key, so anyone with it could add to and read the total: pass it on
              directly, such as in person or a message, not in a shared document, and only inside
              the practice.
            </span>
            <button
              type="button"
              className="small-button"
              onClick={async () => {
                await navigator.clipboard.writeText(inviteCode(member));
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy code'}
            </button>
          </div>
          <p className="hint">
            In a practice of two, or for a client only one other person works on, you can work out
            that person’s time by taking away your own. Mirror shows the total as it is rather than
            hiding small numbers. The names you give clients, including ones you have already given,
            are shared with everyone in the practice, sealed, once you next open the client.
          </p>
          <ShareSetting db={db} onChange={async () => onLog()} />
          {confirming === 'renew' && (
            <div className="confirm">
              <span>
                Give the practice a new code? Use this if the code has reached someone it should not
                have. The current code stops working and its total is removed from Reveal’s server.
                Each other computer stops adding until it is given the new code; until then its time
                is missing from this month’s and last month’s total.
              </span>
              <button
                type="button"
                className="small-button dark"
                onClick={async () => {
                  const d = await db();
                  setBusy(true);
                  const ok = await logged(d, 'New practice code', () =>
                    renewPractice(d, practiceServer),
                  );
                  if (ok) await logged(d, WHAT, () => syncPractice(d, practiceServer, Date.now()));
                  setBusy(false);
                  setConfirming(null);
                  setCopied(false);
                  await changed();
                  await refresh();
                  onLog();
                }}
              >
                New code
              </button>
              <button type="button" className="link" onClick={() => setConfirming(null)}>
                Keep this code
              </button>
            </div>
          )}
          {confirming === 'close' && (
            <div className="confirm">
              <span>
                Close the practice? The total is removed from Reveal’s server and the other Mirrors
                stop adding. Each keeps its own time. Any hours shared with Reveal are removed too.
              </span>
              <button
                type="button"
                className="small-button dark"
                onClick={async () => {
                  const d = await db();
                  await stopSharingLogged(d);
                  await logged(d, 'Close the practice', () => closePractice(d, practiceServer));
                  setConfirming(null);
                  await changed();
                  await refresh();
                  onLog();
                }}
              >
                Close it
              </button>
              <button type="button" className="link" onClick={() => setConfirming(null)}>
                Keep it
              </button>
            </div>
          )}
          {!confirming && (
            <div className="practice-actions">
              <button type="button" className="link" onClick={() => setConfirming('renew')}>
                Give the practice a new code
              </button>
              <button type="button" className="link danger" onClick={() => setConfirming('close')}>
                Close the practice
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
