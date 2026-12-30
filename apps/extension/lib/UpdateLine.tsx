import { useEffect, useState } from 'react';
import type { Message } from './messages.ts';
import { checkForUpdate, UPDATE_READY, type UpdateCheck, updateReady } from './update.ts';

/** The version waiting to be put in place, kept up to date while the page is open. */
export function useUpdate(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    const read = () => updateReady().then(setVersion, () => {});
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'session' && UPDATE_READY in changes) read();
    };
    read();
    browser.storage.onChanged.addListener(changed);
    return () => browser.storage.onChanged.removeListener(changed);
  }, []);
  return version;
}

const update = () => {
  browser.runtime.sendMessage({ type: 'update-now' } satisfies Message).catch(() => {});
};

/** At the top of Mirror's pages, only while a new version is waiting. */
export function UpdateLine() {
  const version = useUpdate();
  if (!version) return null;
  return (
    <p className="card update-line" role="status">
      <span>
        <strong>A new version of Mirror is ready.</strong> This page closes for a few seconds and
        opens again. Everything saved stays.
      </span>
      <button type="button" className="small-button dark" onClick={update}>
        Update now
      </button>
    </p>
  );
}

const FOUND: Record<UpdateCheck, string> = {
  newest: 'You have the newest version.',
  found: 'There is a new version. Your browser is getting it.',
  later: 'Your browser looked a moment ago. Try again in a few hours.',
  failed: 'Your browser could not look just now. Try again later.',
};

/** The version in use, and looking for a newer one, in Settings. */
export function VersionSetting() {
  const waiting = useUpdate();
  const [found, setFound] = useState<UpdateCheck | 'looking' | null>(null);
  return (
    <>
      <span>
        You have version {browser.runtime.getManifest().version}.{' '}
        <span role="status">
          {waiting
            ? `Version ${waiting} is ready.`
            : found === 'looking'
              ? 'Looking…'
              : found && FOUND[found]}
        </span>
      </span>
      <div>
        {waiting ? (
          <button type="button" className="small-button dark" onClick={update}>
            Update now
          </button>
        ) : (
          <button
            type="button"
            className="small-button"
            onClick={async () => {
              if (found === 'looking') return;
              setFound('looking');
              setFound(await checkForUpdate());
            }}
          >
            Check for updates
          </button>
        )}
      </div>
      <span className="hint">
        Your browser updates Mirror by itself, usually within a few hours of a new version. Your
        time, clients and settings stay as they are.
      </span>
    </>
  );
}
