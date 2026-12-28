// The testing tools, opened from Settings: see testing.ts. For the people who
// make and try the game, so in English only, and left out of the stores' app.

import { ReactNode, useState } from 'react';
import { ALL_AUGMENT_IDS, augmentDef } from '../../augments';
import { newId } from '../../cloud';
import { TRACK, stepsReached } from '../../progress';
import { BigGameSaved } from '../big';
import { cardsOwned, loadProgress } from '../progress';
import { Session } from '../session';
import { Settings, playDeck, randomSeed } from '../storage';
import { TESTING, Wanted, gameHolding, giveLevel, givePoints, madeBig, madeGame, makeNew } from '../testing';
import { tr, trData } from '../../text';
import { LEVEL_NAMES, levelsOpen } from '../levels';
import { SheetHead } from './Home';
import { Segmented, Sheet } from './panels';

/** The way to the tools. Nothing at all when they are switched off. */
export function TestingLink({ onClick }: { onClick: () => void }) {
  return TESTING ? <button type="button" className="link" onClick={onClick}>Testing tools</button> : null;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="field test-row"><span className="field-label">{label}</span><div className="test-choices">{children}</div></div>;
}

export function Testing({ settings, onSettings, onGame, onBig, onClose }: {
  settings: Settings; onSettings: (patch: Partial<Settings>) => void;
  onGame: (made: Session) => void; onBig: (made: BigGameSaved) => void; onClose: () => void;
}) {
  const [points, setPoints] = useState(() => loadProgress().points);
  const [augment, setAugment] = useState(ALL_AUGMENT_IDS[0]);
  const [sure, setSure] = useState(false);
  const [, redraw] = useState(0);
  const again = () => redraw((n) => n + 1);
  const [trouble, setTrouble] = useState('');
  const deck = () => playDeck(cardsOwned(settings.openAll));
  const make = (wanted: Wanted) => {
    try {
      if (settings.players > 2) onBig(madeBig(wanted, settings, randomSeed(), newId(), deck(), tr('You')));
      else onGame(madeGame(wanted, settings, randomSeed(), newId(), deck(), Date.now()));
    } catch (e) {
      setTrouble(e instanceof Error ? e.message : String(e));
    }
  };
  const give = (what: Parameters<typeof givePoints>[0]) => setPoints(givePoints(what));
  const button = (text: string, onClick: () => void) => <button type="button" className="btn" onClick={onClick}>{text}</button>;
  return (
    <Sheet label="Testing tools" className="menu testing" onClose={onClose}>
      <SheetHead title="Testing tools" onClose={onClose} />
      <Segmented label="Unlock everything" value={settings.openAll ? 'on' : 'off'} options={[['on', 'On'], ['off', 'Off']] as const}
        onChange={(v) => onSettings({ openAll: v === 'on' })} />
      <Row label={`Points: ${points}, step ${stepsReached(points)} of ${TRACK.length}`}>
        {button('Next reward', () => give('next'))}{button('+100', () => give(100))}{button('All', () => give('all'))}{button('None', () => give('none'))}
      </Row>
      <Row label={`Difficulty levels: ${[...levelsOpen(settings.openAll)].map((level) => trData(LEVEL_NAMES[level])).join(', ')}`}>
        {button('Open the next', () => { giveLevel('next'); again(); })}{button('Lock them again', () => { giveLevel('none'); again(); })}
      </Row>
      <Row label="Jump to a finished game">{button('I won', () => make('won'))}{button('I lost', () => make('lost'))}</Row>
      <Row label="Jump near the end">{button('Last hands', () => make('nearly'))}</Row>
      <Row label="Start a game holding">
        <select className="pick" value={augment} aria-label="Augment" onChange={(e) => setAugment(e.target.value)}>
          {[...ALL_AUGMENT_IDS].sort().map((id) => <option key={id} value={id}>{augmentDef(id).name}</option>)}
        </select>
        {button('Start', () => onGame(gameHolding(augment, settings, randomSeed(), newId(), deck(), Date.now())))}
      </Row>
      <Row label="Start over, like a new phone">
        {button(sure ? 'Sure? Tap again' : 'Reset everything', () => { if (!sure) { setSure(true); return; } makeNew(); location.reload(); })}
      </Row>
      <p className="muted small row">
        {trouble || `Games use what you last chose under Play: ${settings.players} players, ${trData(LEVEL_NAMES[settings.level])} computer, augments ${settings.augments ? 'on' : 'off'}. A game made here takes the place of your saved one. It earns points, but does not go to the stats.`}
      </p>
    </Sheet>
  );
}
