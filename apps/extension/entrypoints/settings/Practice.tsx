import { useCallback, useEffect, useState } from 'react';
import type { MirrorDB } from '../../lib/db.ts';
import { logged, practiceServer } from '../../lib/net/practice.ts';
import {
  answerPeers,
  closePractice,
  joinPractice,
  type Membership,
  markNoticeSeen,
  membership,
  type PeerAnswer,
  peerAnswer,
  peersAsked,
  renewPractice,
  type SyncStatus,
  syncPractice,
  syncStatus,
} from '../../lib/practice.ts';
import { inviteCode, newPractice, parseInvite } from '../../lib/practice-crypto.ts';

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

/**
 * Asked only in a practice whose owner takes part in comparisons. Neither answer is chosen for the
 * person, and the owner is told how many agreed, not who.
 */
function PeerQuestion({
  answer,
  onAnswer,
}: {
  answer: PeerAnswer | null;
  onAnswer: (agreed: boolean) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  if (answer && !asking) {
    return (
      <div className="setting-row">
        <span>
          {answer.agreed
            ? 'You agreed that your time can count when the practice compares itself with others.'
            : 'You said no to your time counting when the practice compares itself with others.'}
        </span>
        <button type="button" className="link" onClick={() => setAsking(true)}>
          Change
        </button>
      </div>
    );
  }
  const say = async (agreed: boolean) => {
    await onAnswer(agreed);
    setAsking(false);
  };
  return (
    <section className="practice-notice" aria-labelledby="peer-question">
      <strong id="peer-question">
        Can your time count when the practice compares itself with others?
      </strong>
      <p>
        Your practice’s owner would like to see how the practice compares with others like it. Once
        a month, a few rounded figures for the whole practice would go to Reveal, which runs the
        service, such as the share of time spent chasing documents. In January and July, so would
        the results of any changes the practice measured, such as time on bookkeeping down by a
        fifth. They are used to make Mirror better for everyone who uses it.
      </p>
      <p>
        No names, clients or days are in them, and nothing is shown for one person. Reveal can tell
        which practice sent them. Anyone else can see only a summary of at least 20 practices.
        Monthly figures are kept for 120 days after the month, and results for 400 days.
      </p>
      <p>
        No figure your time is in is sent unless you and everyone else in it agree. The owner sees
        whether everyone has, not who has not, though in a small practice they could guess. Saying
        no changes nothing else in Mirror. You can change your answer here. A yes counts from the
        next month. A no counts for this month and the last. Last month’s figures are taken back
        once the owner’s Mirror hears of it, unless a summary has already been made from them. If
        your no cannot be sent today, Mirror keeps trying, and it still counts from when you gave
        it.
      </p>
      <div className="practice-actions">
        <button type="button" className="small-button" onClick={() => say(true)}>
          Yes, it can count
        </button>
        <button type="button" className="small-button" onClick={() => say(false)}>
          No
        </button>
      </div>
    </section>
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
export function PracticeSetting({
  db,
  onLog,
  onChange,
}: {
  db: () => Promise<MirrorDB>;
  onLog: () => void;
  onChange: () => void;
}) {
  const [member, setMember] = useState<Membership | null | undefined>(undefined);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [peers, setPeers] = useState<{ asked: boolean; answer: PeerAnswer | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<'close' | 'renew' | null>(null);
  const [joined, setJoined] = useState<'continued' | 'already' | null>(null);

  const refresh = useCallback(async () => {
    const d = await db();
    setMember(await membership(d));
    setStatus(await syncStatus(d));
    setPeers({ asked: await peersAsked(d), answer: await peerAnswer(d) });
    onChange();
  }, [db, onChange]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const addNow = async () => {
    setBusy(true);
    setJoined(null);
    const d = await db();
    await logged(d, WHAT, () => syncPractice(d, practiceServer, Date.now()));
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
            you alone, only the sum, and only the owner sees it. In a practice of two, the owner can
            work out your time and the tasks it went on. In a month only you add to, the total is
            yours. For a client only you work on, they can work out your time. Your day-by-day
            timesheet and the names you give clients stay on this computer.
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
      {member.role === 'member' && member.noticeSeen && peers?.asked && (
        <PeerQuestion
          answer={peers.answer}
          onAnswer={async (agreed) => {
            await answerPeers(await db(), agreed, Date.now());
            // Added to the total at once, so that a no is known today and not at the next daily turn.
            await addNow();
          }}
        />
      )}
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
            In a practice of two, you can work out the other person’s time, and the tasks it went
            on, by taking away your own. In a month only one person adds to, the total is that
            person’s. For a client only one other person works on, you can work out that person’s
            time. Mirror shows the total however few people are in it. The names you give clients,
            including ones you have already given, are shared with everyone in the practice, sealed,
            once you next open the client.
          </p>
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
                stop adding. Each keeps its own time.
              </span>
              <button
                type="button"
                className="small-button dark"
                onClick={async () => {
                  const d = await db();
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
