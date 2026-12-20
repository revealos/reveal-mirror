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
          When a page’s address does not say what you are working on, a small model on this computer
          recognises the page from its headings, menus and buttons. Names, figures and anything you
          type are left out, and nothing is sent anywhere.
        </span>
      </span>
    </label>
  );
}
