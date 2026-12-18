import { WheelEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HeldAugment, MatchAction, augmentDef, blockingWindow, nextMatchAuto, pendingInMatch, playableAugments,
  windowBlockers,
} from '../../augments';
import { cardText, sortCards } from '../../engine/cards';
import { cribOwnerOf, currentSequence, cutForDealPack, cutterOf, discardNeed, legalPlays, startersFor } from '../../engine/game';
import { scorePegPlay } from '../../engine/pegging';
import { scoreCards } from '../../engine/scoring';
import { useFlip } from '../flip';
import { HUMAN, Session, SessionAction, countingIds, matchOf } from '../session';
import { sfx, setSoundEnabled } from '../sound';
import { AUGMENT_SECONDS, SPEED_FACTOR, Settings } from '../storage';
import { Board } from './Board';
import { CardView } from './Card';
import { CountRing } from './CountRing';
import { FeedbackSheet } from './Feedback';
import { FullscreenButton } from './Fullscreen';
import {
  AugmentDock, AugmentSheet, CountPanel, CutPanel, GameOver, LogDrawer, Menu, PlayedBanner, RoundSummary,
  StarterCut, distinctAugments, windowsShort,
} from './panels';

const AI = 1;

/** Lets a mouse wheel move a row that scrolls sideways. */
function wheelSideways(e: WheelEvent<HTMLDivElement>) {
  if (e.deltaY !== 0 && e.deltaX === 0) e.currentTarget.scrollLeft += e.deltaY;
}
const PEG_COLORS = ['#f0683c', '#4fb3e8'];

interface Props {
  session: Session;
  settings: Settings;
  dispatch: (action: SessionAction) => void;
  onSettings: (patch: Partial<Settings>) => void;
  onNewGame: () => void;
  onHome: () => void;
}

