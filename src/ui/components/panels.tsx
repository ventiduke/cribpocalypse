import { ReactNode, useEffect, useRef, useState } from 'react';
import { AI_LEVELS, AiLevel } from '../../ai';
import { Card } from '../../engine/cards';
import { GameState, skunkLevel } from '../../engine/game';
import { CountedEvent, HUMAN, LogEntry, NAMES, PlayerStats, RoundStats, possessive } from '../session';
import { Settings, Speed } from '../storage';
import { CardView } from './Card';

export function Sheet({ children, className, onClose, label }: {
  children: ReactNode; className?: string; onClose?: () => void; label: string;
}) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className={`sheet ${className ?? ''}`} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ cut for deal

export function CutPanel({ cuts, dealer, onCut, onDeal }: {
  cuts: Card[] | null; dealer: number; onCut: () => void; onDeal: () => void;
}) {
  return (
    <Sheet label="Cut for deal" className="cut-panel">
      <h2>Cut for the deal</h2>
      {cuts ? (
        <>
          <div className="cut-cards">
            {[HUMAN, 1].map((seat) => (
              <figure key={seat} className={seat === dealer ? 'low' : ''}>
                <CardView card={cuts[seat]} flip={false} />
                <figcaption>{NAMES[seat]}</figcaption>
              </figure>
            ))}
          </div>
          <p>{dealer === HUMAN ? 'Low card deals. The first crib is yours.' : 'Low card deals. The first crib is your opponent\'s.'}</p>
          <button type="button" className="btn primary" onClick={onDeal}>Deal</button>
        </>
      ) : (
        <>
          <p>Low card deals first and gets the first crib.</p>
          <button type="button" className="btn primary" onClick={onCut}>Cut the deck</button>
        </>
      )}
    </Sheet>
  );
}

// ------------------------------------------------------------ counting a hand

