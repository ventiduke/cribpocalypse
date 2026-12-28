import { useEffect, useState } from 'react';
import { DECK_SIZE } from '../../augments';
import { parseCard } from '../../engine/cards';
import { MAX_SEATS } from '../../big';
import { BigGameSaved } from '../big';
import { Session } from '../session';
import { BUILD } from '../build';
import { PracticeBest, Settings, deckPlays, loadDecks, loadLearned, loadName, loadNotesReader, nameAsked } from '../storage';
import { CardView } from './Card';
import { Drift } from './Drift';
import { FeedbackSheet } from './Feedback';
import { FullscreenButton } from './Fullscreen';
import { GuideLink } from './Guide';
import { InstallButton } from './Install';
import { NameButton, NameSheet } from './Name';
import { AUGMENT_OPTIONS, LevelPicker, Segmented, SettingsFields, Sheet } from './panels';
import { LESSONS } from '../lessons';
import { levelFor } from '../levels';
import { cardsOwned } from '../progress';
import { RewardsButton } from './Rewards';
import { DRILL_NAMES, Drill } from './Practice';
import { Testing, TestingLink } from './Testing';
import { GAME_NAME, tr, trData } from '../../text';

interface Props {
  settings: Settings;
  saved: Session | null;
  /** A game at a big table that can be carried on. */
  big: BigGameSaved | null;
  onContinueBig: () => void;
  best: PracticeBest;
  onSettings: (patch: Partial<Settings>) => void;
  onNew: () => void;
  onContinue: () => void;
  onPractice: (drill: Drill) => void;
  onLesson: (id: string) => void;
  /** What it opens with: the lessons, on coming back from one, or whatever the testers' guide has sent the player to. */
  start: HomeOpen;
  onGuide: () => void;
  /** The player has chosen a name. */
  onNamed: () => void;
  onStats: () => void;
  /** Opens the playtest notes. Only offered on a device that has been allowed to read them. */
  onNotes: () => void;
  onFriend: () => void;
  onDecks: () => void;
  onCollection: () => void;
  onRewards: () => void;
  /** Opens a game the testing tools have made. */
  onTestGame: (made: Session) => void;
  onTestBig: (made: BigGameSaved) => void;
}

/** Two is the ordinary game; three or more is a big table. */
const PLAYER_OPTIONS = Array.from({ length: MAX_SEATS - 1 }, (_, i) => [String(i + 2), String(i + 2)] as const);

export type HomeOpen = 'play' | 'learn' | 'settings' | 'feedback' | 'testing' | 'name' | null;