export function GameScreen({ session, settings, dispatch, onSettings, onNewGame, onHome }: Props) {
  const { game, counting } = session;
  const speed = SPEED_FACTOR[settings.speed];
  const [selected, setSelected] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [openAugment, setOpenAugment] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const match = useMemo(() => matchOf(session), [session.game, session.aug]);

  useFlip(root, game.round, 380 * Math.min(1, speed + 0.25));

  const engine = useCallback((action: MatchAction) => dispatch({ type: 'engine', action }), [dispatch]);

  // Clear the discard selection whenever the phase moves on.
  useEffect(() => setSelected([]), [game.phase, game.round]);

  // ---- Pacing: run automatic steps and AI turns on timers.
  const paused = showMenu || showFeedback;
  useEffect(() => {
    if (counting || paused) return;
    let next: SessionAction | null = null;
    let delay = 0;
    const auto = nextMatchAuto(match);
    if (auto) {
      switch (auto.type) {
        case 'cutForDeal': return; // waits for a tap
        case 'nextRound': return; // waits for the round summary
        case 'deal':
          if (game.round === 0) return; // waits for a tap after the cut
          delay = 350;
          break;
        case 'cut':
          if (cutterOf(game) === HUMAN) return; // the player picks the card
          delay = 800;
          break;
        case 'nextSequence': delay = 1400; break;
        case 'count': delay = game.countIndex === 0 ? 900 : 350; break;
      }
      next = { type: 'engine', action: auto };
    } else if (pendingInMatch(match).includes(AI)) {
      next = { type: 'ai', player: AI, level: settings.level };
      delay = game.phase === 'discard' ? 1500 : 1000;
    }
    if (!next) return;
    // Leave a beat after an augment so everyone can see what it did.
    if (session.lastEvents.some((e) => e.type === 'augmentPlayed')) delay += 1300;
    const action = next;
    const timer = setTimeout(() => dispatch(action), delay * speed);
    return () => clearTimeout(timer);
  }, [game, match, counting, paused, speed, settings.level, dispatch, session.lastEvents]);

  // ---- Sound.
  useEffect(() => setSoundEnabled(settings.sound), [settings.sound]);
  const lastStep = useRef(session.step);
  useEffect(() => {
    if (session.step === lastStep.current) return;
    lastStep.current = session.step;
    for (const e of session.lastEvents) {
      if (e.type === 'dealt') sfx.deal();
      else if (e.type === 'played' || e.type === 'starter' || e.type === 'discarded') sfx.card();
      else if (e.type === 'go') sfx.go();
      else if (e.type === 'augmentPlayed') sfx.augment();
      else if (e.type === 'score' && (e.source === 'pegging' || e.source === 'heels')) sfx.score(e.points);
      else if (e.type === 'gameOver') (e.winner === HUMAN ? sfx.win : sfx.lose)();
    }
  }, [session.step, session.lastEvents]);

  const onRevealed = useCallback(() => {
    dispatch({ type: 'revealCount' });
  }, [dispatch]);
  useEffect(() => {
    if (counting?.revealed && counting.event.breakdown.total > 0) sfx.score(counting.event.breakdown.total);
  }, [counting?.revealed, counting?.event]);

  // ---- What the table shows.
  const phase = game.phase;
  const hidden = countingIds(session);
  const myTurn = phase === 'pegging' && !game.peg.awaitingReset && game.peg.turn === HUMAN;
  const legal = useMemo(() => new Set(legalPlays(game, HUMAN).map((c) => c.id)), [game]);
  const sequence = useMemo(() => currentSequence(game), [game]);
  const myHand = useMemo(() => sortCards(game.hands[HUMAN]), [game.hands]);
  // A hint that does not give the answer away: on your turn, the played cards
  // that some card of yours would score with shake. Which card is for you to find.
  const scoringWith = useMemo(() => {
    const ids = new Set<string>();
    if (!settings.hints || !myTurn) return ids;
    for (const card of game.hands[HUMAN]) {
      if (!legal.has(card.id)) continue;
      for (const item of scorePegPlay(sequence, card)) {
        for (const c of item.cards) if (c.id !== card.id) ids.add(c.id);
      }
    }
    return ids;
  }, [settings.hints, myTurn, game.hands, legal, sequence]);
  const need = discardNeed(game, HUMAN);
  const discarding = phase === 'discard' && need > 0;
  /** An augment has left the player owing the opponent a card. */
  const owed = session.aug.pending?.player === HUMAN ? session.aug.pending : null;
  const giving = owed !== null && !counting;
  const pick = giving ? 1 : need;
  const showPile = phase === 'pegging' || (phase === 'gameOver' && game.countIndex === 0);
  const dealerIsMe = game.dealer === HUMAN;
  const cribIsMine = cribOwnerOf(game) === HUMAN;

  // ---- Augments.
  const augmentsOn = session.aug.config.enabled;
  const held = session.aug.hands[HUMAN];
  const playable = useMemo(() => new Set(playableAugments(match, HUMAN).map((h) => h.uid)), [match]);
  const openWindow = blockingWindow(game);
  const blockers = windowBlockers(match);
  const myWindow = !counting && blockers.includes(HUMAN) ? openWindow : null;
  const waitingOnOpponent = !counting && !myWindow && blockers.includes(AI);
  const opened = held.find((h) => h.uid === openAugment) ?? null;
  const canPlay = counting ? [] : held.filter((h) => playable.has(h.uid));
  // What can be played now comes first in the tray.
  const trayOrder = useMemo(() => {
    const all = distinctAugments(held);
    const rank = (uid: number) => (!counting && playable.has(uid) ? 0 : 1);
    return [...all].sort((x, y) => rank(x.held.uid) - rank(y.held.uid));
  }, [held, playable, counting]);
  /** While anyone weighs a recut for the crib, it lies face up on the table. */
  const cribOpen = !counting && openWindow === 'cribCount' && blockers.length > 0;
  const cribCards = game.countIndex > game.config.players || cribOpen
    ? [] : game.crib.filter((c) => !hidden.has(c.id));
  const cribPhase = phase === 'count' && game.countIndex >= game.config.players;
  const starter = (cribPhase && game.cribStarter) || game.starter;
  const second = game.extraStarter;
  const starterLabel = !starter ? 'Deck'
    : second ? 'Starters'
    : cribPhase && game.cribStarter ? 'Crib starter'
    : game.burned.length > 0 ? 'Recut starter' : 'Starter';
  const startersText = [starter, second].filter((c) => c !== null).map((c) => cardText(c)).join(' and ');
  /** The player's turn to cut the starter, once any augment decisions are made. */
  const cutting = !counting && phase === 'cut' && cutterOf(game) === HUMAN && nextMatchAuto(match) !== null;
  const starterRecut = starter !== null && (game.burned.length > 0 || starter === game.cribStarter);
  const timed = settings.augmentTimer ? AUGMENT_SECONDS[settings.speed] : null;

  // A soft cue when a decision starts waiting on you.
  useEffect(() => {
    if (myWindow) sfx.window();
  }, [myWindow, game.round]);

  const playAugment = (h: HeldAugment) => {
    setOpenAugment(null);
    engine({ type: 'augment', player: HUMAN, uid: h.uid });
  };
  const pass = () => engine({ type: 'pass', player: HUMAN });
  const activeFor = (player: number) => session.aug.active.filter((e) => e.player === player);

  const toggle = (id: string) => {
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      return [...cur, id].slice(-pick);
    });
  };
  // A selection made for two cards does not carry over when only one is wanted.
  useEffect(() => setSelected((cur) => (cur.length > pick ? cur.slice(-pick) : cur)), [pick]);

  const tapCard = (id: string) => {
    if (discarding || giving) toggle(id);
    else if (myTurn && legal.has(id)) engine({ type: 'play', player: HUMAN, card: id });
  };

  // ---- The prompt under the hand.
  let prompt = '';
  let button: { label: string; onClick: () => void; disabled?: boolean } | null = null;
  if (giving) {
    prompt = `You took the ${cardText(owed!.taken)}. Choose a card to give back`;
    button = {
      label: 'Give it back',
      disabled: selected.length !== 1,
      onClick: () => engine({ type: 'give', player: HUMAN, card: selected[0] }),
    };
  } else if (session.aug.pending) {
    prompt = 'Your opponent is choosing a card to give you…';
  } else if (phase === 'discard') {
    if (discarding) {
      prompt = `Choose ${need} ${need === 1 ? 'card' : 'cards'} for ${dealerIsMe ? 'your' : "your opponent's"} crib`;
      button = {
        label: 'Send to crib',
        disabled: selected.length !== need,
        onClick: () => engine({ type: 'discard', player: HUMAN, cards: selected }),
      };
    } else {
      prompt = 'Your opponent is choosing…';
    }
  } else if (waitingOnOpponent) {
    prompt = 'Your opponent is deciding on an augment…';
  } else if (phase === 'cut') {
    prompt = cutting ? 'Your cut.' : 'Cutting the starter…';
  } else if (phase === 'pegging') {
    if (game.peg.awaitingReset) {
      prompt = game.peg.count === 31 ? 'Thirty-one. The count starts again.' : `Nobody can play. The count stops at ${game.peg.count}.`;
    } else if (myTurn) {
      prompt = game.peg.again === HUMAN ? 'Your turn. You play again after this card.'
        : canPlay.length > 0 ? 'Your turn. Play a card, or play an augment first:'
        : game.peg.count === 0 ? 'Your lead. Tap a card to play it.' : 'Your turn. Tap a card to play it.';
    } else {
      prompt = 'Your opponent is thinking…';
    }
  } else if (phase === 'count') {
    prompt = 'Counting the hands…';
  }

  // ---- The augment dock: the moment the game waits on your augment decision.
  const DOCK = {
    beforeCut: { title: 'Before the cut', hint: 'Play one now, or cut the starter.', skip: 'Cut the starter' },
    afterCut: {
      title: 'After the cut',
      hint: second ? `The starters are ${startersText}.` : game.starter ? `The starter is ${cardText(game.starter)}.` : '',
      skip: 'Start pegging',
    },
    cribCount: { title: 'Before the crib is counted', hint: 'The crib is face up.', skip: 'Count it' },
  } as const;
  const dock = myWindow && myWindow in DOCK ? DOCK[myWindow as keyof typeof DOCK] : null;
  const cribUp = cribOpen ? sortCards(game.crib) : [];
  const cribScore = cribOpen && starter ? scoreCards(game.crib, startersFor(game, cribOwnerOf(game), true), true).total : 0;

  // The latest thing said at the table: a score, a go, an augment drawn.
  const said = session.callouts
    .map((callout, player) => (callout ? { ...callout, player } : null))
    .filter((c) => c !== null)
    .sort((a, b) => b.id - a.id)[0] ?? null;

  const seat = (player: number) => {
    return (
      <div className={`badge p${player}`}>
        <span className="dot" style={{ background: PEG_COLORS[player] }} />
        <span className="who">{player === HUMAN ? 'You' : 'Opponent'}</span>
        <b className="score" key={session.pegs.front[player]}>{session.pegs.front[player]}</b>
        {game.dealer === player && game.round > 0 && <span className="chip">Dealer</span>}
        {player !== HUMAN && effects(player)}
        {augmentsOn && player === AI && session.aug.hands[AI].length > 0 && (
          <span className="aug-count" aria-label={`Opponent holds ${session.aug.hands[AI].length} augments`}>
            ✦ {session.aug.hands[AI].length}
          </span>
        )}
      </div>
    );
  };

  /** What is in force for a player this round: active augments and what they changed. */
  const effects = (player: number) => (
    <>
      {game.cribOwner === player && game.dealer !== player && <span className="chip active">✦ Has the crib</span>}
      {game.noStarter[player] && <span className="chip active" title="This hand counts without the starter">✦ No starter</span>}
      {game.peg.again === player && <span className="chip active">✦ Plays twice</span>}
      {activeFor(player).map((e) => (
        <span key={e.uid} className="chip active" title={augmentDef(e.id).summary}>✦ {augmentDef(e.id).name}</span>
      ))}
    </>
  );
  const myEffects = game.cribOwner === HUMAN && game.dealer !== HUMAN || game.noStarter[HUMAN]
    || game.peg.again === HUMAN || activeFor(HUMAN).length > 0;

  const banner = (player: number) => session.announcement?.player === player && (
    <PlayedBanner key={session.announcement.id} player={player}
      augment={session.announcement.augment} detail={session.announcement.detail} />
  );

  const overlayOpen = phase === 'cutForDeal' || (phase === 'deal' && game.round === 0);

  return (
    <div className={`game phase-${phase} ${cribOpen ? 'crib-open' : ''}`} ref={root}>
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => setShowMenu(true)} aria-label="Menu">☰</button>
        <div className="title">
          {game.round > 0 ? <>Round {game.round} <span>· {cribIsMine ? 'your' : "opponent's"} crib</span></> : 'Cribpocalypse'}
        </div>
        <div className="top-right">
          <FullscreenButton />
          <button type="button" className="icon-btn text" onClick={() => setShowLog(true)}>Log</button>
        </div>
      </header>

      <div className="board-wrap">
        <Board scores={session.pegs.front} backPegs={session.pegs.back} colors={PEG_COLORS} />
      </div>

      <section className="seat seat-opp" aria-label="Opponent">
        {banner(AI)}
        {seat(AI)}
        <div className="hand opp-hand">
          {game.hands[AI].map((card) => <CardView key={card.id} card={card} faceDown />)}
        </div>
      </section>

      <section className="play" aria-label="Table">
        <div className="stock">
          <div className="deck" data-flip-origin="deck">
            {starter ? (
              <div className={`starters ${second ? 'two' : ''}`}>
                <CardView key={starter.id} card={starter} className="starter" />
                {second && <CardView key={second.id} card={second} className="starter" />}
              </div>
            ) : <div className="card back deck-top" />}
            <span className={`label ${starterRecut ? 'recut' : ''}`}>{starterLabel}</span>
          </div>
          <div className={`crib ${cribIsMine ? 'mine' : 'theirs'}`}>
            <div className="crib-cards">
              {cribCards.map((card, i) => (
                <CardView key={card.id} card={card} faceDown style={{ left: `${i * 9}%`, top: `${i * 2}%` }} />
              ))}
            </div>
            {game.round > 0 && <span className="label">{cribIsMine ? 'Your crib' : "Opponent's crib"}</span>}
          </div>
        </div>

        <CountRing count={phase === 'pegging' || showPile ? game.peg.count : 0} active={phase === 'pegging'} />

        <p className="ticker" aria-live="polite">
          {said && (
            <span key={said.id} className={`say p${said.player} tone-${said.tone}`}>
              <i className="dot" style={{ background: PEG_COLORS[said.player] }} />
              <b>{said.player === HUMAN ? 'You' : 'Opponent'}</b><span>{said.text}</span>
            </span>
          )}
        </p>

        <div className={`pile ${cribOpen ? 'crib-open' : ''}`} aria-label={cribOpen ? 'The crib' : 'Cards played'}>
          {cribOpen && (
            <>
              <p className="crib-note">
                {cribIsMine ? 'Your crib' : "Opponent's crib"} scores <b>{cribScore}</b> with
                the {startersText} {second ? 'starters' : 'starter'}.
              </p>
              <div className="crib-up">
                {cribUp.map((card) => <CardView key={card.id} card={card} />)}
              </div>
            </>
          )}
          {showPile && game.peg.played.map((p, i) => (
            <CardView key={p.card.id} card={p.card}
              wiggle={scoringWith.has(p.card.id)}
              className={[
                p.player === HUMAN ? 'mine' : 'theirs',
                p.seq !== game.peg.seq ? 'old' : '',
                i > 0 && game.peg.played[i - 1].seq !== p.seq ? 'gap' : '',
              ].join(' ')} />
          ))}
          {showPile && game.peg.played.length === 0 && <span className="pile-empty">Played cards go here</span>}
        </div>
      </section>

      <section className="seat seat-you" aria-label="You">
        <div className="you-top">
          {banner(HUMAN)}
          {seat(HUMAN)}
          {augmentsOn && (held.length > 0 || myEffects) && (
            <div className="aug-tray" aria-label="Your augments" onWheel={wheelSideways}>
              {effects(HUMAN)}
              {trayOrder.map(({ held: h, copies }) => {
                const now = !counting && playable.has(h.uid);
                return (
                  <button key={h.uid} type="button" className={`aug-chip ${now ? 'playable' : ''}`}
                    onClick={() => setOpenAugment(h.uid)}>
                    <b>✦ {augmentDef(h.id).name}{copies > 1 ? ` ×${copies}` : ''}</b>
                    <small>{now ? 'play now' : windowsShort(augmentDef(h.id))}</small>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className={`hand your-hand ${myTurn ? 'my-turn' : ''}`}>
          {myHand.map((card) => {
            const playable = myTurn && legal.has(card.id);
            return (
              <CardView key={card.id} card={card}
                selected={selected.includes(card.id)}
                highlight={giving && card.id === owed!.taken.id}
                dimmed={!giving && phase === 'pegging' && myTurn && !playable}
                onClick={() => tapCard(card.id)}
                disabled={!(discarding || giving || playable)} />
            );
          })}
        </div>
      </section>

      {dock && canPlay.length > 0 && !giving ? (
        <footer className="prompt docked">
          <AugmentDock key={`${game.round}:${myWindow}:${held.length}:${timed}`}
            title={dock.title} hint={dock.hint} playable={canPlay} skipLabel={dock.skip}
            seconds={timed} paused={showMenu || showFeedback || showLog || opened !== null}
            onPlay={playAugment} onSkip={pass} />
        </footer>
      ) : (
        <footer className="prompt">
          <span className="prompt-text" aria-live="polite">{prompt}</span>
          <div className="prompt-actions" onWheel={wheelSideways}>
            {button && (
              <button type="button" className="btn primary" disabled={button.disabled} onClick={button.onClick}>
                {button.label}
              </button>
            )}
            {(myTurn || discarding) && !giving && distinctAugments(canPlay).map(({ held: h, copies }) => (
              <button key={h.uid} type="button" className="btn aug-btn" onClick={() => playAugment(h)}>
                ✦ {augmentDef(h.id).name}{copies > 1 ? ` ×${copies}` : ''}
              </button>
            ))}
          </div>
        </footer>
      )}

      {overlayOpen && (
        <CutPanel cuts={game.cutCards} tied={phase === 'cutForDeal' && game.cutCards !== null} dealer={game.dealer}
          pack={cutForDealPack(game).length}
          onPick={(index) => dispatch({ type: 'cutForDeal', index })} onDeal={() => engine({ type: 'deal' })} />
      )}
      {cutting && !showMenu && !showFeedback && !showLog && (
        <StarterCut key={game.round} count={game.deck.length} onPick={(index) => engine({ type: 'cut', index })} />
      )}
      {counting && (
        <CountPanel key={`${game.round}-${game.countIndex}`} event={counting.event} stepMs={750 * speed}
          recut={counting.event.what === 'crib' && game.cribStarter !== null}
          onRevealed={onRevealed} onContinue={() => dispatch({ type: 'ackCount' })} />
      )}
      {phase === 'roundEnd' && !counting && (
        <RoundSummary game={game} round={session.roundStats} onNext={() => engine({ type: 'nextRound' })} />
      )}
      {phase === 'gameOver' && !counting && !showFeedback && (
        <GameOver game={game} stats={session.stats} augments={augmentsOn} onAgain={onNewGame} onHome={onHome}
          onFeedback={() => setShowFeedback(true)} />
      )}
      {opened && (
        <AugmentSheet held={opened} playable={playable.has(opened.uid)}
          onPlay={() => playAugment(opened)} onClose={() => setOpenAugment(null)} />
      )}
      {showLog && <LogDrawer log={session.log} onClose={() => setShowLog(false)} />}
      {showMenu && (
        <Menu settings={settings} onChange={onSettings} onClose={() => setShowMenu(false)}
          onNew={() => { setShowMenu(false); onNewGame(); }} onHome={onHome}
          onFeedback={() => { setShowMenu(false); setShowFeedback(true); }} />
      )}
      {showFeedback && (
        <FeedbackSheet where="game" session={session} settings={settings} onClose={() => setShowFeedback(false)} />
      )}
    </div>
  );
}
