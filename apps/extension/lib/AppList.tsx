import {
  APP_GROUP_NAMES,
  APP_GROUP_NOTES,
  APP_GROUPS,
  type AppGroup,
  GROUPS_ALLOWED_TOGETHER,
  PROVIDERS,
  type Provider,
  type ProviderId,
} from '@mirror/core';
import { useEffect, useRef, useState } from 'react';
import { allowApp, allowApps, allowedApps, removeApp } from './apps.ts';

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
 * The applications Mirror can measure, grouped by kind, each allowed with the browser's own
 * prompt. Accounting kinds can also be allowed a whole kind at once; email, files, payments,
 * sales platforms, government and identity checks only one at a time. Nothing is read from an application until it
 * is allowed here.
 */
export function AppList({ removable = false, onChange }: Props) {
  const [allowed, setAllowed] = useState<ProviderId[] | null>(null);
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState<ReadonlySet<AppGroup>>(new Set());
  const searching = fold(query).trim() !== '';
  const notify = useRef(onChange);
  notify.current = onChange;

  const refresh = async () => {
    const ids = await allowedApps();
    setAllowed(ids);
    notify.current?.(ids);
  };

  const toggle = (group: AppGroup) =>
    setOpened((now) => {
      const next = new Set(now);
      if (!next.delete(group)) next.add(group);
      return next;
    });

  // Read once when shown; changes made here refresh it directly.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once on purpose
  useEffect(() => {
    refresh();
  }, []);

  const groups = APP_GROUPS.map((group) => {
    const all = PROVIDERS.filter((p) => p.group === group);
    return { group, all, apps: all.filter((p) => appMatches(p, query)) };
  }).filter((g) => g.apps.length > 0);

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
      {groups.map(({ group, all, apps }) => {
        const open = searching || opened.has(group);
        const count = all.filter((p) => allowed?.includes(p.id)).length;
        // The whole kind, offered on its heading whether open or closed, but never during a
        // search, when only part of the kind is in view. The browser's prompt names every site.
        const waiting =
          allowed && !searching && GROUPS_ALLOWED_TOGETHER.has(group)
            ? apps.filter((p) => !allowed.includes(p.id))
            : [];
        return (
          <section key={group} className="app-group" aria-label={APP_GROUP_NAMES[group]}>
            <div className="app-group-head">
              <h3 className="app-group-name">
                <button
                  type="button"
                  className="app-group-toggle"
                  aria-expanded={open}
                  aria-controls={open ? `apps-${group}` : undefined}
                  // A search opens what it finds; the headings open and close again without one.
                  disabled={searching}
                  onClick={() => toggle(group)}
                >
                  {APP_GROUP_NAMES[group]}
                  <span className="app-group-count">
                    {count ? `${count} of ${all.length} allowed` : all.length}
                  </span>
                </button>
              </h3>
              {waiting.length > 1 && (
                <button
                  type="button"
                  className="app-action app-allow-group"
                  aria-label={`Allow all ${waiting.length} ${APP_GROUP_NAMES[group]} applications`}
                  onClick={async () => {
                    // Straight from the click: one prompt that names every site.
                    const asking = allowApps(waiting);
                    // Open the kind, so what was just allowed is in view.
                    setOpened((now) => new Set(now).add(group));
                    await asking;
                    await refresh();
                  }}
                >
                  Allow all {waiting.length}
                </button>
              )}
            </div>
            {open && (
              <div id={`apps-${group}`}>
                {APP_GROUP_NOTES[group] && (
                  <p className="app-group-note">{APP_GROUP_NOTES[group]}</p>
                )}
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
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
