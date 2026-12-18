import { useCallback, useEffect, useReducer, useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { Home } from './components/Home';
import { SessionAction, newSession, reduceSession } from './session';
import { AppState, Settings, loadApp, randomSeed, saveApp } from './storage';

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
  const [playing, setPlaying] = useState(false);

  useEffect(() => saveApp(state), [state]);

  // Lets automated browser tests read the game state.
  useEffect(() => {
    (window as unknown as { __crib?: unknown }).__crib = state.session;
  }, [state.session]);

  const sessionDispatch = useCallback((action: SessionAction) => dispatch({ type: 'session', action }), []);
  const onSettings = useCallback((patch: Partial<Settings>) => dispatch({ type: 'settings', patch }), []);
  const newGame = useCallback(() => {
    dispatch({ type: 'new', seed: randomSeed() });
    setPlaying(true);
  }, []);

  if (!playing || !state.session) {
    return (
      <Home settings={state.settings} saved={state.session} onSettings={onSettings}
        onNew={newGame} onContinue={() => setPlaying(true)} />
    );
  }
  return (
    <GameScreen session={state.session} settings={state.settings} dispatch={sessionDispatch}
      onSettings={onSettings} onNewGame={newGame} onHome={() => setPlaying(false)} />
  );
}
