// The big table, 3 to 8 players: your own group fills the table as in a game
// for two, and everyone else is a small score along the edge. The rules are in
// src/big; this file shows them one step at a time and passes on taps.

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HeldAugment, MatchAction, augmentDef, blockingWindow, dropNeed, handlerFor, isHouseRule, offerFor, playableAugments, rulesFull,
  windowBlockers,
} from '../../augments';
import { BIG_BRAIN } from '../../ai/big';
import { BigAction, BigState, CountedHand, applyBig, owed, placeOf, runBig, standings } from '../../big';
import { Card, cardText, sortCards } from '../../engine/cards';
import { canGoHigh, cribOwnerOf, discardNeed, legalPlays, startersFor } from '../../engine/game';
import { Earned } from '../../progress';
import { BigGameSaved, Played, Said, Showing, chipsOf, pace, saveBig, tell } from '../big';
import { useFlip } from '../flip';
import { scoringWith } from '../hints';
import { payBig } from '../progress';
import { sfx, setSoundEnabled } from '../sound';
import { AUGMENT_SECONDS, SPEED_FACTOR, Settings, loadName } from '../storage';
import { Board } from './Board';
import { CardView } from './Card';
import { CountRing } from './CountRing';
import { Drift } from './Drift';
import { FeedbackSheet } from './Feedback';
import { FullscreenButton } from './Fullscreen';
import { EarnedLine } from './Rewards';
import {
  AugmentArt, AugmentDock, AugmentPick, AugmentSheet, Menu, PlayedBanner, RuleSheet, RuleStrip, Sheet, TurnPanel, distinctAugments, windowsShort,
} from './panels';
import { countOf } from '../session';
import { tr, trData, trLabel, trn } from '../../text';

const NONE: ReadonlySet<number> = new Set();

/** Each seat's colour, all taken from the theme's two: yours, and the other turned round the colour wheel. */
export function seatColor(seat: number, me: number, seats: number): string {
  if (seat === me) return 'var(--you)';
  const turn = (seat - me + seats) % seats - 1;
  return turn === 0 ? 'var(--opp)' : `oklch(from var(--opp) l max(c, 0.11) calc(h + ${turn * 51}))`;
}


/** One person and the computer. The whole table is worked out here, and kept on this device. */
export function BigSolo({ start, settings, onSettings, onNewGame, onHome }: {
  start: BigGameSaved; settings: Settings; onSettings: (patch: Partial<Settings>) => void; onNewGame: () => void; onHome: () => void;
}) {
  // The first state is on screen; the rest wait their turn.
  const [line, setLine] = useState<Showing[]>(() => [start.state, ...runBig(start.state, BIG_BRAIN)].map((state) => ({ state, by: -1 })));
  const act = useCallback((action: BigAction) => setLine((cur) => {
    try {
      const next = applyBig(cur[cur.length - 1].state, action);
      return [...cur, { state: next, by: action.seat }, ...runBig(next, BIG_BRAIN).map((state) => ({ state, by: -1 }))];
    } catch {
      return cur; // An illegal tap changes nothing.
    }
  }), []);
  const advance = useCallback(() => setLine((cur) => (cur.length > 1 ? cur.slice(1) : cur)), []);
  const latest = line[line.length - 1].state;
  useEffect(() => saveBig({ id: start.id, names: start.names, state: latest }), [start, latest]);

  const over = latest.phase === 'over';
  const [earned, setEarned] = useState<Earned>();
  useEffect(() => {
    const paid = over ? payBig(start.id, latest, 0, latest.config.seats[1], settings.openAll) : null;
    if (paid) setEarned(paid);
    // Runs only when a game ends.
  }, [over, start.id]);

  return (
    <BigGame me={0} names={start.names} line={line} advance={advance} act={act} settings={settings} onSettings={onSettings}
      earned={earned} onNewGame={onNewGame} onHome={onHome} />
  );
}

/** A table shared with other phones. */
export interface BigNet {
  code: string;
  /** A move of this device's is on its way. */
  busy: boolean;
  slow: boolean;
  /** The computer is playing for this player. */
  away: boolean;
  back: () => void;
  /** Someone who has kept the table waiting long enough for the computer to take over, or null. */
  late: number | null;
  playOn: (who: number) => void;
  leave: () => void;
}

