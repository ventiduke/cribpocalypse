// Choosing a look. Shown only when there is something to choose: with one
// theme in data/themes this draws nothing at all.

import { DEFAULT_THEME, Look, SLOTS, SLOT_NAMES, THEMES, choicesFor, lookOf, wholeOf, wholeThemes } from '../../theme';
import { resolve } from '../look';

export function LookFields({ look, onChange }: { look: Look; onChange: (look: Look) => void }) {
  const whole = wholeThemes(THEMES);
  const mixable = SLOTS.filter((slot) => choicesFor(THEMES, slot).length > 1);
  if (whole.length <= 1 && mixable.length === 0) return null;
  // What is on screen now, which is not what was saved if a saved theme has since gone.
  const shown = resolve(look).from;
  const current = wholeOf(shown);
  return (
    <>
      {whole.length > 1 && (
        <label className="field">
          <span className="field-label">Theme</span>
          <select className="pick" value={current ?? ''} onChange={(e) => onChange(lookOf(e.target.value || DEFAULT_THEME))}>
            {current === null && <option value="" disabled>Mixed</option>}
            {whole.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
          </select>
        </label>
      )}
      {mixable.length > 0 && (
        <details className="more-settings mix">
          <summary>Mix and match</summary>
          <div className="more-fields">
            {mixable.map((slot) => (
              <label key={slot} className="field">
                <span className="field-label">{SLOT_NAMES[slot]}</span>
                <select className="pick" value={shown[slot]} onChange={(e) => onChange({ ...shown, [slot]: e.target.value })}>
                  {choicesFor(THEMES, slot).map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
                </select>
              </label>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
