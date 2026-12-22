import {
  cloneElement,
  type FormEvent,
  type ReactElement,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  type ContactDetails,
  clearContact,
  isEmail,
  isPhone,
  loadContact,
  saveContact,
} from './contact.ts';
import type { MirrorDB } from './db.ts';
import { LINKS, REPLIER } from './links.ts';
import { type RequestBody, type RequestMode, sendRequest } from './net/requests.ts';
import { CloseIcon } from './PageChrome.tsx';

export type SheetKind = 'review' | 'setup';

export interface SheetRequest {
  kind: SheetKind;
  mode: RequestMode;
  /** Where the person asked, such as "review-invite". Sent with the request. */
  source: string;
}

const HEAD: Record<SheetKind, { label: string; title: string }> = {
  review: {
    label: `Free · with ${REPLIER.name}, ${REPLIER.role}`,
    title: 'Talk through your results',
  },
  setup: { label: 'Free · implementation help', title: 'Get Mirror running across your practice' },
};

function modes(kind: SheetKind): { id: RequestMode; title: string; desc: string }[] {
  return [
    {
      id: 'video',
      title: kind === 'review' ? 'Book a 15-minute video call' : 'Arrange a 20-minute session',
      desc: `${REPLIER.name} replies with a few times to choose from`,
    },
    {
      id: 'callback',
      title: 'Request a callback',
      desc: `${REPLIER.name} phones you at a time that suits`,
    },
    {
      id: 'email',
      title: kind === 'review' ? 'Discuss by email' : 'Ask by email',
      desc: `Ask anything, answered by ${REPLIER.name} directly`,
    },
  ];
}

const SEND_LABEL: Record<SheetKind, Record<RequestMode, string>> = {
  review: {
    video: 'Ask for a review',
    callback: 'Request a callback',
    email: `Send to ${REPLIER.name}`,
  },
  setup: {
    video: 'Ask for a session',
    callback: 'Request a callback',
    email: `Send to ${REPLIER.name}`,
  },
};

const DONE: Record<RequestMode, string> = {
  video: `${REPLIER.name} will email you times within one working day.`,
  callback: `${REPLIER.name} will call you at the time you chose.`,
  email: `${REPLIER.name} will reply by email within one working day.`,
};

const WHAT: Record<SheetKind, string> = {
  review: 'Your request for a review',
  setup: 'Your request for setup help',
};

const MODE_WORDS: Record<RequestMode, string> = {
  video: 'video call',
  callback: 'callback',
  email: 'email',
};

const TOPICS = [
  'Client profitability and repricing',
  'Capacity and where the hours go',
  'Month-end and missing paperwork',
  'Rolling Mirror out across the practice',
];

const ROLES = ['Partner or owner', 'Practice manager', 'Accountant', 'Bookkeeper', 'Other'];
const TEAM_SIZES = ['Just me', '2 to 5', '6 to 20', 'More than 20'];
const BEST_TIMES = ['Any weekday', 'Mornings', 'Afternoons'];

interface Draft extends ContactDetails {
  bestTime: string;
  teamSize: string;
  topics: string[];
  message: string;
  research: boolean;
}

const EMPTY: Draft = {
  name: '',
  email: '',
  phone: '',
  practice: '',
  role: '',
  bestTime: BEST_TIMES[0] as string,
  teamSize: '',
  topics: [],
  message: '',
  research: false,
};

/** The lines that say exactly what pressing Send will share. */
function sendsLine(kind: SheetKind, mode: RequestMode): string {
  const core = {
    video: 'Your name and email',
    callback: 'Your name, phone number and best time',
    email: 'Your name, email and message',
  }[mode];
  return `${core}, anything optional you fill in, that you asked for ${kind === 'review' ? 'a review' : 'setup help'}, how you would like to talk, whether you ticked the research box, where in Mirror you asked, and Mirror’s version number. Nothing from your dashboard, clients or figures.`;
}

