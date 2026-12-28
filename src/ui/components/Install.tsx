// Putting the website on the phone's Home Screen, where it opens like an app.
// Android's browsers ask by themselves when told to. On an iPhone it is done
// by hand from the share menu, so the steps are shown.

import { useState } from 'react';
import { install, useUpdates } from '../update';
import { tr } from '../../text';
import { Sheet } from './panels';

export function InstallButton() {
  const { installable, byHand } = useUpdates();
  const [open, setOpen] = useState(false);
  if (!installable && !byHand) return null;
  return (
    <>
      <button type="button" className="install-button" onClick={() => { if (installable) void install(); else setOpen(true); }}>{tr('Install')}</button>
      {open && (
        <Sheet label={tr('Put the game on your Home Screen')} className="install-sheet" onClose={() => setOpen(false)}>
          <h2>{tr('Put the game on your Home Screen')}</h2>
          <ol>
            <li>{tr('Tap Share. In some browsers it is in the ⋯ menu.')}</li>
            <li>{tr('Choose Add to Home Screen, then Add.')}</li>
            <li>{tr('Open the game from its new icon. It fills the screen, works with no connection and updates itself.')}</li>
          </ol>
          <p className="muted small">{tr('Rewards you have already earned stay in this browser, so install it before you play much.')}</p>
          <button type="button" data-back="" className="btn primary" onClick={() => setOpen(false)}>{tr('Got it')}</button>
        </Sheet>
      )}
    </>
  );
}
