import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HeldAugment, MatchAction, augmentDef, blockingWindow, nextMatchAuto, pendingInMatch, playableAugments,
  windowBlockers,
} from '../../augments';
import { cardText, sortCards } from '../../engine/cards';
import { currentSequence, discardCount, legalPlays } from '../../engine/game';
import { scorePegPlay } from '../../engine/pegging';
import { totalOf } from '../../engine/scoring';
import { useFlip } from '../flip';
import { HUMAN, Session, SessionAction, countingIds, matchOf } from '../session';
import { sfx, setSoundEnabled } from '../sound';
import { SPEED_FACTOR, Settings } from '../storage';
import { Board } from './Board';
import { CardView } from './Card';
import { CountRing } from './CountRing';
import {
  AugmentAnnouncement, AugmentSheet, CountPanel, CribWindow, CutPanel, GameOver, LogDrawer, Menu, RoundSummary,
} from './panels';

const AI = 1;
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
  const [openAugment, setOpenAugment] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const match = useMemo(() => matchOf(session), [session.game, session.aug]);

  useFlip(root, game.round, 380 * Math.min(1, speed + 0.25));

  const engine = useCallback((action: MatchAction) => dispatch({ type: 'engine', action }), [dispatch]);

  // Clear the discard selection whenever the phase moves on.
  useEffect(() => setSelected([]), [game.phase, game.round]);

  // ---- Pacing: run automatic steps and AI turns on timers.
  const paused = showMenu;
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
        case 'cut': delay = 800; break;
        case 'nextSequence': delay = 1400; break;
        case 'count': delay = game.countIndex === 0 ? 900 : 350; break;
      }
      next = { type: 'engine', action: auto };
    } else if (pendingInMatch(match).includes(AI)) {
      next = { type: 'ai', player: AI, level: settings.level };
      delay = game.phase === 'discard' ? 1500 : 1000;
    }
    if (!next) return;
    const action = next;
    const timer = setTimeout(() => dispatch(action), delay * speed);
    return () => clearTimeout(timer);
  }, [game, match, counting, paused, speed, settings.level, dispatch]);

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
  const need = discardCount(game.config);
  const discarding = phase === 'discard' && game.hands[HUMAN].length > 4;
  const showPile = phase === 'pegging' || (phase === 'gameOver' && game.countIndex === 0);
  const cribCards = game.countIndex > game.config.players || myWindowIsCrib(session)
    ? [] : game.crib.filter((c) => !hidden.has(c.id));
  const dealerIsMe = game.dealer === HUMAN;

  // ---- Augments.
  const augmentsOn = session.aug.config.enabled;
  const held = session.aug.hands[HUMAN];
  const playable = useMemo(() => new Set(playableAugments(match, HUMAN).map((h) => h.uid)), [match]);
  const openWindow = blockingWindow(game);
  const blockers = windowBlockers(match);
  const myWindow = !counting && blockers.includes(HUMAN) ? openWindow : null;
  const waitingOnOpponent = !counting && !myWindow && blockers.includes(AI);
  const opened = held.find((h) => h.uid === openAugment) ?? null;
  const playAugment = (h: HeldAugment) => {
    setOpenAugment(null);
    engine({ type: 'augment', player: HUMAN, uid: h.uid });
  };
  const pass = () => engine({ type: 'pass', player: HUMAN });
  const activeFor = (player: number) => session.aug.active.filter((e) => e.player === player);

  const toggle = (id: string) => {
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      return [...cur, id].slice(-need);
    });
  };

  const tapCard = (id: string) => {
    if (discarding) toggle(id);
    else if (myTurn && legal.has(id)) engine({ type: 'play', player: HUMAN, card: id });
  };

  // ---- The prompt under the hand.
  let prompt = '';
  let button: { label: string; onClick: () => void; disabled?: boolean } | null = null;
  if (phase === 'discard') {
    if (discarding) {
      prompt = `Choose ${need} cards for ${dealerIsMe ? 'your' : "your opponent's"} crib`;
      button = {
        label: 'Send to crib',
        disabled: selected.length !== need,
        onClick: () => engine({ type: 'discard', player: HUMAN, cards: selected }),
      };
    } else {
      prompt = 'Your opponent is choosing…';
    }
  } else if (myWindow === 'beforeCut') {
    prompt = 'Before the cut: play an augment, or carry on.';
    button = { label: 'Cut the starter', onClick: pass };
  } else if (myWindow === 'afterCut') {
    prompt = `The starter is ${cardText(game.starter!)}. Play an augment, or carry on.`;
    button = { label: 'Start pegging', onClick: pass };
  } else if (waitingOnOpponent) {
    prompt = 'Your opponent is deciding on an augment…';
  } else if (phase === 'cut') {
    prompt = 'Cutting the starter…';
  } else if (phase === 'pegging') {
    if (game.peg.awaitingReset) {
      prompt = game.peg.count === 31 ? 'Thirty-one. The count starts again.' : `Nobody can play. The count stops at ${game.peg.count}.`;
    } else if (myTurn) {
      prompt = game.peg.count === 0 ? 'Your lead. Tap a card to play it.' : 'Your turn. Tap a card to play it.';
    } else {
      prompt = 'Your opponent is thinking…';
    }
  } else if (phase === 'count') {
    prompt = 'Counting the hands…';
  }

  const seat = (player: number) => {
    const callout = session.callouts[player];
    return (
      <div className={`badge p${player}`}>
        <span className="dot" style={{ background: PEG_COLORS[player] }} />
        <span className="who">{player === HUMAN ? 'You' : 'Opponent'}</span>
        <b className="score" key={session.pegs.front[player]}>{session.pegs.front[player]}</b>
        {game.dealer === player && game.round > 0 && <span className="chip">Dealer</span>}
        {activeFor(player).map((e) => (
          <span key={e.uid} className="chip active" title={augmentDef(e.id).text}>{augmentDef(e.id).name}</span>
        ))}
        {augmentsOn && player === AI && session.aug.hands[AI].length > 0 && (
          <span className="aug-count" aria-label={`Opponent holds ${session.aug.hands[AI].length} augments`}>
            ✦ {session.aug.hands[AI].length}
          </span>
        )}
        {callout && <span key={callout.id} className={`callout tone-${callout.tone}`}>{callout.text}</span>}
      </div>
    );
  };

  const overlayOpen = phase === 'cutForDeal' || (phase === 'deal' && game.round === 0);

  return (
    <div className={`game phase-${phase}`} ref={root}>
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={() => setShowMenu(true)} aria-label="Menu">☰</button>
        <div className="title">
          {game.round > 0 ? <>Round {game.round} <span>· {dealerIsMe ? 'your' : "opponent's"} crib</span></> : 'Cribpocalypse'}
        </div>
        <button type="button" className="icon-btn text" onClick={() => setShowLog(true)}>Log</button>
      </header>

      <div className="board-wrap">
        <Board scores={session.pegs.front} backPegs={session.pegs.back} colors={PEG_COLORS} />
      </div>

      <section className="seat seat-opp" aria-label="Opponent">
        {seat(AI)}
        <div className="hand opp-hand">
          {game.hands[AI].map((card) => <CardView key={card.id} card={card} faceDown />)}
        </div>
      </section>

      <section className="play" aria-label="Table">
        <div className="stock">
          <div className="deck" data-flip-origin="deck">
            {game.starter
              ? <CardView key={game.starter.id} card={game.starter} className="starter" />
              : <div className="card back deck-top" />}
            <span className="label">{game.starter ? 'Starter' : 'Deck'}</span>
          </div>
          <div className={`crib ${dealerIsMe ? 'mine' : 'theirs'}`}>
            <div className="crib-cards">
              {cribCards.map((card, i) => (
                <CardView key={card.id} card={card} faceDown style={{ left: `${i * 9}%`, top: `${i * 2}%` }} />
              ))}
            </div>
            {game.round > 0 && <span className="label">{dealerIsMe ? 'Your crib' : "Opponent's crib"}</span>}
          </div>
        </div>

        <CountRing count={phase === 'pegging' || showPile ? game.peg.count : 0} active={phase === 'pegging'} />

        <div className="pile" aria-label="Cards played">
          {showPile && game.peg.played.map((p, i) => (
            <CardView key={p.card.id} card={p.card}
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
          {seat(HUMAN)}
          {augmentsOn && held.length > 0 && (
            <div className="aug-tray" aria-label="Your augments">
              {held.map((h) => (
                <button key={h.uid} type="button" className={`aug-chip ${playable.has(h.uid) ? 'playable' : ''}`}
                  onClick={() => setOpenAugment(h.uid)}>
                  ✦ {augmentDef(h.id).name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className={`hand your-hand ${myTurn ? 'my-turn' : ''}`}>
          {myHand.map((card) => {
            const playable = myTurn && legal.has(card.id);
            const hint = playable && settings.hints ? totalOf(scorePegPlay(sequence, card)) : 0;
            return (
              <CardView key={card.id} card={card}
                selected={selected.includes(card.id)}
                dimmed={phase === 'pegging' && myTurn && !playable}
                hint={hint}
                onClick={() => tapCard(card.id)}
                disabled={!(discarding || playable)} />
            );
          })}
        </div>
      </section>

      <footer className="prompt">
        <span aria-live="polite">{prompt}</span>
        {button && (
          <button type="button" className="btn primary" disabled={button.disabled} onClick={button.onClick}>
            {button.label}
          </button>
        )}
      </footer>

      {overlayOpen && (
        <CutPanel cuts={phase === 'deal' ? game.cutCards : null} dealer={game.dealer}
          onCut={() => engine({ type: 'cutForDeal' })} onDeal={() => engine({ type: 'deal' })} />
      )}
      {counting && (
        <CountPanel key={`${game.round}-${game.countIndex}`} event={counting.event} stepMs={750 * speed}
          onRevealed={onRevealed} onContinue={() => dispatch({ type: 'ackCount' })} />
      )}
      {phase === 'roundEnd' && !counting && (
        <RoundSummary game={game} round={session.roundStats} onNext={() => engine({ type: 'nextRound' })} />
      )}
      {phase === 'gameOver' && !counting && (
        <GameOver game={game} stats={session.stats} augments={augmentsOn} onAgain={onNewGame} onHome={onHome} />
      )}
      {myWindow === 'cribCount' && (
        <CribWindow game={game} recuts={held.filter((h) => playable.has(h.uid))} onPlay={playAugment} onPass={pass} />
      )}
      {opened && (
        <AugmentSheet held={opened} playable={playable.has(opened.uid)}
          onPlay={() => playAugment(opened)} onClose={() => setOpenAugment(null)} />
      )}
      {session.announcement && (
        <AugmentAnnouncement key={session.announcement.id} player={session.announcement.player}
          augment={session.announcement.augment} />
      )}
      {showLog && <LogDrawer log={session.log} onClose={() => setShowLog(false)} />}
      {showMenu && (
        <Menu settings={settings} onChange={onSettings} onClose={() => setShowMenu(false)}
          onNew={() => { setShowMenu(false); onNewGame(); }} onHome={onHome} />
      )}
    </div>
  );
}

/** True while the player is being asked whether to recut for the crib, which is then shown face up. */
function myWindowIsCrib(session: Session): boolean {
  const match = matchOf(session);
  return !session.counting && blockingWindow(match.game) === 'cribCount' && windowBlockers(match).includes(HUMAN);
}
