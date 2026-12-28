// The collection: every look there is, shown with the game's own cards and
// boards in that look's colours. Tapping one puts it in use at once. One that is
// still locked is tried on: the screen wears it until another is tapped, or the
// player leaves, and nothing is saved.

import { useEffect, useMemo, useState } from 'react';
import { BOARDS, Look, SLOTS, SlotId, THEMES, Theme, choicesFor, lookOf, wholeOf, wholeThemes } from '../../theme';
import { stepFor } from '../../progress';
import { applyLook, resolve, sharedPicture } from '../look';
import { loadProgress, mayUse, partsOf, wholeStep } from '../progress';
import { sfx } from '../sound';
import { DRIFT_NAMES } from './Drift';
import { trx } from '../words';
import { ComesAt, LookPreview } from './Preview';
import { Scene, Tab } from './Scene';
import { msg, tr, trData } from '../../text';

interface Props { look: Look; sound: boolean; openAll: boolean; onLook: (look: Look) => void; onExit: () => void }

const TAB_NAMES: Record<Tab, string> = {
  whole: msg('Themes'), table: msg('Tables'), cards: msg('Cards'), board: msg('Boards'), effects: msg('Effects'), sounds: msg('Sounds'),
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
  const nameOf = (theme: Theme) => trData(tab === 'effects' ? DRIFT_NAMES[theme.effects!.drift] : tab === 'board' ? BOARDS.get(theme.board!['board-shape'])?.name ?? theme.name : theme.name);
  const mineName = whole ? trData(THEMES.get(whole)!.name) : tr('Your own look');
  const [{ points }] = useState(loadProgress);
  /** How many parts of a theme there are to collect, and how many are the player's. A theme is theirs once they have them all. */
  const partsHad = (theme: Theme) => partsOf(theme).filter((part) => mayUse(openAll, points, theme, part)).length;
  const mine = (theme: Theme) => isOn(theme) || (tab === 'whole' ? partsHad(theme) === partsOf(theme).length : mayUse(openAll, points, theme, tab));
  const comesAt = (theme: Theme) => (tab === 'whole' ? wholeStep(theme) : stepFor(theme.id, tab));
  /** The locked look being tried on. */
  const [trying, setTrying] = useState<Theme | null>(null);
  const [closer, setCloser] = useState(false);
  const wearing = (theme: Theme): Look => (tab === 'whole' ? lookOf(theme.id) : { ...inUse, [tab]: theme.id });
  const show: Tab = trying ? tab : 'whole';
  const shown = trying ? wearing(trying) : look;
  useEffect(() => {
    if (!trying) return undefined;
    applyLook(shown);
    return () => { applyLook(look); };
    // The look tried on is made anew each time, so it is not listed.
  }, [trying, tab, look]);
  const pick = (theme: Theme) => {
    if (!mine(theme)) { setTrying(theme); return; }
    setTrying(null);
    onLook(wearing(theme));
    // The new sounds are in place once the look has been applied.
    if (tab === 'sounds') window.setTimeout(() => sfx.score(12), 60);
  };
  return (
    <main className="home decks collection">
      <header className="decks-head">
        <button type="button" data-back="" className="btn" onClick={onExit}>{tr('‹ Done')}</button>
        <div className="segmented" role="tablist" aria-label={tr('What to change')}>
          {tabs.map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => { setTrying(null); setTab(t); }}>{trData(TAB_NAMES[t])}</button>
          ))}
        </div>
      </header>
      <div className="collection-body">
        <section className="your-look" aria-label={tr('Your look')}>
          <button type="button" className="closer" onClick={() => setCloser(true)} aria-label={tr('Look closer')}><Scene look={shown} show={show} /></button>
          <p role="status">{trying ? trx('Trying on {name}', { name: <b>{nameOf(trying)}</b> }) : mineName}</p>
          {trying ? <>
            <ComesAt step={comesAt(trying)} points={points} />
            {tab === 'whole' && <p className="muted small">{tr('A theme is yours once you have its board, cards, table and effect. You can mix and match parts of different themes.')}</p>}
            <button type="button" className="btn" onClick={() => setTrying(null)}>{tr('Back to mine')}</button>
          </> : <p className="muted small">
            {tab === 'whole' ? tr('A theme changes everything. Mix individual pieces (boards, cards, etc.) using the other tabs.') : tr('This changes one part and keeps the rest.')}
            {tab === 'sounds' && !sound && ` ${tr('Sound is off: turn it on in Settings to hear them.')}`}
          </p>}
        </section>
        <div className={`looks looks-${tab}`} role="radiogroup" aria-label={trData(TAB_NAMES[tab])}>
          {choices.map((theme) => (
            <button key={theme.id} type="button" role="radio" aria-checked={isOn(theme)}
              className={`look-tile ${isOn(theme) ? 'on' : ''} ${trying === theme ? 'trying' : ''}`} onClick={() => pick(theme)}>
              <Scene look={lookOf(theme.id)} show={tab} />
              <b>{nameOf(theme)}</b>
              {isOn(theme) && <em aria-hidden="true">✓</em>}
              {!mine(theme) && <small className="lock"><img className="pin" src={sharedPicture('lock')} alt={tr('Locked.')} /> {tab === 'whole' ? tr('{n} of {all} parts', { n: partsHad(theme), all: partsOf(theme).length }) : tr('Step {n}', { n: comesAt(theme)?.number ?? '' })}</small>}
            </button>
          ))}
        </div>
      </div>
      {closer && (
        <LookPreview look={shown} show={show} name={trying ? nameOf(trying) : mineName} onClose={() => setCloser(false)}>
          {trying && <ComesAt step={comesAt(trying)} points={points} />}
        </LookPreview>
      )}
    </main>
  );
}
