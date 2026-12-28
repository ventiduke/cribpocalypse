import { useCallback, useEffect, useReducer, useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { Guide, GuideGo } from './components/Guide';
import { Home, HomeOpen } from './components/Home';
import { houseDeck } from '../augments';
import { createBig } from '../big';
import { BigGameSaved, computerNames, loadBig, soloConfig } from './big';
import { BigSolo } from './components/BigGame';
import { BigTableGame } from './components/BigTableGame';
import { Collection } from './components/Collection';
import { Decks } from './components/Decks';
import { DiscardTrainer, Drill, SpeedCount } from './components/Practice';
import { Lesson } from './components/Lesson';
import { Lobby } from './components/Lobby';
import { Notes } from './components/Notes';
import { Stats } from './components/Stats';
import { TableGame } from './components/TableGame';
import { easier } from './levels';
import { applyLook } from './look';
import { setBuzz } from './native';
import { cardsOwned, payDrill, payGame } from './progress';
import { syncProfile } from './profile';
import { gameReport } from './report';
import { flushOutbox, newId, outboxWaiting, reportGame } from '../cloud';
import { cleanCode, isCode } from '../online';
import { Earned } from '../progress';
import { Rewards } from './components/Rewards';
import { HUMAN, Session, SessionAction, newSession, reduceSession } from './session';
import {
  AppState, Settings, loadApp, loadBest, markReported, randomSeed, playDeck, saveApp, saveBest, saveTables, wasReported, withTable, loadTables,
} from './storage';
import { Table } from './table';
import { TESTING } from './testing';
import { language, tr } from '../text';
import { speak } from './speak';

type Screen = 'home' | 'decks' | 'collection' | 'rewards' | 'game' | 'big' | 'bigtable' | 'stats' | 'notes' | 'guide' | 'lobby' | 'table' | 'lesson' | Drill;

/** A table code from a link someone shared. */
const joinCode = () => cleanCode(new URLSearchParams(location.search).get('join') ?? '');

/** The address that opens the playtest notes: the game's own, ending in #notes. */
const NOTES_HASH = '#notes';
/** And the one to send to testers, which opens their guide. */
const GUIDE_HASH = '#testers';

function firstScreen(): Screen {
  if (isCode(joinCode())) return 'lobby';
  if (TESTING && location.hash === GUIDE_HASH) return 'guide';
  return location.hash === NOTES_HASH ? 'notes' : 'home';
}

type AppAction =
  | { type: 'new'; seed: number; id: string; at: number; deck: string[] }
  | { type: 'load'; session: Session }
  | { type: 'session'; action: SessionAction }
  | { type: 'settings'; patch: Partial<Settings> };

function reduce(state: AppState, a: AppAction): AppState {
  switch (a.type) {
    case 'new':
    {
      const { augments, decks, level } = state.settings;
      const own = decks ? [a.deck, houseDeck(level, a.seed).cards] : null;
      return { ...state, easiest: undefined, session: newSession(a.seed, augments, a.id, a.at, HUMAN, false, own) };
    }
    case 'load':
      return { ...state, easiest: undefined, session: a.session };
    case 'session': {
      if (!state.session) return state;
      const session = reduceSession(state.session, a.action);
      if (session === state.session) return state;
      const easiest = a.action.type === 'ai' ? easier(state.easiest ?? a.action.level, a.action.level) : state.easiest;
      return { ...state, session, easiest };
    }
    case 'settings':
      return { ...state, settings: { ...state.settings, ...a.patch } };
  }
}

export function App() {
  const [state, dispatch] = useReducer(reduce, undefined, loadApp);
  // A shared link opens straight on joining its table.
  const [screen, setScreen] = useState<Screen>(firstScreen);
  const [table, setTable] = useState<Table | null>(null);
  const [best, setBest] = useState(loadBest);
  const [lesson, setLesson] = useState('');
  /** What the title screen opens with, and how often the player has changed their name on it. */
  const [homeAt, setHomeAt] = useState<HomeOpen>(null);
  const [named, setNamed] = useState(0);

  useEffect(() => saveApp(state), [state]);
  useEffect(() => setBuzz(state.settings.buzz), [state.settings.buzz]);
  const look = state.settings.look;
  useEffect(() => { applyLook(look); }, [look]);
  // Everything on the screen is said again once the words are here.
  const wanted = state.settings.language;
  const [, setSpoken] = useState(language());
  useEffect(() => { void speak(wanted).then(() => setSpoken(language())); }, [wanted]);

  // Notes written without a connection go out when the game next opens, or comes back online.
  useEffect(() => {
    const send = () => {
      if (outboxWaiting()) void flushOutbox().catch(() => undefined);
    };
    send();
    window.addEventListener('online', send);
    return () => window.removeEventListener('online', send);
  }, []);

  // Lets automated browser tests read the game state.
  useEffect(() => {
    (window as unknown as { __crib?: unknown }).__crib = state.session;
  }, [state.session]);

  // A finished game is reported once, if the player shares stats.
  const session = state.session;
  const over = session?.game.phase === 'gameOver';
  const share = state.settings.shareStats;
  useEffect(() => {
    if (!session || !over || !share || wasReported(session.gameId)) return;
    const report = gameReport(session, state.settings, Date.now());
    if (!report) return;
    markReported(session.gameId);
    void reportGame(session.gameId, report).catch(() => undefined);
    // Runs only when a game ends, or the player changes their mind about sharing.
  }, [over, share, session?.gameId]);

  // It also earns points, once.
  const [earned, setEarned] = useState<{ game: string; what: Earned } | null>(null);
  const { level, openAll } = state.settings;
  useEffect(() => {
    if (!session || !over) return;
    const what = payGame(session, state.easiest ?? level, openAll);
    if (what) setEarned({ game: session.gameId, what });
    // Runs only when a game ends.
  }, [over, session?.gameId]);

  const sessionDispatch = useCallback((action: SessionAction) => dispatch({ type: 'session', action }), []);
  const onSettings = useCallback((patch: Partial<Settings>) => dispatch({ type: 'settings', patch }), []);
  const newGame = useCallback(() => {
    dispatch({ type: 'new', seed: randomSeed(), id: newId(), at: Date.now(), deck: playDeck(cardsOwned(openAll)) });
    setScreen('game');
  }, [openAll]);
  /** The big table in play, or the one to carry on with. */
  const [big, setBig] = useState<BigGameSaved | null>(null);
  const newBig = useCallback(() => {
    const seed = randomSeed();
    const { settings } = state;
    setBig({
      id: newId(), names: [tr('You'), ...computerNames(seed, settings.players - 1)],
      state: createBig(soloConfig(settings, seed, playDeck(cardsOwned(settings.openAll)))),
    });
    setScreen('big');
  }, [state.settings]);
  const goHome = useCallback(() => {
    // The address has done its work: a reload should come back to the title screen.
    if ([NOTES_HASH, GUIDE_HASH].includes(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    setHomeAt(null);
    setScreen('home');
  }, []);
  /** Sets a tester up to try what the guide has just told them about. */
  const fromGuide = useCallback((where: GuideGo) => {
    goHome();
    if (where === 'deck') { setScreen('decks'); return; }
    if (where === 'plain') onSettings({ players: 2, augments: false });
    if (where === 'augments') onSettings({ players: 2, augments: true, decks: true });
    if (where === 'big') onSettings({ players: 5 });
    setHomeAt(where === 'tools' ? 'testing' : where === 'learn' || where === 'feedback' ? where : 'play');
  }, [goHome, onSettings]);
  const sit = useCallback((seated: Table) => {
    saveTables(withTable(loadTables(), seated.code, seated.openedAt || Date.now()));
    // The link has done its work: a reload should come back to the title screen.
    if (location.search.includes('join=')) history.replaceState(null, '', location.pathname);
    setTable(seated);
    setScreen('table');
  }, []);
  const [bigCode, setBigCode] = useState('');
  const sitBig = useCallback((code: string) => {
    if (location.search.includes('join=')) history.replaceState(null, '', location.pathname);
    setBigCode(code);
    setScreen('bigtable');
  }, []);
  const onCountBest = useCallback((score: number) => setBest((b) => (score > b.count ? { ...b, count: score } : b)), []);
  const onDiscardBest = useCallback((score: number) => setBest((b) => (score > b.discard ? { ...b, discard: score } : b)), []);
  useEffect(() => {
    saveBest(best);
    payDrill({ speedCount: best.count, discardTrainer: best.discard });
  }, [best]);
  // A new practice best, or a new name, goes on the boards.
  useEffect(() => { void syncProfile(best, share); }, [best, share, screen, named]);

  if (screen === 'count') {
    return <SpeedCount sound={state.settings.sound} best={best.count} onBest={onCountBest} onExit={goHome} />;
  }
  if (screen === 'discard') {
    return <DiscardTrainer sound={state.settings.sound} best={best.discard} onBest={onDiscardBest} onExit={goHome} />;
  }

  if (screen === 'lesson') {
    return <Lesson key={lesson} id={lesson} settings={state.settings} onSettings={onSettings} onLesson={setLesson} onExit={() => { goHome(); setHomeAt('learn'); }} />;
  }
  if (screen === 'decks') return <Decks openAll={openAll} onExit={goHome} />;
  if (screen === 'rewards') return <Rewards openAll={openAll} onExit={goHome} />;
  if (screen === 'collection') {
    return <Collection look={look} sound={state.settings.sound} openAll={openAll} onLook={(chosen) => onSettings({ look: chosen })} onExit={goHome} />;
  }
  if (screen === 'stats') return <Stats best={best} share={state.settings.shareStats} onExit={goHome} />;
  if (screen === 'notes') return <Notes onExit={goHome} />;
  if (screen === 'guide') return <Guide settings={state.settings} onGo={fromGuide} onExit={goHome} />;
  if (screen === 'lobby') return <Lobby settings={state.settings} onSettings={onSettings} code={joinCode()} onSeated={sit} onBig={sitBig} onExit={goHome} />;
  if (screen === 'table' && table) {
    return <TableGame key={table.code} table={table} settings={state.settings} onSettings={onSettings} onHome={goHome} />;
  }

  if (screen === 'bigtable') return <BigTableGame key={bigCode} code={bigCode} settings={state.settings} onSettings={onSettings} onHome={goHome} />;
  if (screen === 'big' && big) {
    return <BigSolo key={big.id} start={big} settings={state.settings} onSettings={onSettings} onNewGame={newBig} onHome={goHome} />;
  }

  if (screen === 'home' || !state.session) {
    const savedBig = loadBig();
    return (
      <Home settings={state.settings} saved={state.session} best={best} onSettings={onSettings}
        onNew={state.settings.players > 2 ? newBig : newGame} onContinue={() => setScreen('game')}
        big={savedBig} onContinueBig={() => { setBig(savedBig); setScreen('big'); }} onPractice={setScreen}
        start={homeAt} onGuide={() => setScreen('guide')} onNamed={() => setNamed((n) => n + 1)} onLesson={(id) => { setLesson(id); setScreen('lesson'); }}
        onStats={() => setScreen('stats')} onNotes={() => setScreen('notes')} onFriend={() => setScreen('lobby')}
        onDecks={() => setScreen('decks')} onCollection={() => setScreen('collection')} onRewards={() => setScreen('rewards')}
        onTestGame={(made) => { dispatch({ type: 'load', session: made }); setScreen('game'); }} onTestBig={(made) => { setBig(made); setScreen('big'); }} />
    );
  }
  return (
    <GameScreen earned={earned?.game === state.session.gameId ? earned.what : undefined} session={state.session} settings={state.settings} dispatch={sessionDispatch}
      onSettings={onSettings} onNewGame={newGame} onHome={goHome} />
  );
}
