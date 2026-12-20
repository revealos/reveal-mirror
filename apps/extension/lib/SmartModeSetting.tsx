import { useEffect, useState } from 'react';
import { setSmartMode, smartModeOn } from './smart/settings.ts';

/** The smart mode switch, offered at set-up as the recommended choice and kept in Settings. */
export function SmartModeSetting() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    smartModeOn().then(setOn);
  }, []);

  return (
    <label className="smart-setting">
      <input
        type="checkbox"
        checked={on ?? true}
        disabled={on === null}
        onChange={async (e) => {
          const next = e.target.checked;
          await setSmartMode(next);
          setOn(next);
        }}
      />
      <span className="smart-text">
        <span className="smart-title">
          Smart mode <span className="smart-recommended">Recommended</span>
        </span>
        <span className="smart-detail">
          Recognises pages from their headings and buttons, using a model that runs on this
          computer. Nothing is sent.
        </span>
      </span>
    </label>
  );
}
