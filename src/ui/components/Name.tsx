// What the player is called: at a friend's table, on the leaderboards and on
// playtest notes. Asked for once, the first time the game opens.

import { useState } from 'react';
import { NAME_LIMIT, cleanName } from '../../online';
import { loadName, saveName, suggestedName } from '../storage';
import { Sheet } from './panels';
import { tr } from '../../text';

export function NameSheet({ onClose }: { onClose: () => void }) {
  const [had] = useState(loadName);
  const [name, setName] = useState(suggestedName);
  const save = (what: string) => { saveName(cleanName(what)); onClose(); };
  // Closing keeps what there was. It also counts as an answer, so the game does not ask again.
  const leave = () => save(had);
  return (
    <Sheet label={tr('Choose your name')} className="name-sheet" onClose={leave}>
      <h2>{tr('Choose your name')}</h2>
      <form onSubmit={(e) => { e.preventDefault(); save(name); }}>
        <input className="note-name" type="text" maxLength={NAME_LIMIT} value={name} aria-label={tr('Your name')}
          autoComplete="nickname" enterKeyHint="done" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn primary" disabled={!had && !cleanName(name)}>{tr('Save')}</button>
      </form>
      <p className="muted small">{tr('Other players see this name when you play together and on the leaderboards. You can change it at any time.')}</p>
      <button type="button" className="link" onClick={leave}>{had ? tr('Cancel') : tr('Not now')}</button>
    </Sheet>
  );
}

/** The player's name, or a way to add one. */
export function NameButton({ name, className = '', onClick }: { name: string; className?: string; onClick: () => void }) {
  return (
    <button type="button" className={`name-button ${className}`} onClick={onClick} aria-label={name ? tr('Change your name, {name}', { name }) : undefined}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4.2" /><path d="M3.6 20.5c.6-4.6 4-7 8.4-7s7.8 2.4 8.4 7z" /></svg>
      <b>{name || tr('Add your name')}</b>
    </button>
  );
}
