import { Earned, levelLock } from '../../progress';
import { EarnedLine } from './Rewards';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { AI_LEVELS, AiLevel } from '../../ai';
import { ActiveEffect, AugmentDef, HeldAugment, WindowId, augmentDef, isHouseRule } from '../../augments';
import { Card, cardText } from '../../engine/cards';
import { GameState, skunkLevel } from '../../engine/game';
import { cssUrl, sharedPicture, useArt } from '../look';
import { CountedEvent, LogEntry, PlayerStats, RoundStats, countOf, cribOf, nameOf } from '../session';
import { LEVEL_NAMES, LEVEL_OPTIONS, levelsOpen } from '../levels';
import { inApp } from '../native';
import { loadProgress } from '../progress';
import { Settings, Speed } from '../storage';
import { CardView } from './Card';
import { Meter } from './Preview';
import { LANGUAGES, LanguageCode, language, msg, tr, trData, trLabel, trn } from '../../text';

export function Sheet({ children, className, onClose, label }: {
  children: ReactNode; className?: string; onClose?: () => void; label: string;
}) {
  return (
    <div className="overlay" data-back={onClose && ''} onClick={onClose}>
      <div className={`sheet ${className ?? ''}`} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ cut for deal

/**
 * The pack spread face down. Each card is its own button, so the one tapped
 * is the one cut: the order was fixed before the spread was shown.
 */
export function CutLine({ count, onPick, label }: { count: number; onPick: (index: number) => void; label: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const pick = (index: number) => {
    if (picked !== null) return;
    setPicked(index);
    // A beat to see the card lift before it turns.
    setTimeout(() => onPick(index), 260);
  };
  return (
    <div className={`cut-line ${picked !== null ? 'done' : ''}`} role="group" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <button key={i} type="button" className={`cut-pick ${picked === i ? 'picked' : ''}`}
          aria-label={tr('Card {n} of {all}', { n: i + 1, all: count })} onClick={() => pick(i)}>
          <span className="card back" />
        </button>
      ))}
    </div>
  );
}

export function CutPanel({ me, cuts, tied, dealer, pack, onPick, onDeal }: {
  me: number;
  /** The cards cut, once both players have cut. */
  cuts: Card[] | null;
  /** True when those cards tied and everyone cuts again. */
  tied: boolean;
  dealer: number;
  /** How many cards are in the spread. */
  pack: number;
  onPick: (index: number) => void; onDeal: () => void;
}) {
  const shown = cuts && (
    <div className="cut-cards">
      {[me, 1 - me].map((seat) => (
        <figure key={seat} className={!tied && seat === dealer ? 'low' : ''}>
          <CardView card={cuts[seat]} flip={false} />
          <figcaption>{nameOf(seat, me)}</figcaption>
        </figure>
      ))}
    </div>
  );
  return (
    <Sheet label={tr('Cut for deal')} className="cut-panel">
      <h2>{tr('Cut for the deal')}</h2>
      {cuts && !tied ? (
        <>
          {shown}
          <p>{dealer === me ? tr('The lowest card deals, so the first crib is yours.') : tr("The lowest card deals, so the first crib is your opponent's.")}</p>
          <button type="button" className="btn primary" onClick={onDeal}>{tr('Deal')}</button>
        </>
      ) : (
        <>
          {tied && shown}
          <p>{tied ? tr("It's a tie. Tap any card to cut again.") : tr('The player with the lowest card deals first and gets the first crib. Tap any card to cut.')}</p>
          <CutLine key={cuts ? cuts.map((c) => c.id).join() : 'first'} count={pack} onPick={onPick} label={tr('The deck, face down')} />
        </>
      )}
    </Sheet>
  );
}

/** The non-dealer cuts the starter: the undealt cards spread face down. */
export function StarterCut({ count, onPick }: { count: number; onPick: (index: number) => void }) {
  return (
    <Sheet label={tr('Cut the deck')} className="cut-panel">
      <h2>{tr('Cut the deck')}</h2>
      <p>{tr("It's your turn to cut. Tap any card to turn it up.")}</p>
      <CutLine count={count} onPick={onPick} label={tr('The deck, face down')} />
    </Sheet>
  );
}

// ------------------------------------------------------------ counting a hand

