// The collection: every look there is, shown with the game's own cards and
// boards in that look's colours. Tapping one puts it in use at once.

import { CSSProperties, useMemo, useState } from 'react';
import { BOARDS, Look, SLOTS, SlotId, THEMES, Theme, choicesFor, lookOf, wholeOf, wholeThemes } from '../../theme';
import { parseCard } from '../../engine/cards';
import { ArtContext, resolve } from '../look';
import { sfx } from '../sound';
import { Board } from './Board';
import { CardView } from './Card';

interface Props { look: Look; sound: boolean; onLook: (look: Look) => void; onExit: () => void }

type Tab = 'whole' | SlotId;
const TAB_NAMES: Record<Tab, string> = {
  whole: 'Themes', table: 'Tables', cards: 'Cards', board: 'Boards', effects: 'Effects', sounds: 'Sounds',
};
const PEGS = ['var(--you)', 'var(--opp)'];
const SHOWN = { whole: ['5H', 'KD'], table: [], cards: ['5S', 'QH', 'KD'], board: [], effects: [], sounds: [] } as Record<Tab, string[]>;

/** The choices for one part of the look. Themes that share the same one are a single choice. */
function distinct(slot: SlotId): Theme[] {
  const seen = new Set<string>();
  return choicesFor(THEMES, slot).filter((theme) => {
    const same = JSON.stringify(theme[slot]);
    return !seen.has(same) && seen.add(same);
  });
}

/** A small table laid in a look. */
function Scene({ look, show }: { look: Look; show: Tab }) {
  const { vars, art } = useMemo(() => resolve(look), [look]);
  const cards = SHOWN[show];
  return (
    <ArtContext.Provider value={art}>
      <span className={`scene show-${show}`} style={vars as CSSProperties} aria-hidden="true">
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

export function Collection({ look, sound, onLook, onExit }: Props) {
  const [tab, setTab] = useState<Tab>('whole');
  const tabs = useMemo<Tab[]>(() => ['whole', ...SLOTS.filter((slot) => distinct(slot).length > 1)], []);
  const inUse = resolve(look).from;
  const whole = wholeOf(inUse);
  const choices = tab === 'whole' ? wholeThemes(THEMES) : distinct(tab);
  const isOn = (theme: Theme) => (tab === 'whole' ? whole === theme.id
    : JSON.stringify(theme[tab]) === JSON.stringify(THEMES.get(inUse[tab])?.[tab]));
  const nameOf = (theme: Theme) => (tab === 'board' ? BOARDS.get(theme.board!['board-shape'])?.name ?? theme.name : theme.name);
  const pick = (theme: Theme) => {
    onLook(tab === 'whole' ? lookOf(theme.id) : { ...inUse, [tab]: theme.id });
    // The new sounds are in place once the look has been applied.
    if (tab === 'sounds') window.setTimeout(() => sfx.score(12), 60);
  };
  return (
    <main className="home decks collection">
      <header className="decks-head">
        <button type="button" className="btn" onClick={onExit}>‹ Done</button>
        <div className="segmented" role="tablist" aria-label="What to change">
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>
          ))}
        </div>
      </header>
      <div className="collection-body">
        <section className="your-look" aria-label="Your look">
          <Scene look={look} show="whole" />
          <p role="status">{whole ? THEMES.get(whole)?.name : 'Your own mix'}</p>
          <p className="muted small">
            {tab === 'whole' ? 'A theme changes everything. Mix your own with the other tabs.' : 'This changes one part and keeps the rest.'}
            {tab === 'sounds' && !sound && ' Sound is off: turn it on in Settings to hear them.'}
          </p>
        </section>
        <div className={`looks looks-${tab}`} role="radiogroup" aria-label={TAB_NAMES[tab]}>
          {choices.map((theme) => (
            <button key={theme.id} type="button" role="radio" aria-checked={isOn(theme)} className={`look-tile ${isOn(theme) ? 'on' : ''}`} onClick={() => pick(theme)}>
              <Scene look={lookOf(theme.id)} show={tab} />
              <b>{nameOf(theme)}</b>
              {isOn(theme) && <em aria-hidden="true">✓</em>}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
