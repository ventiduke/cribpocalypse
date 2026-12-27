import { useState } from 'react';
import { DECK_SIZE, deckReady } from '../../augments';
import { Session } from '../session';
import { BUILD } from '../build';
import { PracticeBest, Settings, loadDecks, loadNotesReader } from '../storage';
import { install, useUpdates } from '../update';
import { FeedbackSheet } from './Feedback';
import { FullscreenButton } from './Fullscreen';
import { SettingsFields } from './panels';
import { DRILL_NAMES, Drill } from './Practice';

const DRILL_BLURB: Record<Drill, string> = {
  count: 'Count ten hands against the clock.',
  discard: 'Find the best two cards to throw.',
};

interface Props {
  settings: Settings;
  saved: Session | null;
  best: PracticeBest;
  onSettings: (patch: Partial<Settings>) => void;
  onNew: () => void;
  onContinue: () => void;
  onPractice: (drill: Drill) => void;
  onStats: () => void;
  /** Opens the playtest notes. Only offered on a device that has been allowed to read them. */
  onNotes: () => void;
  onFriend: () => void;
  onDecks: () => void;
}

export function Home({ settings, saved, best, onSettings, onNew, onContinue, onPractice, onStats, onNotes, onFriend, onDecks }: Props) {
  const resumable = saved && saved.game.phase !== 'gameOver';
  const [feedback, setFeedback] = useState(false);
  const { installable, byHand } = useUpdates();
  const [mine] = useState(loadDecks);
  const ready = deckReady(mine.decks[mine.active]);
  return (
    <main className="home">
      <FullscreenButton className="home-fullscreen" />
      <div className="home-card">
        <div className="home-pips" aria-hidden="true">{'♠\uFE0E ♥\uFE0E ♦\uFE0E ♣\uFE0E'}</div>
        <h1>Cribpocalypse</h1>
        <p className="tagline">Cribbage to 121 against the house, with augment cards that bend the rules.</p>
        <div className="home-fields">
          <SettingsFields settings={settings} onChange={onSettings} newGame />
        </div>
        {settings.augments && settings.decks && (
          <button type="button" className="deck-link" onClick={onDecks}>
            <b>Deck {mine.active + 1}</b>
            <span>{ready ? `${DECK_SIZE} cards, ready to play` : `${mine.decks[mine.active].length} of ${DECK_SIZE}: the First deck is used until it is full`}</span>
            <em>Change ›</em>
          </button>
        )}
        <div className="home-actions">
          {resumable && (
            <button type="button" className="btn primary" onClick={onContinue}>
              Continue game ({saved.game.scores[0]}–{saved.game.scores[1]})
            </button>
          )}
          <div className="home-pair">
            <button type="button" className={`btn ${resumable ? '' : 'primary'}`} onClick={onNew}>New game</button>
            <button type="button" className="btn" onClick={onFriend}>Play a friend</button>
          </div>
        </div>
        <section className="home-practice" aria-label="Practice">
          <h2 className="field-label">Practice</h2>
          <div className="practice-row">
            {(['count', 'discard'] as const).map((drill) => (
              <button key={drill} type="button" className="practice-card" onClick={() => onPractice(drill)}>
                <b>{DRILL_NAMES[drill]}</b>
                <span>{DRILL_BLURB[drill]}</span>
                <em>{best[drill] > 0 ? `Best ${best[drill]}` : 'Not played yet'}</em>
              </button>
            ))}
          </div>
        </section>
        <p className="muted small">
          Prototype build. Your game is saved on this device.
          {settings.shareStats && ' Finished games and practice bests go to the playtest stats and boards, without your name unless you add one there; you can turn that off under More settings.'}
        </p>
        <p className="home-links">
          <button type="button" className="link" onClick={onStats}>Stats and boards</button>
          <button type="button" className="link" onClick={() => setFeedback(true)}>Send feedback</button>
          {loadNotesReader() && <button type="button" className="link" onClick={onNotes}>Playtest notes</button>}
          {installable && <button type="button" className="link" onClick={() => { void install(); }}>Install app</button>}
        </p>
        {byHand && <p className="muted small">To install on this device: tap Share, then Add to Home Screen.</p>}
        <p className="muted small build-id">Version {BUILD}</p>
      </div>
      {feedback && (
        <FeedbackSheet where="home" session={null} settings={settings} onClose={() => setFeedback(false)} />
      )}
    </main>
  );
}
