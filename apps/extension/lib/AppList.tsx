import {
  APP_GROUP_NAMES,
  APP_GROUP_NOTES,
  APP_GROUPS,
  PROVIDERS,
  type Provider,
  type ProviderId,
} from '@mirror/core';
import { useEffect, useRef, useState } from 'react';
import { allowApp, allowedApps, removeApp } from './apps.ts';

interface Props {
  /** Offer Remove beside allowed applications, as Settings does. */
  removable?: boolean;
  /** Told the allowed applications whenever they change. */
  onChange?: (allowed: ProviderId[]) => void;
}

/** Lower case, without accents or punctuation, for matching what is typed. */
const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .toLowerCase();

/** Whether an application matches every word typed, by its name or another name for it. */
export function appMatches(provider: Provider, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const names = fold([provider.name, ...(provider.aliases ?? [])].join(' '));
  return words.every((w) => names.includes(w));
}

/**
 * The applications Mirror can measure, grouped by kind, each allowed separately with the
 * browser's own prompt. Nothing is read from an application until it is allowed here.
 */
export function AppList({ removable = false, onChange }: Props) {
  const [allowed, setAllowed] = useState<ProviderId[] | null>(null);
  const [query, setQuery] = useState('');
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

  const groups = APP_GROUPS.map((group) => ({
    group,
    apps: PROVIDERS.filter((p) => p.group === group && appMatches(p, query)),
  })).filter((g) => g.apps.length > 0);

  return (
    <div className="app-picker">
      <label className="app-search">
        <span className="visually-hidden">Find an application</span>
        <input
          className="app-search-input"
          type="search"
          placeholder={`Find one of ${PROVIDERS.length} applications`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {groups.length === 0 && (
        <p className="app-none">No application by that name. Mirror measures only those listed.</p>
      )}
      {groups.map(({ group, apps }) => (
        <section key={group} className="app-group" aria-label={APP_GROUP_NAMES[group]}>
          <h3 className="app-group-name">{APP_GROUP_NAMES[group]}</h3>
          {APP_GROUP_NOTES[group] && <p className="app-group-note">{APP_GROUP_NOTES[group]}</p>}
          <ul className="app-list">
            {apps.map((provider) => {
              const on = allowed?.includes(provider.id) ?? false;
              return (
                <li key={provider.id}>
                  <span className="app-name">{provider.name}</span>
                  {on ? (
                    removable ? (
                      <button
                        type="button"
                        className="app-action"
                        aria-label={`Remove ${provider.name}`}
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
                      aria-label={`Allow ${provider.name}`}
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
        </section>
      ))}
    </div>
  );
}
