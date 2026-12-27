import { useEffect, useMemo, useState } from 'react';
import {
  ALL_AUGMENT_IDS, AugmentDef, DECK_HOUSE_RULES, DECK_SIZE, STARTER_DECK, augmentDef, canAdd, copiesAllowed, countOf,
  deckReady, fillDeck, isBase, isHouseRule,
} from '../../augments';
import { loadDecks, randomSeed, saveDecks } from '../storage';
import { AugmentArt, AugmentMark, windowsShort } from './panels';

const GROUPS: { name: string; has: (def: AugmentDef) => boolean }[] = [
  { name: 'Base', has: isBase },
  { name: 'Common', has: (def) => def.rarity === 'common' && !isBase(def) },
  { name: 'Uncommon', has: (def) => def.rarity === 'uncommon' },
  { name: 'Rare', has: (def) => def.rarity === 'rare' && !isHouseRule(def) },
  { name: 'House Rules', has: isHouseRule },
];

const without = (deck: readonly string[], id: string) => {
  const at = deck.lastIndexOf(id);
  return at < 0 ? [...deck] : [...deck.slice(0, at), ...deck.slice(at + 1)];
};

/** Building a deck: tap a card to put one in, and the minus to take one out. Saved as it goes. */
export function Decks({ onExit }: { onExit: () => void }) {
  const [saved, setSaved] = useState(loadDecks);
  useEffect(() => saveDecks(saved), [saved]);
  const [emptying, setEmptying] = useState(false);
  useEffect(() => setEmptying(false), [saved]);
  const deck = saved.decks[saved.active];
  const change = (cards: string[]) => setSaved((s) => ({ ...s, decks: s.decks.map((d, i) => (i === s.active ? cards : d)) }));
  const groups = useMemo(() => GROUPS.map((group) => ({
    ...group, ids: ALL_AUGMENT_IDS.filter((id) => group.has(augmentDef(id))),
  })), []);
  const ready = deckReady(deck);
  const rules = deck.filter((id) => isHouseRule(augmentDef(id))).length;
  return (
    <main className="home decks">
      <header className="decks-head">
        <button type="button" className="btn" onClick={onExit}>‹ Done</button>
        <div className="segmented" role="radiogroup" aria-label="Which deck">
          {saved.decks.map((_d, i) => (
            <button key={i} type="button" role="radio" aria-checked={saved.active === i} className={saved.active === i ? 'on' : ''}
              onClick={() => setSaved((s) => ({ ...s, active: i }))}>Deck {i + 1}</button>
          ))}
        </div>
        <p className={`deck-count ${ready ? 'ready' : ''}`} role="status"><b>{deck.length}</b> of {DECK_SIZE}</p>
        <div className="decks-tools">
          {deck.length < DECK_SIZE && (
            <button type="button" className="btn primary" onClick={() => change(fillDeck(deck, randomSeed()))}>Fill it for me</button>
          )}
          {deck.length === 0
            ? <button type="button" className="btn" onClick={() => change(STARTER_DECK.cards)}>Use the First deck</button>
            : <button type="button" className={`btn ${emptying ? 'danger' : ''}`} onClick={() => (emptying ? change([]) : setEmptying(true))}>
              {emptying ? 'Empty it?' : 'Empty'}
            </button>}
        </div>
      </header>
      <div className="decks-body">
        <p className="muted small">Each round you draw three cards from your deck and keep one. Tap a card to add it.</p>
        {groups.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <h2 className="field-label">
              {group.name} <span>· up to {copiesAllowed(augmentDef(group.ids[0]))} of each{group.name === 'House Rules' ? `, ${rules} of ${DECK_HOUSE_RULES} in the deck` : ''}</span>
            </h2>
            <div className="deck-grid">
              {group.ids.map((id) => {
                const def = augmentDef(id);
                const copies = countOf(deck, id);
                return (
                  <div key={id} className={`deck-card rarity-${def.rarity} ${copies > 0 ? 'in' : ''}`}>
                    <button type="button" className="deck-add" disabled={!canAdd(deck, id)} onClick={() => change([...deck, id])}
                      aria-label={`Add ${def.name}. ${copies} in the deck. ${def.text}`}>
                      <AugmentArt id={id} />
                      <b><AugmentMark id={id} />{def.name}</b>
                      <small>{windowsShort(def)}</small>
                      <span>{def.text}</span>
                    </button>
                    <div className="deck-copies">
                      <button type="button" disabled={copies === 0} onClick={() => change(without(deck, id))} aria-label={`Take out ${def.name}`}>−</button>
                      <b>{copies}</b>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