export function RequestSheet({
  request,
  db,
  onClose,
  onSent,
}: {
  request: SheetRequest | null;
  db: () => Promise<MirrorDB>;
  onClose: () => void;
  onSent?: (request: SheetRequest) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<RequestMode>('video');
  const [known, setKnown] = useState<ContactDetails | null>(null);
  const [editing, setEditing] = useState(true);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [tried, setTried] = useState(false);
  const [state, setState] = useState<'editing' | 'sending' | 'sent' | 'failed'>('editing');

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!request) {
      if (el.open) el.close();
      return;
    }
    setMode(request.mode);
    setTried(false);
    setState('editing');
    let cancelled = false;
    // Saved details are loaded before the form opens, so nothing typed is overwritten.
    (async () => {
      const saved = await loadContact(await db());
      if (cancelled) return;
      setKnown(saved);
      setEditing(!saved);
      setDraft({ ...EMPTY, ...saved });
      if (!el.open) el.showModal();
    })();
    return () => {
      cancelled = true;
    };
  }, [request, db]);

  if (!request) return <dialog ref={dialog} className="sheet glass" />;

  const kind = request.kind;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const needsEmail = mode !== 'callback';
  const needsPhone = mode === 'callback';

  const problems = {
    name: draft.name?.trim() ? '' : 'Add your name',
    email:
      needsEmail && !isEmail(draft.email ?? '') ? 'Add an email address Miles can reply to' : '',
    phone: needsPhone && !isPhone(draft.phone ?? '') ? 'Add a phone number' : '',
  };
  const invalid = Object.values(problems).some(Boolean);
  const showProblem = (key: keyof typeof problems) => (tried ? problems[key] : '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (invalid) {
      // Problems with stored details are shown by opening them for editing.
      if (!editing) setEditing(true);
      return;
    }
    setState('sending');
    const practice = draft.practice?.trim();
    const body: RequestBody = {
      schema: 'mirror-request/1',
      kind,
      mode,
      source: request.source,
      name: draft.name.trim(),
      ...(needsEmail ? { email: draft.email?.trim() } : {}),
      ...(needsPhone ? { phone: draft.phone?.trim(), bestTime: draft.bestTime } : {}),
      ...(practice ? { practice } : {}),
      ...(draft.role ? { role: draft.role } : {}),
      ...(kind === 'setup' && draft.teamSize ? { teamSize: draft.teamSize } : {}),
      ...(kind === 'review' && draft.topics.length ? { topics: draft.topics } : {}),
      ...(mode === 'email' && draft.message.trim() ? { message: draft.message.trim() } : {}),
      research: draft.research,
      mirrorVersion: browser.runtime.getManifest().version,
    };
    const d = await db();
    const ok = await sendRequest(d, body, `${WHAT[kind]} (${MODE_WORDS[mode]})`);
    if (!ok) {
      setState('failed');
      return;
    }
    await saveContact(d, {
      name: body.name,
      email: body.email,
      phone: body.phone,
      practice: body.practice,
      role: body.role,
    });
    setState('sent');
    onSent?.(request);
  };

  const close = () => {
    dialog.current?.close();
    onClose();
  };

  return (
    <dialog
      ref={dialog}
      className="sheet glass"
      aria-labelledby="sheet-title"
      onClose={onClose}
      onCancel={onClose}
    >
      <div className="sheet-inner">
        <div className="sheet-head">
          <div>
            <span className="label" style={{ color: 'var(--mute)' }}>
              {HEAD[kind].label}
            </span>
            <strong id="sheet-title">{HEAD[kind].title}</strong>
          </div>
          <button type="button" className="x" aria-label="Close" onClick={close}>
            <CloseIcon />
          </button>
        </div>

        {state === 'sent' ? (
          <div className="done" role="status">
            <span className="label" style={{ color: 'var(--green-dark)' }}>
              Request sent
            </span>
            <strong>{DONE[mode]}</strong>
            <p>
              Your name and contact details are kept on this computer so you won’t type them again.
              Clear them any time in Settings.
            </p>
            <button type="button" className="button quiet-button send" onClick={close}>
              Done
            </button>
          </div>
        ) : (
          <form className="sheet-inner" style={{ padding: 0 }} onSubmit={submit} noValidate>
            <fieldset className="modes">
              <legend>How would you like to talk?</legend>
              {modes(kind).map((m) => (
                <label key={m.id} className="mode">
                  <input
                    type="radio"
                    name="mode"
                    value={m.id}
                    checked={mode === m.id}
                    onChange={() => setMode(m.id)}
                  />
                  <span>
                    <span className="t">{m.title}</span>
                    <span className="d">{m.desc}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {known && !editing ? (
              <div className="known">
                <div>
                  <span className="hint">From your last request, kept on this computer</span>
                  <strong>{known.name}</strong>
                  <span>
                    {[known.email, known.phone, known.practice, known.role]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <div>
                  <button type="button" className="link" onClick={() => setEditing(true)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="link"
                    onClick={async () => {
                      await clearContact(await db());
                      setKnown(null);
                      setDraft(EMPTY);
                      setEditing(true);
                    }}
                  >
                    Not you?
                  </button>
                </div>
              </div>
            ) : (
              <div className="fields">
                <Field id="rq-name" label="Your name" error={showProblem('name')}>
                  <input
                    id="rq-name"
                    autoComplete="name"
                    value={draft.name}
                    onChange={(e) => set('name', e.target.value)}
                  />
                </Field>
                {needsEmail && (
                  <Field id="rq-email" label="Work email" error={showProblem('email')}>
                    <input
                      id="rq-email"
                      type="email"
                      autoComplete="email"
                      value={draft.email ?? ''}
                      onChange={(e) => set('email', e.target.value)}
                    />
                  </Field>
                )}
                <Field id="rq-practice" label="Practice" optional>
                  <input
                    id="rq-practice"
                    autoComplete="organization"
                    placeholder="Your practice"
                    value={draft.practice ?? ''}
                    onChange={(e) => set('practice', e.target.value)}
                  />
                </Field>
                <Field id="rq-role" label="Your role" optional>
                  <select
                    id="rq-role"
                    value={draft.role ?? ''}
                    onChange={(e) => set('role', e.target.value)}
                  >
                    <option value="">Choose</option>
                    {ROLES.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </Field>
              </div>
            )}

            {(needsPhone || kind === 'setup') && (
              <div className="fields">
                {needsPhone && (
                  <>
                    <Field id="rq-phone" label="Phone" error={showProblem('phone')}>
                      <input
                        id="rq-phone"
                        type="tel"
                        autoComplete="tel"
                        value={draft.phone ?? ''}
                        onChange={(e) => set('phone', e.target.value)}
                      />
                    </Field>
                    <Field id="rq-when" label="Best time">
                      <select
                        id="rq-when"
                        value={draft.bestTime}
                        onChange={(e) => set('bestTime', e.target.value)}
                      >
                        {BEST_TIMES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </Field>
                  </>
                )}
                {kind === 'setup' && (
                  <Field id="rq-size" label="People using Mirror" optional>
                    <select
                      id="rq-size"
                      value={draft.teamSize}
                      onChange={(e) => set('teamSize', e.target.value)}
                    >
                      <option value="">Choose</option>
                      {TEAM_SIZES.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </Field>
                )}
              </div>
            )}

            {kind === 'review' && (
              <fieldset className="topics">
                <legend>
                  What would you like to cover? <span className="opt">optional</span>
                </legend>
                {TOPICS.map((t) => (
                  <label key={t} className="check">
                    <input
                      type="checkbox"
                      checked={draft.topics.includes(t)}
                      onChange={(e) =>
                        set(
                          'topics',
                          e.target.checked
                            ? [...draft.topics, t]
                            : draft.topics.filter((x) => x !== t),
                        )
                      }
                    />
                    {t}
                  </label>
                ))}
              </fieldset>
            )}

            {mode === 'email' && (
              <Field id="rq-msg" label="Anything else?" optional wide>
                <textarea
                  id="rq-msg"
                  placeholder="A question, or what you would like to look at. Please leave out client details."
                  value={draft.message}
                  onChange={(e) => set('message', e.target.value)}
                />
              </Field>
            )}

            <label className="check">
              <input
                type="checkbox"
                checked={draft.research}
                onChange={(e) => set('research', e.target.checked)}
              />
              Also send me occasional practice-efficiency research from Reveal. Separate from this
              request; leave it unticked to get none.
            </label>

            <div className="sends">
              What will be sent to Reveal
              <span className="hint">{sendsLine(kind, mode)}</span>
            </div>

            {state === 'failed' && (
              <p className="error" role="alert" style={{ margin: 0, fontSize: 13 }}>
                Mirror couldn’t reach Reveal, so nothing was sent. Try again, or write to{' '}
                <a href={`mailto:${LINKS.email}`}>{LINKS.email}</a>.
              </p>
            )}

            <button type="submit" className="button send" disabled={state === 'sending'}>
              {state === 'sending'
                ? 'Sending…'
                : state === 'failed'
                  ? 'Try again'
                  : SEND_LABEL[kind][mode]}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
}

type Control = ReactElement<{ 'aria-invalid'?: boolean; 'aria-describedby'?: string }>;

function Field({
  id,
  label,
  optional,
  wide,
  error,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  wide?: boolean;
  error?: string;
  children: Control;
}) {
  return (
    <div className={`field${wide ? ' wide' : ''}`}>
      <label htmlFor={id}>
        {label} {optional && <span className="opt">optional</span>}
      </label>
      {error
        ? cloneElement(children, { 'aria-invalid': true, 'aria-describedby': `${id}-error` })
        : children}
      {error && (
        <span id={`${id}-error`} className="error">
          {error}
        </span>
      )}
    </div>
  );
}