interface Props {
  net?: BigNet;
  me: number;
  /** What each seat is called. */
  names: readonly string[];
  /** What this screen shows, and what is waiting to be shown after it. */
  line: Showing[];
  advance: () => void;
  act: (action: BigAction) => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  earned?: Earned;
  onNewGame: () => void;
  onHome: () => void;
}

export function BigGame({ net, me, names, line, advance, act, settings, onSettings, earned, onNewGame, onHome }: Props) {
  const state = line[0].state;
  const speed = SPEED_FACTOR[settings.speed];
  const n = names.length;
  const [myName] = useState(loadName);
  const name = useCallback((seat: number) => (seat === me ? tr('You') : names[seat]), [me, names]);
  const color = (seat: number) => seatColor(seat, me, n);

  const { group, player } = placeOf(state, me);
  const { seats, match } = state.groups[group];
  const { game, aug } = match;
  const others = seats.map((seat, i) => ({ seat, player: i })).filter((s) => s.seat !== me);

  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<'menu' | 'feedback' | 'rules' | 'scores' | null>(null);
  const [openAugment, setOpenAugment] = useState<number | null>(null);
  const [ace, setAce] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<number | null>(null);
  const [swapping, setSwapping] = useState<number | null>(null);
  /** The last hands have been looked at, so the result may be shown. */
  const [seenLast, setSeenLast] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useFlip(root, state.round, 380 * Math.min(1, speed + 0.25));

  // Lets automated browser tests read the game.
  useEffect(() => { (window as unknown as { __big?: unknown }).__big = { me, state, waiting: line.length - 1 }; }, [me, state, line]);

  // ---- Showing one step after another.
  const paused = open === 'menu' || open === 'feedback';
  const next = line[1];
  useEffect(() => {
    if (!next || paused) return undefined;
    const timer = setTimeout(advance, pace(state, next, me) * speed);
    return () => clearTimeout(timer);
  }, [state, next, paused, speed, me, advance]);

  useEffect(() => { if (state.phase !== 'over') setSeenLast(false); }, [state.phase]);

  // ---- What is said, and heard.
  const [said, setSaid] = useState<(Said & { id: number }) | null>(null);
  const [played, setPlayed] = useState<(Played & { id: number }) | null>(null);
  const [stir, setStir] = useState({ at: 0, points: 0 });
  const last = useRef(state);
  const count = useRef(0);
  useEffect(() => setSoundEnabled(settings.sound), [settings.sound]);
  useEffect(() => {
    const before = last.current;
    if (before === state) return;
    last.current = state;
    const id = ++count.current;
    const news = tell(state, before, me, name);
    if (news.said) setSaid({ ...news.said, id });
    if (news.played) setPlayed({ ...news.played, id });
    if (state.phase === 'over' && before.phase !== 'over') (state.winner === me ? sfx.win : sfx.lose)();
    if (news.played) sfx.augment();
    if (state.last.group >= 0 && state.last.group !== placeOf(state, me).group) return;
    for (const e of state.last.events) {
      if (e.type === 'dealt') sfx.deal();
      else if (e.type === 'played' || e.type === 'starter' || e.type === 'discarded') sfx.card();
      else if (e.type === 'go') sfx.go();
      else if (e.type === 'score' && (e.source === 'pegging' || e.source === 'heels')) {
        sfx.score(e.points);
        setStir({ at: id, points: e.points });
      }
    }
  }, [state, me, name]);

  // A question half asked does not outlive the moment it was asked in.
  useEffect(() => { setAce(null); setIncoming(null); setSwapping(null); }, [match]);
  useEffect(() => setSelected([]), [state.phase, state.round]);

  // ---- Whose move it is. Nothing can be tapped while something in this group is still to be shown.
  const settled = !line.slice(1).some(({ state: s }) => s.last.group === group || s.last.group < 0 || s.phase !== state.phase);
  const mine = settled && !net?.busy && state.seats[me] === 'person' && owed(state).includes(me);
  const move = (action: MatchAction) => act({ type: 'move', seat: me, action });

  const { phase } = state;
  const need = discardNeed(game, player);
  const over = dropNeed(match, player);
  const offer = offerFor(match, player);
  const discarding = mine && phase === 'throw' && need > 0 && over === 0 && offer.length === 0 && !aug.pending;
  const owedCard = mine && aug.pending?.player === player ? aug.pending : null;
  const giving = owedCard !== null;
  const blockers = windowBlockers(match);
  const inWindow = phase === 'cut' || phase === 'peg' || phase === 'count';
  const myWindow = mine && inWindow && blockers.includes(player) ? blockingWindow(game) : null;
  const myTurn = mine && phase === 'peg' && blockers.length === 0 && !aug.pending && !game.peg.awaitingReset && game.peg.turn === player;
  const choosing = mine && phase === 'crib' ? state.choosing.find((c) => c.seat === me) : undefined;
  const cribMine = state.cribSeats.includes(me);
  const pick = giving || swapping !== null ? 1 : need;

  const legal = useMemo(() => new Set(legalPlays(game, player).map((c) => c.id)), [game, player]);
  const hand = useMemo(() => sortCards(game.hands[player]), [game, player]);
  const shaking = useMemo(() => (settings.hints && myTurn ? scoringWith(game, player, legal) : new Set<string>()), [settings.hints, myTurn, game, player, legal]);

  const held = aug.hands[player];
  const playable = useMemo(() => new Set(settled ? playableAugments(match, player).map((h) => h.uid) : []), [settled, match, player]);
  const canPlay = held.filter((h) => playable.has(h.uid));
  const tray = useMemo(() => distinctAugments(held).sort((a, b) => Number(playable.has(b.held.uid)) - Number(playable.has(a.held.uid))), [held, playable]);
  const opened = held.find((h) => h.uid === openAugment) ?? null;
  const fresh = new Set(held.map((h) => h.uid).sort((a, b) => b - a).slice(0, over));
  const timed = settings.augmentTimer ? AUGMENT_SECONDS[settings.speed] : null;
  const clear = open === null && !opened;

  useEffect(() => { if (myWindow) sfx.window(); }, [myWindow, state.round]);

  const playAugment = (h: HeldAugment) => {
    setOpenAugment(null);
    if (handlerFor(augmentDef(h.id)).needsCard) setSwapping(h.uid);
    else if (isHouseRule(augmentDef(h.id)) && rulesFull(aug)) setIncoming(h.uid);
    else move({ type: 'augment', player, uid: h.uid });
  };
  useEffect(() => setSelected((cur) => (cur.length > pick ? cur.slice(-pick) : cur)), [pick]);
  const tap = (id: string) => {
    if (discarding || giving) setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-pick)));
    else if (myTurn && legal.has(id)) {
      const card = game.hands[player].find((c) => c.id === id);
      if (card && canGoHigh(game, card)) setAce((cur) => (cur === id ? null : id));
      else move({ type: 'play', player, card: id });
    }
  };

  // ---- The prompt.
  const list = (who: number[]) => (who.length === 1 ? name(who[0]) : who.length === 2 ? tr('{name} and {name2}', { name: name(who[0]), name2: name(who[1]) }) : trn(who.length, '{n} player', '{n} players'));
  // Computers never keep anyone waiting for long, so once a round is over only people are waited for.
  const waiting = owed(state).filter((seat) => seat !== me);
  const otherCribs = state.cribSeats.filter((seat) => seat !== me);
  const groupDone = phase === 'peg' && game.phase !== 'pegging';
  let prompt = '';
  let button: { label: string; onClick: () => void; disabled?: boolean } | null = null;
  if (giving) {
    prompt = tr('You took the {card}. Choose a card to give back', { card: cardText(owedCard.taken) });
    button = { label: tr('Give it back'), disabled: selected.length !== 1, onClick: () => move({ type: 'give', player, card: selected[0] }) };
  } else if (offer.length > 0) prompt = tr('Choose an augment to keep');
  else if (over > 0) prompt = trn(over, 'Drop an augment first', 'Drop {n} augments first');
  else if (discarding && swapping !== null) {
    prompt = tr('Tap the card to swap');
    button = { label: tr('Swap it'), disabled: selected.length !== 1, onClick: () => move({ type: 'augment', player, uid: swapping, card: selected[0] }) };
  } else if (discarding) {
    prompt = `${tr('Throw {n}.', { n: need })} ${cribMine ? tr("You make a crib from everyone's.") : trn(state.cribSeats.length, '{list} makes the crib.', '{list} make the cribs.', { list: list(state.cribSeats) })}`;
    button = { label: tr('Throw them in'), disabled: selected.length !== need, onClick: () => move({ type: 'discard', player, cards: selected }) };
  } else if (phase === 'throw') prompt = waiting.length > 0 ? tr('Waiting for {list} to throw…', { list: list(waiting) }) : tr('Everyone is throwing…');
  else if (phase === 'crib') prompt = choosing ? tr('Choose your crib') : trn(otherCribs.length, '{list} is making a crib…', '{list} are making a crib…', { list: list(otherCribs) });
  else if (phase === 'cut') prompt = tr('Cutting the deck…');
  else if (groupDone) prompt = tr('You are done. The others are still pegging…');
  else if (phase === 'peg') {
    if (game.peg.awaitingReset) prompt = game.peg.count === 31 ? tr('Thirty-one. The count starts again.') : tr('Nobody can play. The count stops at {count}.', { count: game.peg.count });
    else if (myTurn && ace) prompt = tr('Your ace: 1 or {n}?', { n: game.rules.aceHigh });
    else if (myTurn) prompt = game.peg.again === player ? tr('Your turn. You play again after this card.') : game.peg.count === 0 ? tr('Your lead. Tap a card to play it.') : tr('Your turn. Tap a card to play it.');
    else if (aug.pending && aug.pending.player !== player) prompt = tr('{name} is choosing a card to give back…', { name: name(seats[aug.pending.player]) });
    else if (game.peg.turn >= 0 && game.peg.turn !== player) prompt = tr('{name} is thinking…', { name: name(seats[game.peg.turn]) });
  } else if (phase === 'count') prompt = tr('Counting the hands…');
  if (net?.away) {
    prompt = tr('The computer is playing for you.');
    button = { label: tr('Play on myself'), disabled: net.busy, onClick: net.back };
  }
  if (net?.slow) prompt = tr('Trouble reaching the table. Still trying…');
  const late = net && net.late !== null && !mine ? (
    <button type="button" className="btn" disabled={net.busy} onClick={() => net.playOn(net.late!)}>{tr('Play on without {name}', { name: name(net.late) })}</button>
  ) : null;

  const starter = game.starter;
  const second = game.extraStarter;
  const startersText = !starter ? '' : second ? tr('{name} and {name2}', { name: cardText(starter), name2: cardText(second) }) : cardText(starter);
  const cribUp = myWindow === 'cribCount' ? sortCards(game.crib) : [];
  const DOCK = {
    beforeCut: { title: tr('Before the cut'), hint: tr('You can play an augment now or go on.'), skip: tr('Cut the deck') },
    afterCut: { title: tr('After the cut'), hint: starter ? tr('The top card is {card}.', { card: startersText }) : '', skip: tr('Start pegging') },
    cribCount: { title: tr('Before the crib is counted'), hint: tr('The crib is face up.'), skip: tr('Count it') },
  } as const;
  const dock = myWindow && myWindow in DOCK ? DOCK[myWindow as keyof typeof DOCK] : null;

  // ---- Pieces.
  const effects = (p: number) => (
    <>
      {game.cribOwner === p && game.dealer !== p && <span className="chip active">{tr('✦ Has the crib')}</span>}
      {game.noStarter[p] && <span className="chip active">{tr('✦ No top card')}</span>}
      {game.peg.again === p && <span className="chip active">{tr('✦ Plays twice')}</span>}
      {aug.active.filter((e) => e.player === p).map((e) => <span key={e.uid} className="chip active">✦ {trData(augmentDef(e.id).name)}</span>)}
    </>
  );
  const myEffects = (game.cribOwner === player && game.dealer !== player) || game.noStarter[player] || game.peg.again === player || aug.active.some((e) => e.player === player);
  const badge = (seat: number, p: number) => (
    <div className={`badge p${seat === me ? 0 : 1}`}>
      <span className="dot" style={{ background: color(seat) }} />
      <span className="who">{seat === me && myName ? myName : name(seat)}</span>
      <b className="score" key={state.scores[seat]}>{state.scores[seat]}</b>
      {state.cribSeats.includes(seat) && <span className="chip">{tr('Crib')}</span>}
      {seat !== me && effects(p)}
      {seat !== me && aug.hands[p].length > 0 && <span className="aug-count" aria-label={tr('{name} holds {n} augments', { name: name(seat), n: aug.hands[p].length })}>✦ {aug.hands[p].length}</span>}
    </div>
  );
  const banner = (seat: number) => played?.seat === seat && (
    <PlayedBanner key={played.id} me={me} player={seat} name={name(seat)} augment={played.augment} detail={played.detail} />
  );
  const race = standings(state).filter(({ seat }) => !seats.includes(seat));
  // The leader first. Their trail is the one to beat.
  const crowd = standings(state).filter(({ seat }) => seat !== me).map(({ seat, score }) => ({ score, color: color(seat) }));
  const outside = played && !seats.includes(played.seat);
  const finished = phase === 'over' && line.length === 1;
  const counted = state.rows[me].hand !== null;

  return (
    <div className={`game big phase-${game.phase}`} ref={root}>
      {settings.motion && <Drift at={stir.at} stir={stir.points} />}
      <header className="topbar">
        <div className="top-left">
          <button type="button" data-back="" className="icon-btn" onClick={() => setOpen('menu')} aria-label={tr('Menu')}>☰</button>
          <RuleStrip rules={aug.rules} onOpen={() => setOpen('rules')} />
        </div>
        <div className="title">{tr('Round {round}', { round: state.round })} <span>· {trn(n, '{n} player', '{n} players')}</span></div>
        <div className="top-right"><FullscreenButton /></div>
      </header>

      <div className="board-wrap">
        <Board scores={[state.scores[me]]} backPegs={[state.back[me]]} colors={['var(--you)']} crowd={crowd} />
      </div>

      {race.length > 0 && (
        <button type="button" className="race" onClick={() => setOpen('scores')} aria-label={tr('Everyone else: {list}', { list: race.map((r) => `${name(r.seat)} ${r.score}`).join(', ') })}>
          {race.map(({ seat, score }) => (
            <span key={seat} className={`race-tag ${state.cribSeats.includes(seat) ? 'crib-seat' : ''}`}>
              <i className="dot" style={{ background: color(seat) }} /><span>{name(seat)}</span><b key={score}>{score}</b>
            </span>
          ))}
        </button>
      )}

      <section className={`seat seat-opp rivals-${others.length}`} aria-label={tr('Your group')}>
        {outside ? banner(played.seat) : others.map(({ seat }) => banner(seat))}
        {others.map(({ seat, player: p }) => (
          <div key={seat} className="rival">
            {badge(seat, p)}
            <div className="hand opp-hand">
              {game.hands[p].map((card) => (
                <CardView key={card.id} card={card} faceDown={!aug.peeks.some((seen) => seen.player === player && seen.card === card.id)} />
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="play" aria-label={tr('Table')}>
        <div className="stock">
          <div className="deck" data-flip-origin="deck">
            {starter ? (
              <div className={`starters ${second ? 'two' : ''}`}>
                <CardView key={starter.id} card={starter} className="starter" />
                {second && <CardView key={second.id} card={second} className="starter" />}
              </div>
            ) : <div className="card back deck-top" />}
            <span className={`label ${game.burned.length > 0 ? 'recut' : ''}`}>{!starter ? tr('Deck|the pack of cards on the table') : second ? tr('Top cards') : tr('Top card')}</span>
          </div>
        </div>
        <CountRing count={phase === 'peg' ? game.peg.count : 0} active={phase === 'peg' && !groupDone} />
        <p className="ticker" aria-live="polite">
          {said && (
            <span key={said.id} className={`say p${said.seat === me ? 0 : 1} tone-${said.tone}`}>
              <i className="dot" style={{ background: color(said.seat) }} />
              <b>{name(said.seat)}</b><span>{said.text}</span>
            </span>
          )}
        </p>
        <div className="pile" aria-label={cribUp.length > 0 ? tr('The crib') : tr('Cards played')}>
          {cribUp.length > 0 && <div className="crib-up">{cribUp.map((card) => <CardView key={card.id} card={card} />)}</div>}
          {phase === 'peg' && game.peg.played.map((p, i) => (
            <CardView key={p.card.id} card={p.card} wiggle={shaking.has(p.card.id)}
              className={[p.player === player ? 'mine' : 'theirs', p.seq !== game.peg.seq ? 'old' : '', i > 0 && game.peg.played[i - 1].seq !== p.seq ? 'gap' : ''].join(' ')} />
          ))}
          {phase === 'peg' && game.peg.played.length === 0 && <span className="pile-empty">{tr('Played cards go here')}</span>}
        </div>
      </section>

      <section className="seat seat-you" aria-label={tr('You')}>
        <div className="you-top">
          {banner(me)}
          {badge(me, player)}
          {(held.length > 0 || myEffects) && (
            <div className="aug-tray" aria-label={tr('Your augments')}>
              {myEffects && <span className="aug-effects">{effects(player)}</span>}
              {tray.map(({ held: h, copies }) => (
                <button key={h.uid} type="button" className={`aug-chip ${playable.has(h.uid) ? 'playable' : ''}`} onClick={() => setOpenAugment(h.uid)}>
                  <AugmentArt id={h.id} />
                  <b>{trData(augmentDef(h.id).name)}{copies > 1 ? ` ×${copies}` : ''}</b>
                  <small>{playable.has(h.uid) ? tr('play now') : windowsShort(augmentDef(h.id))}</small>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className={`hand your-hand ${myTurn ? 'my-turn' : ''}`}>
          {hand.map((card) => {
            const fits = myTurn && legal.has(card.id);
            return (
              <CardView key={card.id} card={card} selected={selected.includes(card.id) || ace === card.id}
                highlight={giving && card.id === owedCard.taken.id} dimmed={!giving && myTurn && !fits}
                onClick={() => tap(card.id)} disabled={!(discarding || giving || fits)} />
            );
          })}
        </div>
      </section>

      {dock && canPlay.length > 0 && !giving ? (
        <footer className="prompt docked">
          <AugmentDock key={`${state.round}:${myWindow}:${held.length}:${timed}`} title={dock.title} hint={dock.hint} playable={canPlay} skipLabel={dock.skip}
            seconds={timed} paused={!clear} onPlay={playAugment} onSkip={() => move({ type: 'pass', player })} />
        </footer>
      ) : (
        <footer className="prompt">
          <span className="prompt-text" aria-live="polite">{prompt}</span>
          <div className="prompt-actions">
            {button && <button type="button" className="btn primary" disabled={button.disabled} onClick={button.onClick}>{button.label}</button>}
            {myTurn && ace && [false, true].map((high) => (
              <button key={String(high)} type="button" className="btn primary ace-btn" onClick={() => move({ type: 'play', player, card: ace, ...(high ? { high } : {}) })}> {tr('Play as {n}', { n: high ? game.rules.aceHigh! : 1 })} </button>
            ))}
            {swapping !== null && <button type="button" className="btn" onClick={() => setSwapping(null)}>{tr('Cancel')}</button>}
            {late}
            {(myTurn || discarding) && !giving && !ace && swapping === null && distinctAugments(canPlay).map(({ held: h, copies }) => (
              <button key={h.uid} type="button" className="btn aug-btn" onClick={() => playAugment(h)}>✦ {trData(augmentDef(h.id).name)}{copies > 1 ? ` ×${copies}` : ''}</button>
            ))}
          </div>
        </footer>
      )}

      {choosing && clear && <CribPick key={state.round} cards={choosing.cards} onPick={(cards) => act({ type: 'crib', seat: me, cards })} />}
      {offer.length > 0 && mine && clear && (
        <AugmentPick key={offer[0].uid} title={tr('Keep one')} hint={tr('The others go to your discards.')} held={offer} pick={1} fresh={NONE} label={tr('Keep it')}
          note={held.length > 0 ? tr('You hold {list}.', { list: held.map((h) => trData(augmentDef(h.id).name)).join(', ') }) : undefined}
          onPick={([uid]) => move({ type: 'choose', player, uid })}>
          {canPlay.slice(0, 1).map((h) => (
            <button key={h.uid} type="button" className="btn aug-btn" onClick={() => playAugment(h)}>✦ {trData(augmentDef(h.id).name)}</button>
          ))}
        </AugmentPick>
      )}
      {over > 0 && mine && clear && (
        <AugmentPick key={state.round} title={tr('You can hold {n}', { n: aug.config.handLimit ?? 0 })} hint={over === 1 ? tr('Tap the one to drop.') : tr('Tap {n} to drop.', { n: over })}
          held={held} pick={over} fresh={fresh} label={over === 1 ? tr('Drop it') : tr('Drop {n}', { n: over })} onPick={(uids) => move({ type: 'drop', player, uids })} />
      )}
      {incoming !== null && (
        <AugmentPick title={tr('{n} House Rules at once', { n: aug.rules.length })} hint={tr('Tap the one that makes way.')} held={aug.rules} pick={1} fresh={NONE}
          label={tr('Replace it')} onCancel={() => setIncoming(null)} onPick={([replace]) => move({ type: 'augment', player, uid: incoming, replace })} />
      )}
      {phase === 'count' && game.hiddenCrib && !game.noCrib && clear && (
        <TurnPanel me={player} name={name(seats[cribOwnerOf(game)])} owner={cribOwnerOf(game)} crib={game.hiddenCrib} thrown={game.thrown[player]}
          starters={startersFor(game, cribOwnerOf(game), true)}
          result={game.hiddenCrib.done ? state.last.events.find((e) => e.type === 'hiddenCard') ?? { swap: false } : null}
          onChoose={(swap) => move({ type: 'hiddenCard', player, swap })} />
      )}

      {((phase === 'summary' && !net?.away) || (finished && counted && !seenLast)) && clear && (
        <RoundTable state={state} me={me} name={name} color={color} waiting={state.ready.includes(me) || net?.busy ? waiting : null} late={late}
          label={phase === 'over' ? tr('See the result') : tr('Next round')}
          onNext={() => (phase === 'over' ? setSeenLast(true) : act({ type: 'ready', seat: me }))} />
      )}
      {finished && (seenLast || !counted) && open !== 'feedback' && (
        <BigOver state={state} me={me} name={name} color={color} earned={earned} again={!net ? tr('Play again') : net.busy ? tr('Asking…') : tr('Another game')} onNewGame={onNewGame} onHome={onHome} onFeedback={() => setOpen('feedback')} />
      )}
      {open === 'scores' && (
        <Sheet label={tr('Scores')} className="big-scores" onClose={() => setOpen(null)}>
          <h2>{tr('Round {round}', { round: state.round })}</h2>
          <ScoreTable state={state} me={me} name={name} color={color} />
          <button type="button" className="btn primary" onClick={() => setOpen(null)}>{tr('Close')}</button>
        </Sheet>
      )}
      {open === 'rules' && (
        <RuleSheet me={me} names={names} rules={state.rules.map((r) => ({ ...r, player: r.seat }))} limit={aug.config.ruleLimit} onClose={() => setOpen(null)} />
      )}
      {opened && <AugmentSheet held={opened} playable={playable.has(opened.uid)} onPlay={() => playAugment(opened)} onClose={() => setOpenAugment(null)} />}
      {open === 'menu' && (
        <Menu settings={settings} onChange={onSettings} onClose={() => setOpen(null)} fixedLevel table={net?.code} onLeave={net?.leave} onNew={() => { setOpen(null); onNewGame(); }} onHome={onHome} onFeedback={() => setOpen('feedback')} />
      )}
      {open === 'feedback' && <FeedbackSheet where={`big:${n}:${phase}`} session={null} settings={settings} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Making a crib: four of the six cards drawn from the pool. */
function CribPick({ cards, onPick }: { cards: Card[]; onPick: (cards: string[]) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((c) => c !== id) : [...cur, id].slice(-4)));
  return (
    <Sheet label={tr('Make your crib')} className="crib-pick">
      <h2>{tr('Make your crib')}</h2>
      <p>{tr('These six cards are what everyone threw. Keep the best four.')}</p>
      <div className="count-row">
        {sortCards(cards).map((card) => <CardView key={card.id} card={card} flip={false} selected={picked.includes(card.id)} onClick={() => toggle(card.id)} />)}
      </div>
      <button type="button" className="btn primary" disabled={picked.length !== 4} onClick={() => onPick(picked)}>{picked.length === 4 ? tr('This is my crib') : tr('Keep {n} more', { n: 4 - picked.length })}</button>
    </Sheet>
  );
}

interface TableProps { state: BigState; me: number; name: (seat: number) => string; color: (seat: number) => string }

/** What a hand paid. One that came too late, after somebody had won, is in brackets. */
const points = (what: CountedHand | null) => (!what ? '' : what.late ? `(${what.total})` : String(what.total));

/** What everyone made this round, highest score first. */
function ScoreTable({ state, me, name, color }: TableProps) {
  const done = state.rows.some((row) => row.hand) && (state.phase === 'summary' || state.phase === 'over');
  return (
    <table className="score-table">
      <thead><tr><th /><th>{tr('Pegs')}</th>{done && <><th>{tr('Hand')}</th><th>{tr('Crib')}</th></>}<th>{tr('Score')}</th></tr></thead>
      <tbody>
        {standings(state).map(({ seat }) => {
          const row = state.rows[seat];
          return (
            <tr key={seat} className={`${seat === me ? 'me' : ''} ${seat === state.winner ? 'won' : ''}`}>
              <th><i className="dot" style={{ background: color(seat) }} />{name(seat)}</th>
              <td>{row.pegged + row.heels}</td>
              {done && <><td>{points(row.hand) || '–'}</td><td>{points(row.crib)}</td></>}
              <td><b>{state.scores[seat]}</b></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Counted({ title, what }: { title: string; what: CountedHand }) {
  return (
    <div className="counted">
      <h3>{title}<b>{what.total}</b></h3>
      <div className="count-row">
        {sortCards(what.cards).map((card) => <CardView key={card.id} card={card} flip={false} />)}
        {what.starters.length > 0 && <span className="count-plus">+</span>}
        {what.starters.map((card) => <CardView key={card.id} card={card} flip={false} />)}
      </div>
      <p>{what.items.length === 0 ? tr('Nothing this time') : chipsOf(what.items).map((c) => (
        <span key={c.label} className={c.aug ? 'aug' : ''}>{trLabel(c.label)}{c.count > 1 ? ` ×${c.count}` : ''} <b>{c.points}</b></span>
      ))}</p>
    </div>
  );
}

/** The end of a round: one player's cards in full, yours to begin with, and everybody's points. */
function RoundTable({ state, me, name, color, label, waiting, late, onNext }: TableProps & { label: string; late: ReactNode; waiting: number[] | null; onNext: () => void }) {
  const [seat, setSeat] = useState(me);
  const row = state.rows[seat];
  const n = state.rows.length;
  const title = (what: 'hand' | 'crib') => (seat === me ? countOf(0, what, 0) : what === 'hand' ? tr("{name}'s hand", { name: name(seat) }) : tr("{name}'s crib", { name: name(seat) }));
  useEffect(() => { if (state.rows[me].hand!.total > 0) sfx.score(state.rows[me].hand!.total); }, [state, me]);
  return (
    <Sheet label={tr('Round {round}', { round: state.round })} className="big-round">
      <div className="round-hand">
        {row.hand && <Counted title={title('hand')} what={row.hand} />}
        {row.crib && <Counted title={title('crib')} what={row.crib} />}
      </div>
      <ScoreTable state={state} me={me} name={name} color={color} />
      <div className="row round-foot">
        <button type="button" className="btn" onClick={() => setSeat((seat + n - 1) % n)} aria-label={tr('The player before')}>‹</button>
        <button type="button" className="btn" onClick={() => setSeat((seat + 1) % n)} aria-label={tr('The next player')}>›</button>
        {waiting
          ? <><span className="muted">{waiting.length > 0 ? tr('Waiting for {list}…', { list: waiting.map(name).join(', ') }) : tr('Dealing…')}</span>{late}</>
          : <button type="button" className="btn primary" onClick={onNext}>{label}</button>}
      </div>
    </Sheet>
  );
}

function BigOver({ state, me, name, color, earned, again, onNewGame, onHome, onFeedback }: TableProps & {
  earned?: Earned; again: string; onNewGame: () => void; onHome: () => void; onFeedback: () => void;
}) {
  const won = state.winner === me;
  const place = standings(state).find((r) => r.seat === me)!.place;
  const stats = state.stats[me];
  return (
    <Sheet label={tr('Game over')} className={`gameover big-over ${won ? 'won' : 'lost'}`}>
      <div className="gameover-head">
        <p className="eyebrow">{trn(state.round, '{n} round', '{n} rounds')} · {trn(state.rows.length, '{n} player', '{n} players')}</p>
        <h2>{won ? tr('You win') : tr('{name} wins', { name: name(state.winner!) })}</h2>
        {!won && <p className="final">{tr('Your place: {place}', { place })}</p>}
        <p className="muted small">{tr('Pegging')} {stats.pegging} · {tr('Hands')} {stats.hands} · {tr('Cribs')} {stats.cribs} · {tr('Best hand')} {stats.bestHand}</p>
      </div>
      {earned && <EarnedLine earned={earned} />}
      <ScoreTable state={state} me={me} name={name} color={color} />
      <div className="row">
        <button type="button" data-back="" className="btn" onClick={onHome}>{tr('Title screen')}</button>
        <button type="button" className="btn" onClick={onFeedback}>{tr('Send feedback')}</button>
        <button type="button" className="btn primary" onClick={onNewGame}>{again}</button>
      </div>
    </Sheet>
  );
}
