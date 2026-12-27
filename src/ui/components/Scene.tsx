// A small table laid in a look: the game's own cards and board in that look's colours.

import { CSSProperties, useMemo } from 'react';
import { Look, SlotId } from '../../theme';
import { parseCard } from '../../engine/cards';
import { ArtContext, resolve } from '../look';
import { Board } from './Board';
import { Drift } from './Drift';
import { CardView } from './Card';

export type Tab = 'whole' | SlotId;
const PEGS = ['var(--you)', 'var(--opp)'];
const SHOWN = { whole: ['5H', 'KD'], table: [], cards: ['5S', 'QH', 'KD'], board: [], effects: [], sounds: [] } as Record<Tab, string[]>;

export function Scene({ look, show }: { look: Look; show: Tab }) {
  const { vars, art } = useMemo(() => resolve(look), [look]);
  const cards = SHOWN[show];
  return (
    <ArtContext.Provider value={art}>
      <span className={`scene show-${show}`} style={vars as CSSProperties} aria-hidden="true">
        {show === 'effects' && <Drift />}
        {show === 'sounds' && <span className="scene-note">♪</span>}
        {cards.length > 0 && (
          <span className="scene-cards">
            <CardView card={parseCard('2C')} faceDown flip={false} />
            {cards.map((id) => <CardView key={id} card={parseCard(id)} flip={false} />)}
          </span>
        )}
        {(show === 'whole' || show === 'board') && <Board upright scores={[52, 41]} backPegs={[46, 37]} colors={PEGS} />}
        {show === 'table' && (
          <span className="scene-table"><i style={{ background: 'var(--you)' }} /><i style={{ background: 'var(--opp)' }} /><b>31</b></span>
        )}
      </span>
    </ArtContext.Provider>
  );
}
