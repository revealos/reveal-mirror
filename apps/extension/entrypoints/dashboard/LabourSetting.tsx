import { type KeyboardEvent, useState } from 'react';
import { money } from '../../lib/explore.ts';
import type { Report } from '../../lib/report.ts';
import { selectAll } from '../../lib/select-all.ts';

/** What an hour of staff time costs: the person's own estimate, from this month on. */
export function LabourSetting({
  report,
  onLabour,
}: {
  report: Report;
  onLabour: (text: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const commit = async () => {
    if (await onLabour(draft)) setEditing(false);
  };
  if (editing) {
    return (
      <label className="end labour-edit">
        An hour of staff time costs £{' '}
        <input
          // biome-ignore lint/a11y/noAutofocus: opened by the user's own click
          autoFocus
          onFocus={selectAll}
          inputMode="decimal"
          aria-label="Staff cost per hour in pounds"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEditing(false);
          }}
          onBlur={commit}
        />{' '}
        from {report.title}
      </label>
    );
  }
  const start = () => {
    setDraft(report.labourPence === null ? '' : String(report.labourPence / 100));
    setEditing(true);
  };
  return report.labourPence === null ? (
    <button type="button" className="link end" onClick={start}>
      Add what an hour of staff time costs
    </button>
  ) : (
    <span className="end labour-line">
      Staff time at your estimate of {money(report.labourPence)} an hour ·{' '}
      <button type="button" className="link" onClick={start}>
        change
      </button>
    </span>
  );
}
