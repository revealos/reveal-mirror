import { PROVIDERS, type ProviderId } from '@mirror/core';
import { useEffect, useRef, useState } from 'react';
import { allowApp, allowedApps, removeApp } from './apps.ts';

interface Props {
  /** Offer Remove beside allowed applications, as Settings does. */
  removable?: boolean;
  /** Told the allowed applications whenever they change. */
  onChange?: (allowed: ProviderId[]) => void;
}

/**
 * The accounting applications Mirror can measure, each allowed separately with the browser's own
 * prompt. Nothing is read from an application until it is allowed here.
 */
export function AppList({ removable = false, onChange }: Props) {
  const [allowed, setAllowed] = useState<ProviderId[] | null>(null);
  const notify = useRef(onChange);
  notify.current = onChange;

  const refresh = async () => {
    const ids = await allowedApps();
    setAllowed(ids);
    notify.current?.(ids);
  };

  // Read once when shown; changes made here refresh it directly.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once on purpose
  useEffect(() => {
    refresh();
  }, []);

  return (
    <ul className="app-list">
      {PROVIDERS.map((provider) => {
        const on = allowed?.includes(provider.id) ?? false;
        return (
          <li key={provider.id}>
            <span className="app-name">{provider.name}</span>
            {on ? (
              removable ? (
                <button
                  type="button"
                  className="app-action"
                  onClick={async () => {
                    await removeApp(provider);
                    await refresh();
                  }}
                >
                  Remove
                </button>
              ) : (
                <span className="app-state">Allowed</span>
              )
            ) : (
              <button
                type="button"
                className="app-action"
                disabled={allowed === null}
                onClick={async () => {
                  // Straight from the click, so the browser shows its own prompt.
                  await allowApp(provider);
                  await refresh();
                }}
              >
                Allow
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
