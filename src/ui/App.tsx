import { useCallback, useEffect, useReducer, useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { Home } from './components/Home';
import { DiscardTrainer, Drill, SpeedCount } from './components/Practice';
import { flushOutbox, outboxWaiting } from '../cloud';
import { SessionAction, newSession, reduceSession } from './session';
import { AppState, Settings, loadApp, loadBest, randomSeed, saveApp, saveBest } from './storage';

type Screen = 'home' | 'game' | Drill;

type AppAction =
  | { type: 'new'; seed: number }
  | { type: 'session'; action: SessionAction }
  | { type: 'settings'; patch: Partial<Settings> };

function reduce(state: AppState, a: AppAction): AppState {
  switch (a.type) {
    case 'new':
      return { ...state, session: newSession(a.seed, state.settings.augments) };
    case 'session': {
      if (!state.session) return state;
      const session = reduceSession(state.session, a.action);
      return session === state.session ? state : { ...state, session };
    }
    case 'settings':
      return { ...state, settings: { ...state.settings, ...a.patch } };
  }
}

export function App() {
  const [state, dispatch] = useReducer(reduce, undefined, loadApp);
  const [screen, setScreen] = useState<Screen>('home');
  const [best, setBest] = useState(loadBest);

  useEffect(() => saveApp(state), [state]);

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

  const sessionDispatch = useCallback((action: SessionAction) => dispatch({ type: 'session', action }), []);
  const onSettings = useCallback((patch: Partial<Settings>) => dispatch({ type: 'settings', patch }), []);
  const newGame = useCallback(() => {
    dispatch({ type: 'new', seed: randomSeed() });
    setScreen('game');
  }, []);
  const goHome = useCallback(() => setScreen('home'), []);
  const onCountBest = useCallback((score: number) => setBest((b) => (score > b.count ? { ...b, count: score } : b)), []);
  const onDiscardBest = useCallback((score: number) => setBest((b) => (score > b.discard ? { ...b, discard: score } : b)), []);
  useEffect(() => saveBest(best), [best]);

  if (screen === 'count') {
    return <SpeedCount sound={state.settings.sound} best={best.count} onBest={onCountBest} onExit={goHome} />;
  }
  if (screen === 'discard') {
    return <DiscardTrainer sound={state.settings.sound} best={best.discard} onBest={onDiscardBest} onExit={goHome} />;
  }

  if (screen === 'home' || !state.session) {
    return (
      <Home settings={state.settings} saved={state.session} best={best} onSettings={onSettings}
        onNew={newGame} onContinue={() => setScreen('game')} onPractice={setScreen} />
    );
  }
  return (
    <GameScreen session={state.session} settings={state.settings} dispatch={sessionDispatch}
      onSettings={onSettings} onNewGame={newGame} onHome={goHome} />
  );
}
