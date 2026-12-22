/** Where the pause is kept: false, or the time measuring starts again by itself. */
export const PAUSED = 'paused';
export const RESUME_ALARM = 'mirror-resume';

/**
 * A pause lasts an hour and then ends by itself, so measuring never stays off because someone
 * forgot to turn it back on. Pausing again starts a fresh hour.
 */
export const PAUSE_MS = 60 * 60_000;

/**
 * When measuring resumes, or null when it is running. Versions before this kept `true` for a
 * pause with no end; that is read as ending one pause-length after now.
 */
export function resumesAt(stored: unknown, now: number): number | null {
  if (stored === true) return now + PAUSE_MS;
  if (typeof stored === 'number' && stored > now) return stored;
  return null;
}

/** When a pause that is over ended: at the time it was set to, or now if it was ended sooner. */
export function pauseEnded(stored: unknown, now: number): number {
  return typeof stored === 'number' ? Math.min(stored, now) : now;
}

const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "Paused until 11:20". */
export function pausedLine(at: number): string {
  return `Paused until ${TIME.format(at)}`;
}
