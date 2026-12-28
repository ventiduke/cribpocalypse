// The game is made to be played sideways. The phone app and the game on a home
// screen are held that way; in a browser nobody can hold it, so while the page
// is upright this covers it and asks. The game underneath is only hidden, and
// carries on where it was. The stylesheet decides when.

import { canFullscreen, fillScreen } from './Fullscreen';
import { tr } from '../../text';

export function Turn() {
  const phone = window.matchMedia('(pointer: coarse)').matches;
  return (
    <div className="turn" role="status">
      <svg viewBox="0 0 100 100" width="132" height="132" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="14" y="8" width="34" height="62" rx="6" opacity="0.4" />
        <rect x="26" y="56" width="62" height="34" rx="6" />
        <path d="M60 16c14 2 22 11 23 25M75 34l8 8 7-9" />
      </svg>
      <h2>{phone ? tr('Turn your phone sideways') : tr('Make this window wider')}</h2>
      {phone && canFullscreen() && <button type="button" className="btn primary" onClick={() => { void fillScreen(); }}>{tr('Turn it for me')}</button>}
      {phone && <p className="muted small">{tr('If it does not turn, switch off the phone’s rotation lock.')}</p>}
    </div>
  );
}
