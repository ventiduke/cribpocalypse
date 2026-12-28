// A closer look at something, whether it is yours yet or not: a look laid out
// large, or an augment's card.

import { ReactNode } from 'react';
import { augmentDef } from '../../augments';
import { Step } from '../../progress';
import { Look } from '../../theme';
import { sharedPicture } from '../look';
import { Scene, Tab } from './Scene';
import { AugmentCard, Sheet } from './panels';
import { tr, trData } from '../../text';

/** How far along something is, without numbers to read. */
export function Meter({ done, of }: { done: number; of: number }) {
  const share = Math.min(100, Math.max(0, (done / of) * 100));
  return <span className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share)}><i style={{ width: `${share}%` }} /></span>;
}

/** When something locked will be the player's. */
export function ComesAt({ step, points }: { step: Step | undefined; points: number }) {
  if (!step) return null;
  return (
    <p className="comes-at"><img className="pin" src={sharedPicture('lock')} alt={tr('Locked.')} />
      <span>{tr('Step {n}', { n: step.number })}</span><Meter done={points} of={step.at} />
    </p>
  );
}

export function AugmentPreview({ id, children, onClose }: { id: string; children?: ReactNode; onClose: () => void }) {
  const def = augmentDef(id);
  return (
    <Sheet label={trData(def.name)} className="aug-sheet" onClose={onClose}>
      <AugmentCard def={def} />
      <div className="preview-note">
        {children}
        <button type="button" className="btn" onClick={onClose}>{tr('Close')}</button>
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
        <button type="button" className="btn" onClick={onClose}>{tr('Close')}</button>
      </div>
    </Sheet>
  );
}
