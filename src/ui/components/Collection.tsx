// The collection: every look there is, shown with the game's own cards and
// boards in that look's colours. Tapping one puts it in use at once.

import { useMemo, useState } from 'react';
import { BOARDS, Look, SLOTS, SlotId, THEMES, Theme, choicesFor, lookOf, wholeOf, wholeThemes } from '../../theme';
import { stepFor } from '../../progress';
import { resolve, sharedPicture } from '../look';
import { loadProgress, mayUse } from '../progress';
import { sfx } from '../sound';
import { DRIFT_NAMES } from './Drift';
import { Scene, Tab } from './Scene';

interface Props { look: Look; sound: boolean; openAll: boolean; onLook: (look: Look) => void; onExit: () => void }

const TAB_NAMES: Record<Tab, string> = {
  whole: 'Themes', table: 'Tables', cards: 'Cards', board: 'Boards', effects: 'Effects', sounds: 'Sounds',
};
/** The choices for one part of the look. Themes that share the same one are a single choice. */
function distinct(slot: SlotId): Theme[] {
  const seen = new Set<string>();
  return choicesFor(THEMES, slot).filter((theme) => {
    const same = JSON.stringify(theme[slot]);
    return !seen.has(same) && seen.add(same);
  });
}

export function Collection({ look, sound, openAll, onLook, onExit }: Props) {
  const [tab, setTab] = useState<Tab>('whole');
  const tabs = useMemo<Tab[]>(() => ['whole', ...SLOTS.filter((slot) => distinct(slot).length > 1)], []);
  const inUse = resolve(look).from;
  const whole = wholeOf(inUse);
  const choices = tab === 'whole' ? wholeThemes(THEMES) : distinct(tab);
  const isOn = (theme: Theme) => (tab === 'whole' ? whole === theme.id
    : JSON.stringify(theme[tab]) === JSON.stringify(THEMES.get(inUse[tab])?.[tab]));
  const nameOf = (theme: Theme) => (tab === 'effects' ? DRIFT_NAMES[theme.effects!.drift] : tab === 'board' ? BOARDS.get(theme.board!['board-shape'])?.name ?? theme.name : theme.name);
  const [{ points }] = useState(loadProgress);
  // Themes that share a part give it together.
  const mine = (theme: Theme) => isOn(theme) || (tab === 'whole' ? mayUse(openAll, points, theme.id)
    : choicesFor(THEMES, tab).some((other) => JSON.stringify(other[tab]) === JSON.stringify(theme[tab]) && mayUse(openAll, points, other.id, tab)));
  const pick = (theme: Theme) => {
    onLook(tab === 'whole' ? lookOf(theme.id) : { ...inUse, [tab]: theme.id });
    // The new sounds are in place once the look has been applied.
    if (tab === 'sounds') window.setTimeout(() => sfx.score(12), 60);
  };
  return (
    <main className="home decks collection">
      <header className="decks-head">
        <button type="button" data-back="" className="btn" onClick={onExit}>‹ Done</button>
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
            <button key={theme.id} type="button" role="radio" aria-checked={isOn(theme)} disabled={!mine(theme)}
              className={`look-tile ${isOn(theme) ? 'on' : ''} ${mine(theme) ? '' : 'locked'}`} onClick={() => pick(theme)}>
              <Scene look={lookOf(theme.id)} show={tab} />
              <b>{nameOf(theme)}</b>
              {isOn(theme) && <em aria-hidden="true">✓</em>}
              {!mine(theme) && <small className="lock"><img className="pin" src={sharedPicture('lock')} alt="Locked." /> Step {stepFor(theme.id, tab)?.number}</small>}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
