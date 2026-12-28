import { useEffect, useMemo, useState } from 'react';
import {
  ALL_AUGMENT_IDS, AugmentDef, DECK_HOUSE_RULES, DECK_SIZE, STARTER_DECK, augmentDef, canAdd, copiesAllowed, countOf,
  deckReady, fillDeck, isBase, isHouseRule,
} from '../../augments';
import { stepFor } from '../../progress';
import { sharedPicture } from '../look';
import { cardsOwned, loadProgress } from '../progress';
import { DECK_SLOTS, OPEN_SLOT, loadDecks, randomSeed, saveDecks } from '../storage';
import { trx } from '../words';
import { AugmentPreview, ComesAt } from './Preview';
import { AugmentArt, windowsShort } from './panels';
import { msg, tr, trData, trn } from '../../text';

const GROUPS: { name: string; has: (def: AugmentDef) => boolean }[] = [
  { name: msg('Base'), has: isBase },
  { name: msg('Common'), has: (def) => def.rarity === 'common' && !isBase(def) },
  { name: msg('Uncommon'), has: (def) => def.rarity === 'uncommon' },
  { name: msg('Rare'), has: (def) => def.rarity === 'rare' && !isHouseRule(def) },
  { name: msg('House Rules'), has: isHouseRule },
];

const without = (deck: readonly string[], id: string) => {
  const at = deck.lastIndexOf(id);
  return at < 0 ? [...deck] : [...deck.slice(0, at), ...deck.slice(at + 1)];
};

/** Building a deck: tap a card to put one in, and the minus to take one out. Saved as it goes. */
export function Decks({ openAll, onExit }: { openAll: boolean; onExit: () => void }) {
  const [saved, setSaved] = useState(loadDecks);
  useEffect(() => saveDecks(saved), [saved]);
  const [emptying, setEmptying] = useState(false);
  useEffect(() => setEmptying(false), [saved]);
  /** Looking at the deck for tables where all cards are unlocked. It is never the one in use elsewhere. */
  const [open, setOpen] = useState(false);
  const [mine] = useState(() => cardsOwned(openAll));
  /** The locked card being looked at. */
  const [closer, setCloser] = useState<string | null>(null);
  const owned = (id: string) => open || mine.has(id);
  const slot = open ? OPEN_SLOT : saved.active;
  const deck = saved.decks[slot];
  const barred = deck.filter((id) => !owned(id)).length;
  const change = (cards: string[]) => setSaved((s) => ({ ...s, decks: s.decks.map((d, i) => (i === slot ? cards : d)) }));
  const groups = useMemo(() => GROUPS.map((group) => ({
    ...group, ids: ALL_AUGMENT_IDS.filter((id) => group.has(augmentDef(id))),
  })), []);
  const ready = deckReady(deck) && barred === 0;
  const rules = deck.filter((id) => isHouseRule(augmentDef(id))).length;
  return (
    <main className="home decks">
      <header className="decks-head">
        <button type="button" data-back="" className="btn" onClick={onExit}>{tr('‹ Done')}</button>
        <div className="segmented" role="radiogroup" aria-label={tr('Which deck')}>
          {Array.from({ length: DECK_SLOTS }, (_, i) => (
            <button key={i} type="button" role="radio" aria-checked={slot === i} className={slot === i ? 'on' : ''}
              onClick={() => { setOpen(false); setEmptying(false); setSaved((s) => ({ ...s, active: i })); }}>{tr('Deck {n}', { n: i + 1 })}</button>
          ))}
          {!openAll && (
            <button type="button" role="radio" aria-checked={open} className={open ? 'on' : ''} onClick={() => { setOpen(true); setEmptying(false); }}>{tr('All augments')}</button>
          )}
        </div>
        <p className={`deck-count ${ready ? 'ready' : ''}`} role="status">{trx('{n} of {all}', { n: <b>{deck.length}</b>, all: DECK_SIZE })}</p>
        <div className="decks-tools">
          {deck.length < DECK_SIZE && (
            <button type="button" className="btn primary" onClick={() => change(fillDeck(deck, randomSeed(), ALL_AUGMENT_IDS.filter(owned)))}>{tr('Fill it for me')}</button>
          )}
          {deck.length === 0
            ? <button type="button" className="btn" onClick={() => change(STARTER_DECK.cards)}>{tr('Use the First deck')}</button>
            : <button type="button" className={`btn ${emptying ? 'danger' : ''}`} onClick={() => (emptying ? change([]) : setEmptying(true))}>
              {emptying ? tr('Empty it?') : tr('Empty')}
            </button>}
        </div>
      </header>
      <div className="decks-body">
        <p className="muted small">
          {open ? tr('This deck can use every augment. It is for playing a friend at a table where all augments are unlocked.')
            : barred > 0 ? trn(barred, 'This deck has {n} locked augment, so the First deck is used until you take it out.', 'This deck has {n} locked augments, so the First deck is used until you take them out.')
            : tr('Each round you draw three augments from your deck and keep one. Tap an augment to add it.')}
        </p>
        {groups.map((group) => (
          <section key={group.name} aria-label={trData(group.name)}>
            <h2 className="field-label">
              {trData(group.name)} <span>· {tr('up to {n} of each', { n: copiesAllowed(augmentDef(group.ids[0])) })}{group.has === isHouseRule ? ` · ${tr('{n} of {all} in the deck', { n: rules, all: DECK_HOUSE_RULES })}` : ''}</span>
            </h2>
            <div className="deck-grid">
              {group.ids.map((id) => {
                const def = augmentDef(id);
                const copies = countOf(deck, id);
                const locked = !owned(id);
                return (
                  <div key={id} className={`deck-card rarity-${def.rarity} ${copies > 0 ? 'in' : ''}`}>
                    <button type="button" className="deck-add" disabled={!locked && !canAdd(deck, id)} onClick={() => (locked ? setCloser(id) : change([...deck, id]))}
                      aria-label={`${locked ? tr('Locked. Look at {name}', { name: trData(def.name) }) : tr('Add {name}', { name: trData(def.name) })}. ${tr('{n} in the deck.', { n: copies })} ${trData(def.text)}`}>
                      <AugmentArt id={id} />
                      <b>{trData(def.name)}</b>
                      <small>{windowsShort(def)}</small>
                      <span>{trData(def.text)}</span>
                    </button>
                    {locked && copies === 0 ? (
                      <div className="deck-lock"><img className="pin" src={sharedPicture('lock')} alt="" /><small>{tr('Step {n}', { n: stepFor(id)?.number ?? '' })}</small></div>
                    ) : <div className="deck-copies">
                      <button type="button" disabled={copies === 0} onClick={() => change(without(deck, id))} aria-label={tr('Take out {name}', { name: trData(def.name) })}>−</button>
                      <b>{copies}</b>
                    </div>}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {closer && (
        <AugmentPreview id={closer} onClose={() => setCloser(null)}><ComesAt step={stepFor(closer)} points={loadProgress().points} /></AugmentPreview>
      )}
    </main>
  );
}
