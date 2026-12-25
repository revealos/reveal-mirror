import { useState } from 'react';
import { LINKS } from './links.ts';

const SUBJECT = 'Seeing where our time goes';
const MESSAGE = `I’ve been using Mirror to see which clients and tasks our time goes on across our accounting software. It’s free, and Reveal can’t see your figures. ${LINKS.mirrorPage}`;

/** The person's own email, with the message in it. Nothing is sent until they send it. */
export const recommendEmail = (message: string): string =>
  `mailto:?subject=${encodeURIComponent(SUBJECT)}&body=${encodeURIComponent(message)}`;

/**
 * Passing Mirror on to someone. The message is copied, handed to the computer's own share window
 * or put in the person's own email. The address in it is the same for everyone, so nobody can tell
 * who recommended Mirror to whom.
 */
export function Recommend() {
  const [message, setMessage] = useState(MESSAGE);
  const [copied, setCopied] = useState<'message' | 'link' | null>(null);
  const copy = async (what: 'message' | 'link') => {
    await navigator.clipboard.writeText(what === 'link' ? LINKS.mirrorPage : message);
    setCopied(what);
  };
  return (
    <section id="recommend" className="card recommend" aria-labelledby="recommend-title">
      <h2 id="recommend-title" className="band-title">
        Recommend Mirror
      </h2>
      <label className="visually-hidden" htmlFor="recommend-message">
        Message
      </label>
      <textarea
        id="recommend-message"
        rows={4}
        value={message}
        onChange={(e) => {
          setMessage(e.target.value);
          setCopied(null);
        }}
      />
      <div className="recommend-actions">
        <button type="button" className="button" onClick={() => copy('message')}>
          {copied === 'message' ? 'Copied' : 'Copy message'}
        </button>
        <a className="small-button" href={recommendEmail(message)}>
          Open in email
        </a>
        {'share' in navigator && (
          <button
            type="button"
            className="small-button"
            // Closing the share window without choosing anything is not a fault.
            onClick={() => navigator.share({ text: message }).catch(() => undefined)}
          >
            Share
          </button>
        )}
        <button type="button" className="link" onClick={() => copy('link')}>
          {copied === 'link' ? 'Copied' : 'Copy the link only'}
        </button>
      </div>
      <p className="hint">
        None of your figures are in the message. Mirror sends nothing, and Reveal can’t see who you
        tell.
      </p>
    </section>
  );
}