/** The title screen: the four places to go are a hand of cards, drawn in the theme in use. */
export function Home({ settings, saved, big, onContinueBig, best, onSettings, onNew, onContinue, onPractice, onLesson, start, onGuide, onNamed, onStats, onNotes, onFriend, onDecks, onCollection, onRewards, onTestGame, onTestBig }: Props) {
  const resumable = saved && saved.game.phase !== 'gameOver' ? saved : null;
  const bigOn = big && big.state.phase !== 'over' ? big.state : null;
  const table = settings.players > 2;
  const [open, setOpen] = useState<HomeOpen>(start ?? (nameAsked() ? null : 'name'));
  const [name, setName] = useState(loadName);
  // A level that is no longer open, after the testing tools or with an old save, gives way to one that is.
  const level = levelFor(settings.level, settings.openAll);
  useEffect(() => { if (level !== settings.level) onSettings({ level }); }, [level, settings.level, onSettings]);
  const [friend, setFriend] = useState(false);
  const [mine] = useState(loadDecks);
  const [learned] = useState(loadLearned);
  const taught = LESSONS.filter((lesson) => learned.includes(lesson.id)).length;
  const deck = mine.decks[mine.active];
  const ready = deckPlays(deck, cardsOwned(settings.openAll));
  const close = () => setOpen(null);
  const hand: { card: string; name: string; say: string; go: () => void }[] = [
    { card: 'JC', name: tr('Learn'), say: taught === 0 ? tr('new? start here') : taught < LESSONS.length ? tr('{n} of {all} lessons', { n: taught, all: LESSONS.length }) : tr('lessons and drills'), go: () => setOpen('learn') },
    { card: 'KD', name: tr('Play'), say: tr('computer or a friend'), go: () => setOpen('play') },
    { card: 'AS', name: tr('Deck|your deck of augments'), say: ready ? tr('Choose your powers') : tr('build your own'), go: onDecks },
    { card: 'QH', name: tr('Collection'), say: tr('themes and boards'), go: onCollection },
  ];
  return (
    <main className="home title">
      {settings.motion && <Drift />}
      <RewardsButton onClick={onRewards} />
      <NameButton name={name} className="home-name" onClick={() => setOpen('name')} />
      <GuideLink onClick={onGuide} />
      <div className="home-corner">
        <InstallButton />
        <button type="button" className="icon-btn" onClick={() => setOpen('settings')} aria-label={tr('Settings')}>⚙{'\uFE0E'}</button>
        <FullscreenButton />
      </div>
      <header className="title-top">
        <h1>{GAME_NAME}</h1>
        {resumable || bigOn ? (
          <div className="title-continue">
            {resumable && <button type="button" className="btn primary" onClick={onContinue}>{bigOn ? tr('Game') : tr('Continue game')}&ensp;{resumable.game.scores[0]}–{resumable.game.scores[1]}</button>}
            {bigOn && <button type="button" className="btn primary" onClick={onContinueBig}>{resumable ? tr('Table of {n}', { n: bigOn.scores.length }) : tr('Continue table of {n}', { n: bigOn.scores.length })}&ensp;{bigOn.scores[0]}</button>}
          </div>
        ) : <p className="tagline">{tr("We're still working on the name")}</p>}
      </header>
      <nav className="menu-hand" aria-label={tr('Main menu')}>
        {hand.map(({ card, name, say, go }) => (
          <button key={name} type="button" className="menu-card" onClick={go}>
            <span aria-hidden="true"><CardView card={parseCard(card)} flip={false} /></span>
            <span className="menu-name"><b>{name}</b> <small>{say}</small></span>
          </button>
        ))}
      </nav>

      {open === 'play' && (
        <Sheet label={tr('Play')} className="play-sheet" onClose={close}>
          <SheetHead title={tr('Play')} onClose={close} note={friend ? '' : table ? bigOn ? tr('This replaces your table of {n}', { n: bigOn.scores.length }) : ''
            : resumable ? tr('This replaces your game at {score}', { score: `${resumable.game.scores[0]}–${resumable.game.scores[1]}` }) : ''} />
          <LevelPicker label={tr('Who with')} value={friend ? 'friend' : level} openAll={settings.openAll} extra={[['friend', tr('Friends')]] as const} always={!friend}
            onChange={(v) => { setFriend(v === 'friend'); if (v !== 'friend') onSettings({ level: v }); }} />
          <Segmented label={tr('Players')} value={String(settings.players)} options={PLAYER_OPTIONS} onChange={(v) => onSettings({ players: Number(v) })} />
          <Segmented label={tr('Augments')} value={!settings.augments ? 'off' : settings.decks ? 'decks' : 'quick'} options={AUGMENT_OPTIONS}
            onChange={(v) => onSettings({ augments: v !== 'off', decks: v === 'decks' })} />
          <div className="play-foot">
            {settings.augments && settings.decks ? (
              <button type="button" className="deck-link" onClick={onDecks}>
                <b>{tr('Deck {n}', { n: mine.active + 1 })}</b>
                <span>{ready ? tr('{n} augments are ready', { n: DECK_SIZE }) : deck.length < DECK_SIZE ? tr('It has {n} of {all} augments, so the First deck is used', { n: deck.length, all: DECK_SIZE }) : tr('It has locked augments, so the First deck is used')}</span>
                <em>{tr('Change ›')}</em>
              </button>
            ) : <p className="muted small">{!settings.augments ? tr('Plain cribbage with no augments.') : table ? tr('Everyone gets a random deck.') : tr('Both players draw from one shared pile.')}</p>}
            <button type="button" className="btn primary" onClick={friend ? onFriend : onNew}>{friend ? table ? tr('Find your friends') : tr('Find your friend') : tr('Deal')}</button>
          </div>
        </Sheet>
      )}
      {open === 'learn' && (
        <Sheet label={tr('Learn')} className="learn-sheet" onClose={close}>
          <SheetHead title={tr('Learn')} onClose={close} />
          <div className="lesson-grid">
            {LESSONS.map((lesson, i) => {
              const known = learned.includes(lesson.id);
              return (
                <button key={lesson.id} type="button" className={`practice-card ${known ? 'known' : ''} ${i === LESSONS.findIndex((l) => !learned.includes(l.id)) ? 'next' : ''}`}
                  onClick={() => onLesson(lesson.id)}>
                  <b>{i + 1}. {trData(lesson.name)}</b>
                  {known && <em aria-label={tr('Done')}>✓</em>}
                </button>
              );
            })}
          </div>
          <div className="practice-row">
            {(['count', 'discard'] as const).map((drill) => (
              <button key={drill} type="button" className="practice-card" onClick={() => onPractice(drill)}>
                <b>{trData(DRILL_NAMES[drill])}</b>
                <em>{best[drill] > 0 ? tr('Best {score}', { score: best[drill] }) : tr('Not played yet')}</em>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {open === 'settings' && (
        <Sheet label={tr('Settings')} className="menu" onClose={close}>
          <SheetHead title={tr('Settings')} onClose={close} />
          <SettingsFields settings={settings} onChange={onSettings} online />
          <p className="home-links row">
            <button type="button" className="link" onClick={onStats}>{tr('Stats and boards')}</button>
            <button type="button" className="link" onClick={() => setOpen('feedback')}>{tr('Send feedback')}</button>
            {loadNotesReader() && <button type="button" className="link" onClick={onNotes}>{tr('Playtest notes')}</button>}
            <TestingLink onClick={() => setOpen('testing')} />
          </p>
          <p className="muted small row">
            {tr('Your game is saved on this device.')}
            {settings.shareStats && ` ${tr('Finished games, your best practice scores and your name go to the playtest stats and leaderboards.')}`}
            {' '}{tr('Version {build}', { build: BUILD })}
          </p>
        </Sheet>
      )}
      {open === 'testing' && <Testing settings={settings} onSettings={onSettings} onGame={onTestGame} onBig={onTestBig} onClose={close} />}
      {open === 'name' && <NameSheet onClose={() => { setName(loadName()); onNamed(); close(); }} />}
      {open === 'feedback' && <FeedbackSheet where="home" session={null} settings={settings} onClose={close} />}
    </main>
  );
}

export function SheetHead({ title, note, onClose }: { title: string; note?: string; onClose: () => void }) {
  return (
    <header className="sheet-head">
      <h2>{title}</h2>
      {note && <p className="muted small">{note}</p>}
      <button type="button" className="icon-btn" onClick={onClose} aria-label={tr('Close')}>✕</button>
    </header>
  );
}
