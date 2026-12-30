import { isValidElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { PopupView, type ViewProps } from './PopupView.tsx';
import type { TodaySummary } from './summary.ts';

/** The buttons drawn, by their words. */
function buttons(node: ReactNode): Record<string, () => void> {
  if (Array.isArray(node)) return Object.assign({}, ...node.map(buttons));
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return {};
  const { children, onClick } = node.props;
  return node.type === 'button' && typeof children === 'string' && onClick
    ? { [children]: onClick }
    : buttons(children);
}

const summary = (clientRef: number | null): TodaySummary => ({
  activeMs: 60_000,
  placedMs: 60_000,
  toCheckMs: 0,
  clientCount: 1,
  weekMs: 60_000,
  elsewhereMs: 0,
  inPractice: false,
  current: {
    provider: 'xero',
    clientRef,
    clientName: clientRef === null ? null : `Client 00${clientRef}`,
    clientLabel: null,
    ownLabel: null,
    nameShared: false,
    workflow: 'sales',
    attribution: clientRef === null ? 'unknown' : 'observed',
    shown: clientRef !== null,
    suggested: null,
    usualTask: null,
    beforeMs: 0,
    msOnClientToday: 60_000,
    state: null,
  },
});

describe('marking a task', () => {
  const shown = (clientRef: number | null, onMark: NonNullable<ViewProps['onMark']>) =>
    buttons(
      PopupView({
        summary: summary(clientRef),
        resumesAt: null,
        enabled: true,
        onSetUp: () => {},
        onTogglePause: () => {},
        onOpenDashboard: () => {},
        onMark,
        onName: async () => true,
        clients: [],
        onWorking: async () => true,
      }),
    );

  it('says which client and task were shown when it was pressed', () => {
    const pressed: unknown[] = [];
    shown(7, (...mark) => pressed.push(mark)).Done?.();
    expect(pressed).toEqual([['done', { client: 7, workflow: 'sales' }]]);
  });

  it('is offered only for a client', () => {
    expect(Object.keys(shown(null, () => {}))).toEqual(['Pause', 'Open dashboard']);
  });
});
