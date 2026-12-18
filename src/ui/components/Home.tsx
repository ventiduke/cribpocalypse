import { Session } from '../session';
import { Settings } from '../storage';
import { SettingsFields } from './panels';

interface Props {
  settings: Settings;
  saved: Session | null;
  onSettings: (patch: Partial<Settings>) => void;
  onNew: () => void;
  onContinue: () => void;
}

export function Home({ settings, saved, onSettings, onNew, onContinue }: Props) {
  const resumable = saved && saved.game.phase !== 'gameOver';
  return (
    <main className="home">
      <div className="home-card">
        <div className="home-pips" aria-hidden="true">{'♠\uFE0E ♥\uFE0E ♦\uFE0E ♣\uFE0E'}</div>
        <h1>Cribpocalypse</h1>
        <p className="tagline">Cribbage to 121 against the house, with augment cards that bend the rules.</p>
        <div className="home-fields">
          <SettingsFields settings={settings} onChange={onSettings} newGame />
        </div>
        <div className="home-actions">
          {resumable && (
            <button type="button" className="btn primary" onClick={onContinue}>
              Continue game ({saved.game.scores[0]}–{saved.game.scores[1]})
            </button>
          )}
          <button type="button" className={`btn ${resumable ? '' : 'primary'}`} onClick={onNew}>New game</button>
        </div>
        <p className="muted small">Prototype build. Your game is saved on this device.</p>
      </div>
    </main>
  );
}
