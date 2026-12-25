import type { ReactNode } from 'react';
import type { Done, Proposal } from '../../lib/act.ts';
import type { Suggestion } from '../../lib/advice.ts';
import type { Answer, Operation } from '../../lib/ask.ts';
import type { ExploreState } from '../../lib/explore.ts';
import type { Go } from '../../lib/help.ts';
import { pageUrl } from '../../lib/links.ts';
import { Mark } from '../../lib/Mark.tsx';
import type { SheetRequest } from '../../lib/RequestSheet.tsx';
import type { Understood } from '../../lib/understood.ts';

/** Something Mirror offered to do, and what became of it. */
export interface Offer {
  proposal: Proposal;
  state: 'open' | 'busy' | 'done' | 'declined' | 'undone';
  done?: Done;
}

export function Reply({
  given,
  suggestion,
  latest,
  taken,
  go,
  offer,
  onAsk,
  onShow,
  onChange,
  onTalk,
  onOffer,
}: {
  given: Answer;
  suggestion: Suggestion | null;
  latest: boolean;
  /** What a typed question was taken to mean, with what it might have meant instead. */
  taken: Understood | null;
  go: readonly Go[];
  offer: Offer | null;
  onAsk: (question: string) => void;
  onShow: (slice: ExploreState) => void;
  onChange: (operation: Operation) => void;
  onTalk: (request: SheetRequest) => void;
  onOffer: (say: 'yes' | 'no' | 'undo') => void;
}) {
  const { slice } = given;
  const scoped = given.slice || given.kind === 'answer';
  return (
    <div className="reply">
      <Mark width={26} className="reply-mark" />
      {taken && (
        <p className="reply-taken">
          Taken as: {taken.text}
          {latest && taken.changes.length > 0 && (
            <span className="reply-changes">
              <span>Meant something else?</span>
              {taken.changes.map((c) => (
                <button
                  key={c.text}
                  type="button"
                  className="link"
                  onClick={() => onChange(c.operation)}
                >
                  {c.text}
                </button>
              ))}
            </span>
          )}
        </p>
      )}
      <div className="bubble from-mirror">
        <span className="visually-hidden">Mirror: </span>
        <p className="reply-lead">{given.lead}</p>
        {given.support.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {given.caution && <p className="reply-caution">{given.caution}</p>}
        {offer && <Offered offer={offer} latest={latest} onOffer={onOffer} />}
        {go.length > 0 && (
          <div className="reply-go">
            {go.map((g, i) => (
              <GoTo key={g.text} go={g} first={i === 0} onTalk={onTalk} />
            ))}
          </div>
        )}
      </div>
      {suggestion && (
        <div className="bubble from-mirror">
          <p className="reply-lead">Worth doing: {suggestion.step}</p>
          <details>
            <summary className="link">Why?</summary>
            <p>{suggestion.why}</p>
            <button type="button" className="link" onClick={() => onShow(suggestion.slice)}>
              Show the figures behind it
            </button>
          </details>
        </div>
      )}
      {(scoped || slice) && (
        <p className="reply-scope">
          {scoped ? `${given.scope} ` : ''}
          {slice && (
            <button type="button" className="link" onClick={() => onShow(slice)}>
              Show these figures
            </button>
          )}
        </p>
      )}
      {latest && <Next questions={given.next} onAsk={onAsk} />}
    </div>
  );
}

/** The button that does it, and then what was done with a way back. */
function Offered({
  offer,
  latest,
  onOffer,
}: {
  offer: Offer;
  latest: boolean;
  onOffer: (say: 'yes' | 'no' | 'undo') => void;
}) {
  const { state, done, proposal } = offer;
  let shown: ReactNode = null;
  if (state === 'open' || state === 'busy')
    shown = latest ? (
      <div className="reply-go">
        <button
          type="button"
          className="small-button dark"
          disabled={state === 'busy'}
          onClick={() => onOffer('yes')}
        >
          {proposal.yes}
        </button>
        <button
          type="button"
          className="small-button"
          disabled={state === 'busy'}
          onClick={() => onOffer('no')}
        >
          No, leave it
        </button>
      </div>
    ) : (
      <p className="reply-caution">Not done.</p>
    );
  else if (state === 'declined') shown = <p className="reply-lead">Left as it was.</p>;
  else if (state === 'undone') shown = <p className="reply-lead">Undone. It is as it was.</p>;
  else
    shown = (
      <p className="reply-lead">
        {done?.said}{' '}
        {done?.undo && (
          <button type="button" className="link" onClick={() => onOffer('undo')}>
            Undo
          </button>
        )}
      </p>
    );
  return <div role="status">{shown}</div>;
}

function GoTo({
  go,
  first,
  onTalk,
}: {
  go: Go;
  first: boolean;
  onTalk: (request: SheetRequest) => void;
}) {
  const look = first ? 'small-button dark' : 'small-button';
  if ('talk' in go)
    return (
      <button type="button" className={look} onClick={() => onTalk(go.talk)}>
        {go.text}
      </button>
    );
  const href = 'page' in go ? `${pageUrl(go.page)}${go.at ? `#${go.at}` : ''}` : go.href;
  // In a new tab, since the conversation is gone when this page is left.
  return (
    <a className={look} href={href} target="_blank" rel="noreferrer">
      {go.text}
    </a>
  );
}

/** What could be asked next, each sent as the person's own message when pressed. */
export function Next({
  questions,
  onAsk,
}: {
  questions: readonly string[];
  onAsk: (question: string) => void;
}) {
  if (questions.length === 0) return null;
  return (
    <div className="reply-next">
      {questions.map((q) => (
        <button key={q} type="button" className="link" onClick={() => onAsk(q)}>
          {q}
        </button>
      ))}
    </div>
  );
}
