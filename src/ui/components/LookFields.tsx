// Choosing a look. Shown only when there is something to choose: with one
// theme in data/themes these draw nothing at all.

import { DEFAULT_THEME, Look, SLOTS, SLOT_NAMES, THEMES, choicesFor, lookOf, wholeOf, wholeThemes } from '../../theme';
import { resolve } from '../look';

interface Props { look: Look; onChange: (look: Look) => void }

/** One choice for everything: table, cards, board, effects and sounds together. */
export function ThemeField({ look, onChange }: Props) {
  const whole = wholeThemes(THEMES);
  if (whole.length <= 1) return null;
  // What is on screen now, which is not what was saved if a saved theme has since gone.
  const current = wholeOf(resolve(look).from);
  return (
    <label className="field">
      <span className="field-label">Theme</span>
      <select className="pick" value={current ?? ''} onChange={(e) => onChange(lookOf(e.target.value || DEFAULT_THEME))}>
        {current === null && <option value="" disabled>Mixed</option>}
        {whole.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
      </select>
    </label>
  );
}

/** A choice for each part: one theme's cards on another's table. */
export function MixFields({ look, onChange }: Props) {
  const mixable = SLOTS.filter((slot) => choicesFor(THEMES, slot).length > 1);
  if (mixable.length === 0) return null;
  const shown = resolve(look).from;
  return (
    <details className="more-settings mix">
      <summary>Mix and match themes</summary>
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
  );
}