export function CountPanel({ event, stepMs, onRevealed, onContinue }: {
  event: CountedEvent; stepMs: number; onRevealed: () => void; onContinue: () => void;
}) {
  const items = event.breakdown.items;
  const [shown, setShown] = useState(0);
  const done = shown >= items.length;
  const listRef = useRef<HTMLOListElement>(null);

  // Reveal one item at a time.
  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => setShown((n) => n + 1), shown === 0 ? stepMs * 1.2 : stepMs);
    return () => clearTimeout(t);
  }, [shown, done, stepMs]);

  useEffect(() => {
    if (done) onRevealed();
  }, [done, onRevealed]);

  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [shown]);

  const current = !done && shown > 0 ? items[shown - 1] : null;
  const lit = new Set(current ? current.cards.map((c) => c.id) : []);
  const running = items.slice(0, shown).reduce((sum, i) => sum + i.points, 0);
  const title = `${possessive(event.player)} ${event.what}`;

  return (
    <div className="overlay count-overlay" onClick={() => (done ? onContinue() : setShown(items.length))}>
      <div className="sheet count-panel" role="dialog" aria-label={`Counting ${title}`} onClick={(e) => e.stopPropagation()}>
        <div className="count-cards">
          <h2>{title}</h2>
          <div className="count-row">
            {event.cards.map((card) => (
              <CardView key={card.id} card={card} highlight={lit.has(card.id)} dimmed={!!current && !lit.has(card.id)} />
            ))}
            <span className="count-plus">+</span>
            <CardView card={event.starter} flip={false} className="starter-copy"
              highlight={lit.has(event.starter.id)} dimmed={!!current && !lit.has(event.starter.id)} />
          </div>
        </div>
        <div className="count-score">
          <ol ref={listRef} className="count-items">
            {items.slice(0, shown).map((item, i) => (
              <li key={i} className={i === shown - 1 && !done ? 'now' : ''}>
                <span>{item.label}</span><b>{item.points}</b>
              </li>
            ))}
            {items.length === 0 && <li className="none"><span>Nothing this time</span><b>0</b></li>}
          </ol>
          <div className="count-total">
            <span>{done ? 'Total' : 'So far'}</span>
            <b key={running}>{done ? event.breakdown.total : running}</b>
          </div>
          <button type="button" className="btn primary" onClick={() => (done ? onContinue() : setShown(items.length))}>
            {done ? 'Continue' : 'Skip'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ round summary

export function RoundSummary({ game, round, onNext }: {
  game: GameState; round: RoundStats[]; onNext: () => void;
}) {
  const rows: [string, (r: RoundStats) => number][] = [
    ['Pegging', (r) => r.pegging],
    ['Hand', (r) => r.hand],
    ['Crib', (r) => r.crib],
  ];
  return (
    <Sheet label="Round summary" className="summary">
      <h2>Round {game.round}</h2>
      <table>
        <thead><tr><th /><th>You</th><th>Opponent</th></tr></thead>
        <tbody>
          {rows.map(([label, get]) => (
            <tr key={label}><th>{label}</th><td>{get(round[0])}</td><td>{get(round[1])}</td></tr>
          ))}
          <tr className="sum">
            <th>This round</th>
            {round.map((r, i) => <td key={i}>+{r.pegging + r.hand + r.crib}</td>)}
          </tr>
          <tr className="total"><th>Score</th><td>{game.scores[0]}</td><td>{game.scores[1]}</td></tr>
        </tbody>
      </table>
      <p className="muted">{game.dealer === HUMAN ? 'Your opponent deals next.' : 'You deal next.'}</p>
      <button type="button" className="btn primary" onClick={onNext}>Next round</button>
    </Sheet>
  );
}

// ------------------------------------------------------------ game over

export function GameOver({ game, stats, onAgain, onHome }: {
  game: GameState; stats: PlayerStats[]; onAgain: () => void; onHome: () => void;
}) {
  const won = game.winner === HUMAN;
  const loser = won ? 1 : 0;
  const skunk = skunkLevel(game.scores[loser], game.config.target);
  const avg = (total: number, n: number) => (n ? (total / n).toFixed(1) : '–');
  const rows: [string, (p: PlayerStats) => string | number][] = [
    ['Pegging', (p) => p.pegging],
    ['Hands', (p) => p.hands],
    ['Cribs', (p) => p.cribs],
    ['Average hand', (p) => avg(p.hands, p.handsCounted)],
    ['Average crib', (p) => avg(p.cribs, p.cribsCounted)],
    ['Best hand', (p) => p.bestHand],
  ];
  return (
    <Sheet label="Game over" className={`gameover ${won ? 'won' : 'lost'}`}>
      <p className="eyebrow">{game.round} rounds</p>
      <h2>{won ? 'You win' : 'Opponent wins'}</h2>
      <p className="final">{game.scores[0]} – {game.scores[1]}</p>
      {skunk > 0 && <p className="skunk">{skunk === 2 ? 'Double skunk' : 'Skunk'}: {won ? 'they' : 'you'} finished under {skunk === 2 ? 61 : 91}.</p>}
      <table>
        <thead><tr><th /><th>You</th><th>Opponent</th></tr></thead>
        <tbody>
          {rows.map(([label, get]) => (
            <tr key={label}><th>{label}</th><td>{get(stats[0])}</td><td>{get(stats[1])}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <button type="button" className="btn" onClick={onHome}>Title screen</button>
        <button type="button" className="btn primary" onClick={onAgain}>Play again</button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------ settings

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void;
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value}
            className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

const LEVEL_NAMES: Record<AiLevel, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const LEVEL_OPTIONS = AI_LEVELS.map((l) => [l, LEVEL_NAMES[l]] as const);
const SPEED_OPTIONS = [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']] as const;
const ON_OFF = [['on', 'On'], ['off', 'Off']] as const;

export function SettingsFields({ settings, onChange }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void;
}) {
  return (
    <>
      <Segmented label="Opponent" value={settings.level} options={LEVEL_OPTIONS} onChange={(level) => onChange({ level })} />
      <Segmented label="Speed" value={settings.speed} options={SPEED_OPTIONS} onChange={(speed: Speed) => onChange({ speed })} />
      <Segmented label="Sound" value={settings.sound ? 'on' : 'off'} options={ON_OFF} onChange={(v) => onChange({ sound: v === 'on' })} />
      <Segmented label="Scoring hints" value={settings.hints ? 'on' : 'off'} options={ON_OFF} onChange={(v) => onChange({ hints: v === 'on' })} />
    </>
  );
}

export function Menu({ settings, onChange, onClose, onNew, onHome }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void;
  onClose: () => void; onNew: () => void; onHome: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <Sheet label="Menu" className="menu" onClose={onClose}>
      <h2>Menu</h2>
      <SettingsFields settings={settings} onChange={onChange} />
      <div className="row">
        <button type="button" className="btn" onClick={onHome}>Title screen</button>
        {confirm
          ? <button type="button" className="btn danger" onClick={onNew}>Abandon this game?</button>
          : <button type="button" className="btn" onClick={() => setConfirm(true)}>New game</button>}
        <button type="button" className="btn primary" onClick={onClose}>Resume</button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------ log

export function LogDrawer({ log, onClose }: { log: LogEntry[]; onClose: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView(), []);
  return (
    <div className="overlay drawer-overlay" onClick={onClose}>
      <aside className="drawer" aria-label="Game log" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Game log</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close log">✕</button>
        </header>
        <div className="log">
          {log.length === 0 && <p className="muted">Nothing has happened yet.</p>}
          {log.map((entry) => (
            <div key={entry.id} className={`log-entry ${entry.kind} ${entry.player === undefined ? '' : `p${entry.player}`}`}>
              {entry.text}
              {entry.detail && entry.detail.length > 0 && (
                <ul>{entry.detail.map((line, i) => <li key={i}>{line}</li>)}</ul>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
      </aside>
    </div>
  );
}
