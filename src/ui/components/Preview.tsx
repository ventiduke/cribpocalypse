// A closer look at something, whether it is yours yet or not: a look laid out
// large, or an augment's card.

import { ReactNode } from 'react';
import { augmentDef } from '../../augments';
import { Step } from '../../progress';
import { Look } from '../../theme';
import { sharedPicture } from '../look';
import { Scene, Tab } from './Scene';
import { AugmentCard, Sheet } from './panels';

/** When something locked will be the player's. */
export function ComesAt({ step, points }: { step: Step | undefined; points: number }) {
  if (!step) return null;
  const more = step.at - points;
  return (
    <p className="comes-at"><img className="pin" src={sharedPicture('lock')} alt="Locked." />
      <span>Yours at step {step.number}{more > 0 && <>, {more} more {more === 1 ? 'point' : 'points'}</>}</span>
    </p>
  );
}

export function AugmentPreview({ id, children, onClose }: { id: string; children?: ReactNode; onClose: () => void }) {
  const def = augmentDef(id);
  return (
    <Sheet label={def.name} className="aug-sheet" onClose={onClose}>
      <AugmentCard def={def} />
      <div className="preview-note">
        {children}
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </Sheet>
  );
}

export function LookPreview({ look, show, name, children, onClose }: { look: Look; show: Tab; name: string; children?: ReactNode; onClose: () => void }) {
  return (
    <Sheet label={name} className={`look-sheet look-sheet-${show}`} onClose={onClose}>
      <Scene look={look} show={show} />
      <div className="preview-note">
        <h2>{name}</h2>
        {children}
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </Sheet>
  );
}