export function CountPanel({ me, event, stepMs, recut, onRevealed, onContinue }: {
  me: number; event: CountedEvent; stepMs: number;
  /** The starter shown was cut for the crib alone by an augment. */
  recut?: boolean;
  onRevealed: () => void; onContinue: () => void;
}) {
  const items = event.breakdown.items;
  const [shown, setShown] = useState(0);
  const done = shown >= items.length;

  // Reveal one item at a time.
  useEffect(() => {
    if (done) return;
    const t = setTimeout(() => setShown((n) => n + 1), shown === 0 ? stepMs * 1.2 : stepMs);
    return () => clearTimeout(t);
  }, [shown, done, stepMs]);

  useEffect(() => {
    if (done) onRevealed();
  }, [done, onRevealed]);

  const current = !done && shown > 0 ? items[shown - 1] : null;
  const lit = new Set(current ? current.cards.map((c) => c.id) : []);
  const running = items.slice(0, shown).reduce((sum, i) => sum + i.points, 0);
  const title = countOf(event.player, event.what, me);
  const wide = event.cards.length + event.starters.length > 5;

  // Like items share a chip ("Fifteen ×3"), so even a big hand fits without scrolling.
  const chips: { label: string; count: number; points: number; aug: boolean; now: boolean }[] = [];
  items.slice(0, shown).forEach((item, i) => {
    const now = i === shown - 1 && !done;
    const same = chips.find((c) => c.label === item.label);
    if (same) {
      same.count += 1;
      same.points += item.points;
      same.now ||= now;
    } else {
      chips.push({ label: item.label, count: 1, points: item.points, aug: item.kind === 'augment' || item.byRule !== undefined, now });
    }
  });

  return (
    <div className="overlay count-overlay" onClick={() => (done ? onContinue() : setShown(items.length))}>
      <div className={`sheet count-panel ${wide ? 'wide' : ''}`} role="dialog" aria-label={tr('Counting {title}', { title })} onClick={(e) => e.stopPropagation()}>
        <div className="count-head">
          <h2>{title}</h2>
          <div className="count-total">
            <span>{done ? tr('Total') : tr('So far')}</span>
            <b key={running}>{done ? event.breakdown.total : running}</b>
          </div>
          {recut && <p className="recut-note">{tr('Recut gave the crib its own top card.')}</p>}
          {event.starters.length === 0 && <p className="recut-note">{tr('This hand kept five cards, so the top card does not count.')}</p>}
        </div>
        <div className="count-row">
          {event.cards.map((card) => (
            <CardView key={card.id} card={card} highlight={lit.has(card.id)} dimmed={!!current && !lit.has(card.id)} />
          ))}
          {event.starters.length > 0 && <span className="count-plus">+</span>}
          {event.starters.map((card) => (
            <CardView key={card.id} card={card} flip={false} className="starter-copy"
              highlight={lit.has(card.id)} dimmed={!!current && !lit.has(card.id)} />
          ))}
        </div>
        <ol className="count-items">
          {chips.map((chip) => (
            <li key={chip.label} className={`${chip.now ? 'now' : ''} ${chip.aug ? 'aug' : ''}`}>
              <span>{trLabel(chip.label)}{chip.count > 1 ? ` ×${chip.count}` : ''}</span><b>{chip.points}</b>
            </li>
          ))}
          {items.length === 0 && <li className="none"><span>{tr('Nothing this time')}</span><b>0</b></li>}
        </ol>
        <button type="button" className="btn primary" onClick={() => (done ? onContinue() : setShown(items.length))}>
          {done ? tr('Continue') : tr('Skip')}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ round summary

export function RoundSummary({ me, game, round, onNext }: {
  me: number; game: GameState; round: RoundStats[]; onNext: () => void;
}) {
  const rows: [string, (r: RoundStats) => number][] = [
    [tr('Pegging'), (r) => r.pegging],
    [tr('Hand'), (r) => r.hand],
    [tr('Crib'), (r) => r.crib],
  ];
  return (
    <Sheet label={tr('Round summary')} className="summary">
      <h2>{tr('Round {round}', { round: game.round })}</h2>
      <table>
        <thead><tr><th /><th>{tr('You')}</th><th>{tr('Opponent')}</th></tr></thead>
        <tbody>
          {rows.map(([label, get]) => (
            <tr key={label}><th>{label}</th><td>{get(round[me])}</td><td>{get(round[1 - me])}</td></tr>
          ))}
          <tr className="sum">
            <th>{tr('This round')}</th>
            {[me, 1 - me].map((seat) => <td key={seat}>+{round[seat].pegging + round[seat].hand + round[seat].crib}</td>)}
          </tr>
          <tr className="total"><th>{tr('Score')}</th><td>{game.scores[me]}</td><td>{game.scores[1 - me]}</td></tr>
        </tbody>
      </table>
      <p className="muted small">{game.dealer === me ? tr('Your opponent deals next.') : tr('You deal next.')}</p>
      <button type="button" className="btn primary" onClick={onNext}>{tr('Next round')}</button>
    </Sheet>
  );
}

// ------------------------------------------------------------ game over

export function GameOver({ me, earned, game, stats, augments, again = tr('Play again'), left, onAgain, onHome, onFeedback }: {
  /** At a shared table that has closed: why. There is nobody to play again with. */
  left?: string;
  me: number; earned?: Earned; again?: string; game: GameState; stats: PlayerStats[]; augments: boolean;
  onAgain: () => void; onHome: () => void; onFeedback: () => void;
}) {
  const won = game.winner === me;
  const loser = won ? 1 - me : me;
  const skunk = skunkLevel(game.scores[loser], game.config.target);
  const avg = (total: number, n: number) => (n ? (total / n).toFixed(1) : '–');
  const rows: [string, (p: PlayerStats) => string | number][] = [
    [tr('Pegging'), (p) => p.pegging],
    [tr('Hands'), (p) => p.hands],
    [tr('Cribs'), (p) => p.cribs],
    [tr('Average hand'), (p) => avg(p.hands, p.handsCounted)],
    [tr('Average crib'), (p) => avg(p.cribs, p.cribsCounted)],
    [tr('Best hand'), (p) => p.bestHand],
    ...(augments ? [[tr('Augments played'), (p: PlayerStats) => p.augmentsPlayed] as [string, (p: PlayerStats) => number]] : []),
  ];
  return (
    <Sheet label={tr('Game over')} className={`gameover ${won ? 'won' : 'lost'}`}>
      <div className="gameover-head">
        <p className="eyebrow">{trn(game.round, '{n} round', '{n} rounds')}</p>
        <h2>{won ? tr('You win') : tr('Opponent wins')}</h2>
        <p className="final">{game.scores[me]} – {game.scores[1 - me]}</p>
        {game.playOut && game.reached.length > 0 && (
          <p className="muted small">
            {tr('Everything was counted before the winner was called.')} {game.reached[0] === me ? tr('You reached {target} first.', { target: game.config.target }) : tr('Your opponent reached {target} first.', { target: game.config.target })}
          </p>
        )}
        {skunk > 0 && <p className="skunk">{skunk === 2 ? tr('Double skunk') : tr('Skunk')}: {won ? tr('they finished under {n}.', { n: skunk === 2 ? 61 : 91 }) : tr('you finished under {n}.', { n: skunk === 2 ? 61 : 91 })}</p>}
      </div>
      {earned && <EarnedLine earned={earned} />}
      {left !== undefined && <p className="muted small left-note" role="status">{left}</p>}
      <table>
        <thead><tr><th /><th>{tr('You')}</th><th>{tr('Opponent')}</th></tr></thead>
        <tbody>
          {rows.map(([label, get]) => (
            <tr key={label}><th>{label}</th><td>{get(stats[me])}</td><td>{get(stats[1 - me])}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <button type="button" data-back="" className="btn" onClick={onHome}>{tr('Title screen')}</button>
        <button type="button" className="btn" onClick={onFeedback}>{tr('Send feedback')}</button>
        {left === undefined && <button type="button" className="btn primary" onClick={onAgain}>{again}</button>}
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------ settings

export function Segmented<T extends string>({ label, value, options, onChange, locked, note }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void;
  /** Choices shown with a lock. They can still be tapped, to be told what opens them. */
  locked?: ReadonlySet<T>;
  /** Something to say beside the label. */
  note?: ReactNode;
}) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {note}
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value}
            className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
            {locked?.has(v) && <img className="pin" src={sharedPicture('lock')} alt={tr('Locked.')} />}{trData(text)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** How strong the computer is. The harder levels are opened by winning, and `extra` choices can stand beside them. */
export function LevelPicker<T extends string = never>({ label, value, openAll, extra = [], always = false, onChange }: {
  label: string; value: AiLevel | T; openAll: boolean; extra?: readonly (readonly [T, string])[];
  /** Says what opens the next level without being asked. */
  always?: boolean;
  onChange: (value: AiLevel | T) => void;
}) {
  const [asked, setAsked] = useState<AiLevel | null>(null);
  const open = levelsOpen(openAll);
  const locked = new Set<AiLevel | T>(AI_LEVELS.filter((level) => !open.has(level)));
  const about = asked && locked.has(asked) ? asked : always ? AI_LEVELS.find((level) => locked.has(level)) : undefined;
  const lock = about && levelLock(about, loadProgress().wins);
  return (
    <Segmented<AiLevel | T> label={label} value={value} options={[...LEVEL_OPTIONS, ...extra]} locked={locked}
      note={lock && (
        <span className="field-note" role="status">
          {trn(lock.wins, 'Beat {level} {n} time to unlock {next}', 'Beat {level} {n} times to unlock {next}', { level: trData(LEVEL_NAMES[lock.beat as AiLevel]), next: trData(LEVEL_NAMES[about]) })}
          <Meter done={lock.done} of={lock.wins} />
        </span>
      )}
      onChange={(v) => {
        if (locked.has(v)) setAsked(v as AiLevel);
        else { setAsked(null); onChange(v); }
      }} />
  );
}
const SPEED_OPTIONS = [['slow', msg('Slow')], ['normal', msg('Normal')], ['fast', msg('Fast')]] as const;
const ON_OFF = [['on', msg('On')], ['off', msg('Off')]] as const;

/** Each player's own deck, one shared pile, or plain cribbage. */
export const AUGMENT_OPTIONS = [['decks', msg('My deck')], ['quick', msg('Quick')], ['off', msg('Off')]] as const;

export function SettingsFields({ settings, onChange, online }: {
  settings: Settings; onChange: (patch: Partial<Settings>) => void;
  /** At a table with another player, or outside a game: the AI's level does not apply. */
  online?: boolean;
}) {
  const speech = (
    <label className="field">
      <span className="field-label">{tr('Language')}</span>
      <select className="pick" value={language()} onChange={(e) => onChange({ language: e.target.value as LanguageCode })}>
        {LANGUAGES.map(({ code, name }) => <option key={code} value={code} lang={code}>{name}</option>)}
      </select>
    </label>
  );
  const level = (
    <LevelPicker label={tr('Opponent')} value={settings.level} openAll={settings.openAll} onChange={(level) => onChange({ level })} />
  );
  const comfort = (
    <>
      <Segmented label={tr('Speed')} value={settings.speed} options={SPEED_OPTIONS} onChange={(speed: Speed) => onChange({ speed })} />
      <Segmented label={tr('Sound')} value={settings.sound ? 'on' : 'off'} options={ON_OFF} onChange={(v) => onChange({ sound: v === 'on' })} />
      {inApp() && <Segmented label={tr('Vibration')} value={settings.buzz ? 'on' : 'off'} options={ON_OFF} onChange={(v) => onChange({ buzz: v === 'on' })} />}
      <Segmented label={tr('Scoring hints')} value={settings.hints ? 'on' : 'off'} options={ON_OFF} onChange={(v) => onChange({ hints: v === 'on' })} />
      <Segmented label={tr('Augment timer')} value={settings.augmentTimer ? 'on' : 'off'} options={ON_OFF}
        onChange={(v) => onChange({ augmentTimer: v === 'on' })} />
      <Segmented label={tr('Table effects')} value={settings.motion ? 'on' : 'off'} options={ON_OFF} onChange={(v) => onChange({ motion: v === 'on' })} />
      <Segmented label={tr('Share stats')} value={settings.shareStats ? 'on' : 'off'} options={ON_OFF}
        onChange={(v) => onChange({ shareStats: v === 'on' })} />
    </>
  );
  return <>{!online && level}{speech}{comfort}</>;
}

/** Play at a shared table stopped before the game was finished. */
export function TableOver({ code, why, scores, round, onHome }: {
  code: string; why: string; scores: [number, number]; round: number; onHome: () => void;
}) {
  return (
    <Sheet label={tr('Game ended')} className="table-over">
      <p className="eyebrow">{tr('Table {code}', { code })}</p>
      <h2>{tr('Game ended')}</h2>
      <p role="status">{why}</p>
      {round > 0 && <p className="final">{scores[0]} – {scores[1]}</p>}
      {round > 0 && <p className="muted small">{trn(round, 'Your score is first. The game ended after {n} round and is not counted.', 'Your score is first. The game ended after {n} rounds and is not counted.')}</p>}
      <button type="button" data-back="" className="btn primary" onClick={onHome}>{tr('Title screen')}</button>
    </Sheet>
  );
}

export function Menu({ settings, onChange, onClose, onNew, onHome, onFeedback, table, onEnd, fixedLevel, onLeave }: {
  /** The computer's level was settled when the game began. */
  fixedLevel?: boolean;
  /** At a big table with others: gets up for good, and the computer plays on. */
  onLeave?: () => void;
  /** Ends the game for both players. Only at a shared table that is still open. */
  onEnd?: () => void;
  /** The code of the table, when playing another person. */
  table?: string;
  settings: Settings; onChange: (patch: Partial<Settings>) => void;
  onClose: () => void; onNew: () => void; onHome: () => void; onFeedback: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [ending, setEnding] = useState(false);
  return (
    <Sheet label={tr('Menu')} className="menu" onClose={onClose}>
      <h2>{table ? tr('Table {table}', { table }) : tr('Menu')}</h2>
      <SettingsFields settings={settings} onChange={onChange} online={fixedLevel || table !== undefined} />
      {table !== undefined && onEnd && (
        <p className="muted small">{tr('If you go to the title screen, you can come back to your seat with Play a friend. End game stops the game for both players.')}</p>
      )}
      {onLeave && <p className="muted small">{tr('If you go to the title screen, you can come back to your seat with Friends. If you leave, the computer plays for you.')}</p>}
      <div className="row">
        <button type="button" className="btn" onClick={onHome}>{tr('Title screen')}</button>
        <button type="button" className="btn" onClick={onFeedback}>{tr('Send feedback')}</button>
        {onLeave && (ending
          ? <button type="button" className="btn danger" onClick={onLeave}>{tr('Leave the table?')}</button>
          : <button type="button" className="btn" onClick={() => setEnding(true)}>{tr('Leave')}</button>)}
        {onEnd && (ending
          ? <button type="button" className="btn danger" onClick={onEnd}>{tr('End it for both of you?')}</button>
          : <button type="button" className="btn" onClick={() => setEnding(true)}>{tr('End game')}</button>)}
        {table !== undefined ? null : confirm
          ? <button type="button" className="btn danger" onClick={onNew}>{tr('Abandon this game?')}</button>
          : <button type="button" className="btn" onClick={() => setConfirm(true)}>{tr('New game')}</button>}
        <button type="button" className="btn primary" onClick={onClose}>{tr('Resume')}</button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------ log

export function LogDrawer({ log, onClose }: { log: LogEntry[]; onClose: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  // In braces: newer browsers return a promise from scrolling, and an effect may return only a clean-up.
  useEffect(() => { end.current?.scrollIntoView(); }, []);
  return (
    <div className="overlay drawer-overlay" data-back="" onClick={onClose}>
      <aside className="drawer" aria-label={tr('Game log')} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{tr('Game log')}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={tr('Close log')}>✕</button>
        </header>
        <div className="log">
          {log.length === 0 && <p className="muted">{tr('Nothing has happened yet.')}</p>}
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

// ------------------------------------------------------------ augments

const WINDOW_TEXT: Record<WindowId, string> = {
  draft: msg('While choosing which augment to keep'),
  roundStart: msg('At the start of a round'),
  discard: msg('Before you throw to the crib'),
  beforeCut: msg('Before the cut'),
  afterCut: msg('After the cut'),
  pegging: msg('On your turn in pegging'),
  handCount: msg('Before a hand is counted'),
  cribCount: msg('Before the crib is counted'),
  roundEnd: msg('At the end of a round'),
};

const WINDOW_SHORT: Record<WindowId, string> = {
  draft: msg('while choosing'),
  roundStart: msg('round start'),
  discard: msg('before throw'),
  beforeCut: msg('before cut'),
  afterCut: msg('after cut'),
  pegging: msg('your turn'),
  handCount: msg('hand count'),
  cribCount: msg('crib count'),
  roundEnd: msg('round end'),
};

const windowList = (def: AugmentDef) => (Array.isArray(def.window) ? def.window : [def.window]);

export function windowsText(def: AugmentDef): string {
  return windowList(def).map((w) => trData(WINDOW_TEXT[w])).join(' · ');
}

/** A few words for a chip: when this augment can be played. */
export function windowsShort(def: AugmentDef): string {
  return windowList(def).map((w) => trData(WINDOW_SHORT[w])).join(' / ');
}

/** One entry per kind of augment, with how many copies are held. */
export function distinctAugments(held: HeldAugment[]): { held: HeldAugment; copies: number }[] {
  const out: { held: HeldAugment; copies: number }[] = [];
  for (const h of held) {
    const same = out.find((o) => o.held.id === h.id);
    if (same) same.copies += 1;
    else out.push({ held: h, copies: 1 });
  }
  return out;
}

/** An augment's picture: the one the look in use has for it, or the one every theme shares. */
export function AugmentArt({ id, className = '' }: { id: string; className?: string }) {
  const picture = useArt().augments[id] ?? sharedPicture(id);
  return <span className={`aug-art ${className}`} style={{ backgroundImage: cssUrl(picture) }} aria-hidden="true" />;
}

const RARITY: Record<AugmentDef['rarity'], string> = { common: msg('Common'), uncommon: msg('Uncommon'), rare: msg('Rare') };

/** The face of an augment card. */
export function AugmentCard({ def }: { def: AugmentDef }) {
  return (
    <div className={`aug-card rarity-${def.rarity}`}>
      <AugmentArt id={def.id} className="large" />
      <span className="aug-when">{windowsText(def)}</span>
      <h3>{trData(def.name)}</h3>
      <p>{trData(def.text)}</p>
      <span className="aug-rarity">{isHouseRule(def) ? tr('House Rule') : trData(RARITY[def.rarity])}</span>
    </div>
  );
}

/** Details of a held augment. Playing happens in the dock; this is for reading the card. */
export function AugmentSheet({ held, playable, onPlay, onClose }: {
  held: HeldAugment; playable: boolean; onPlay: () => void; onClose: () => void;
}) {
  const def = augmentDef(held.id);
  return (
    <Sheet label={trData(def.name)} className="aug-sheet" onClose={onClose}>
      <AugmentCard def={def} />
      <p className="muted small">
        {playable ? tr('You can play this now.') : tr("You can't play this now. When to play it: {when}.", { when: windowsText(def) })}
      </p>
      <div className="row">
        <button type="button" className="btn" onClick={onClose}>{tr('Close')}</button>
        {playable && <button type="button" className="btn primary" onClick={onPlay}>{tr('Play it now')}</button>}
      </div>
    </Sheet>
  );
}

/**
 * Choosing among augments: which to drop, when there are too many to hold. The
 * player's cards stay in view underneath, since they bear on the choice.
 */
export function AugmentPick({ title, hint, held, pick, fresh, label, onPick, onCancel, note, children }: {
  title: string; hint: string; held: readonly HeldAugment[];
  /** How many must be picked. */
  pick: number;
  /** The ones that have just arrived. */
  fresh: ReadonlySet<number>;
  label: string;
  onPick: (uids: number[]) => void;
  /** Backs out, where the choice is not forced. */
  onCancel?: () => void;
  /** A line under the cards. */
  note?: string;
  /** Other things that can be done instead of picking. */
  children?: ReactNode;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  const toggle = (uid: number) => setPicked((cur) => (
    cur.includes(uid) ? cur.filter((u) => u !== uid) : [...cur, uid].slice(-pick)));
  return (
    <div className="overlay pick-overlay">
      <div className="sheet aug-pick" role="dialog" aria-label={title}>
        <div className="pick-head">
          <h2>{title}</h2>
          <p>{hint}</p>
          {onCancel && <button type="button" className="btn" onClick={onCancel}>{tr('Cancel')}</button>}
          {children}
          <button type="button" className="btn primary" disabled={picked.length !== pick} onClick={() => onPick(picked)}>{label}</button>
        </div>
        <div className="pick-row">
          {held.map((h) => {
            const def = augmentDef(h.id);
            const on = picked.includes(h.uid);
            return (
              <button key={h.uid} type="button" className={`pick-card rarity-${def.rarity} ${on ? 'on' : ''}`} aria-pressed={on}
                onClick={() => toggle(h.uid)}>
                <AugmentArt id={h.id} />
                <b>{trData(def.name)}</b>
                <small>{fresh.has(h.uid) ? <em>{`${tr('New')} ·`} </em> : null}{windowsShort(def)}</small>
                <span>{trData(def.summary)}</span>
              </button>
            );
          })}
        </div>
        {note && <p className="pick-note">{note}</p>}
      </div>
    </div>
  );
}

/** The House Rules in force, by name, where everyone can see them. A tap explains them. */
export function RuleStrip({ rules, onOpen }: { rules: readonly ActiveEffect[]; onOpen: () => void }) {
  if (rules.length === 0) return null;
  const names = rules.map((rule) => trData(augmentDef(rule.id).name));
  return (
    <button type="button" className="rule-strip" onClick={onOpen} aria-label={tr('House Rules in force: {list}', { list: names.join(', ') })}>
      {rules.map((rule, i) => (
        <span key={rule.uid} className="rule-chip"><AugmentArt id={rule.id} /><b>{names[i]}</b></span>
      ))}
      <em>{rules.length}</em>
    </button>
  );
}

/** What each House Rule in force does, and who brought it in. */
export function RuleSheet({ me, rules, limit, names, onClose }: {
  me: number; rules: readonly ActiveEffect[]; limit: number; onClose: () => void;
  /** At a big table: who each player is. */
  names?: readonly string[];
}) {
  return (
    <Sheet label={tr('House Rules')} className="rule-sheet" onClose={onClose}>
      <h2>{tr('House Rules')}</h2>
      <p className="muted small">{tr('They last all game and apply to every player.')} {tr('Up to {n} can be in force at once.', { n: limit })}</p>
      <ul>
        {rules.map((rule) => (
          <li key={rule.uid}>
            <AugmentArt id={rule.id} />
            <b>{trData(augmentDef(rule.id).name)}</b>
            <small>{rule.player < 0 ? tr('from the start') : rule.player === me ? tr('yours') : names ? tr('from {name}', { name: names[rule.player] }) : tr("your opponent's")}</small>
            <span>{trData(augmentDef(rule.id).summary)}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn primary" onClick={onClose}>{tr('Close')}</button>
    </Sheet>
  );
}

/**
 * The Turn: three cards of the crib are up and the fourth is not. Its owner
 * keeps it or swaps it unseen. The cards they threw are listed, because that
 * is how they may know what it is.
 */
export function TurnPanel({ me, owner, crib, starters, thrown, result, onChoose, name }: {
  /** What the crib's owner is called, at a big table. */
  name?: string;
  me: number; owner: number;
  crib: { shown: Card[]; hidden: Card; done: boolean };
  starters: Card[];
  /** What this player threw to the crib. */
  thrown: Card[];
  /** What was decided, once it has been. */
  result: { swap: boolean; from?: Card; to?: Card } | null;
  onChoose: (swap: boolean) => void;
}) {
  const mine = owner === me;
  const who = name && !mine ? name : nameOf(owner, me);
  return (
    <Sheet label={tr('The Turn')} className="turn-panel">
      <h2>{trData('The Turn')} <span>· {name && !mine ? tr("{name}'s crib", { name }) : cribOf(owner, me)}</span></h2>
      <div className="count-row">
        {crib.shown.map((card) => <CardView key={card.id} card={card} flip={false} />)}
        <CardView key={crib.done ? crib.hidden.id : 'hidden'} card={crib.hidden} faceDown={!crib.done} flip={false} highlight={crib.done} />
        <span className="count-plus">+</span>
        {starters.map((card) => <CardView key={card.id} card={card} flip={false} className="starter-copy" />)}
      </div>
      {result ? (
        <p role="status">{result.swap && result.from && result.to
          ? mine ? tr('You swap the hidden {card} for {card2}.', { card: cardText(result.from), card2: cardText(result.to) })
            : tr('{name} swapped the {card} for the {card2}.', { name: who, card: cardText(result.from), card2: cardText(result.to) })
          : mine ? tr('You keep the hidden card.') : tr('{name} kept the hidden card.', { name: who })}</p>
      ) : (
        <>
          {thrown.length > 0 && <p>{tr('You threw {list}.', { list: thrown.map((c) => cardText(c)).join(' ') })}</p>}
          {mine ? (
            <div className="row">
              <button type="button" className="btn" onClick={() => onChoose(false)}>{tr('Keep it')}</button>
              <button type="button" className="btn primary" onClick={() => onChoose(true)}>{tr('Swap without looking')}</button>
            </div>
          ) : <p className="muted small">{tr('{name} is deciding whether to swap the hidden card…', { name: name ?? tr('Your opponent') })}</p>}
        </>
      )}
    </Sheet>
  );
}

/**
 * The one place augments are played from. It takes over the prompt area
 * whenever the player can play something, says which moment this is, and
 * counts down when the game is waiting on the decision.
 */
export function AugmentDock({ title, hint, playable, skipLabel, seconds, paused, onPlay, onSkip }: {
  title: string;
  hint: string;
  playable: HeldAugment[];
  /** Text for the button that declines. Absent when declining needs no button. */
  skipLabel?: string;
  /** Time allowed, or null for no limit. */
  seconds: number | null;
  paused: boolean;
  onPlay: (held: HeldAugment) => void;
  onSkip: () => void;
}) {
  const [left, setLeft] = useState(seconds ?? 0);
  const skip = useRef(onSkip);
  skip.current = onSkip;

  useEffect(() => {
    if (seconds === null || paused) return;
    // The clock waits while the page is in the background.
    const timer = setInterval(() => {
      if (!document.hidden) setLeft((t) => Math.max(0, t - 0.1));
    }, 100);
    return () => clearInterval(timer);
  }, [seconds, paused]);

  const expired = seconds !== null && left <= 0;
  useEffect(() => {
    if (expired) skip.current();
  }, [expired]);

  return (
    <div className="dock" role="group" aria-label={tr('{title}: augments you can play', { title })}>
      <div className="dock-head">
        <b className="dock-title">{title}</b>
        <span className="dock-hint">{hint}</span>
        {seconds !== null && <span className={`dock-time ${left <= 3 ? 'low' : ''}`} aria-live="off">{tr('{n} s', { n: Math.ceil(left) })}</span>}
      </div>
      {seconds !== null && (
        <div className="dock-bar"><i style={{ width: `${(left / seconds) * 100}%` }} /></div>
      )}
      <div className="dock-row">
        {distinctAugments(playable).map(({ held, copies }) => {
          const def = augmentDef(held.id);
          return (
            <button key={held.uid} type="button" className="dock-card" onClick={() => onPlay(held)}>
              <AugmentArt id={def.id} />
              <b>{trData(def.name)}{copies > 1 ? ` ×${copies}` : ''}</b>
              <span>{trData(def.summary)}</span>
              <em>{tr('Tap to play')}</em>
            </button>
          );
        })}
        {skipLabel && <button type="button" className="btn dock-skip" onClick={onSkip}>{skipLabel}</button>}
      </div>
    </div>
  );
}

/** A strip beside whoever played an augment, saying what was played and what it does. */
export function PlayedBanner({ me, player, augment, detail, name = tr('Opponent') }: {
  me: number; player: number; augment: string; detail?: string;
  /** What the other player is called. */
  name?: string;
}) {
  const def = augmentDef(augment);
  return (
    <div className={`played p${player}`} role="status">
      <AugmentArt id={augment} />
      <span className="played-text">
        <b>{player === me ? tr('You played {name}', { name: trData(def.name) }) : tr('{who} played {name}', { who: name, name: trData(def.name) })}</b>
        <span>{detail ?? trData(def.summary)}</span>
      </span>
    </div>
  );
}
