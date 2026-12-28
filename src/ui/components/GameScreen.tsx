import { Earned } from '../../progress';
import { WheelEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HeldAugment, MatchAction, augmentDef, blockingWindow, dropNeed, handlerFor, isHouseRule, nextMatchAuto, offerFor, pendingInMatch,
  playableAugments, rulesFull, windowBlockers,
} from '../../augments';
import { cardText, sortCards } from '../../engine/cards';
import { canGoHigh, cribOwnerOf, cutForDealPack, cutterOf, discardNeed, legalPlays, startersFor } from '../../engine/game';
import { scoreCards } from '../../engine/scoring';
import { useFlip } from '../flip';
import { scoringWith } from '../hints';
import { TableAction } from '../../online';
import { Session, SessionAction, countingIds, cutForDealAction, matchOf, nameOf } from '../session';
import { sfx, setSoundEnabled } from '../sound';
import { AUGMENT_SECONDS, SPEED_FACTOR, Settings, loadName } from '../storage';
import { Board } from './Board';
import { CardView } from './Card';
import { CountRing } from './CountRing';
import { FeedbackSheet } from './Feedback';
import { Drift } from './Drift';
import { FullscreenButton } from './Fullscreen';
import {
  AugmentArt, AugmentDock, AugmentPick, AugmentSheet, CountPanel, CutPanel, GameOver, LogDrawer, Menu, PlayedBanner, RoundSummary,
  RuleSheet, RuleStrip, StarterCut, TableOver, TurnPanel, distinctAugments, windowsShort,
} from './panels';
import { trx } from '../words';
import { GAME_NAME, tr, trData, trn } from '../../text';

/** Lets a mouse wheel move a row that scrolls sideways. */
function wheelSideways(e: WheelEvent<HTMLDivElement>) {
  if (e.deltaY !== 0 && e.deltaX === 0) e.currentTarget.scrollLeft += e.deltaY;
}
const NONE: ReadonlySet<number> = new Set();
/** Each seat's colour, from the theme. */
const PEG_COLORS = ['var(--you)', 'var(--opp)'];

/** The link to a table shared with another phone. Without one, the opponent is the AI. */
export interface TableLink {
  code: string;
  /** What the other player calls themselves, or empty. */
  opponent: string;
  /** A move that has been made but not yet shown on this screen. */
  next: { seat: number; action: TableAction | null } | null;
  /** Shows that move. */
  advance: () => void;
  /** Makes a move. It reaches this screen through the table, like anyone's. */
  send: (action: TableAction) => void;
  /** True while a move of this device's is on its way. */
  busy: boolean;
  /** The kind of move this player has asked for that is not yet stored, if any. */
  asked: TableAction['type'] | null;
  /** True when a move is taking long to send. */
  slow: boolean;
  /** Ends play at the table for both players. */
  end: () => void;
  /** True once this player has asked for that. */
  ending: boolean;
  /** The seat that ended play, or null while the table is open. */
  ended: number | null;
  /** True when the table has run out of time. */
  closed: boolean;
  /** Whether the other player's phone is at the table now. Null when that is not known. */
  present: boolean | null;
  /** The turn timer, in seconds, or 0 for none. */
  timer: number;
  /** The decision being timed: whose it is, and when their time is up by this device's clock. */
  clock: { seat: number; endsAt: number } | null;
  /** A line about something the table did, such as playing for a player who ran out of time. Empty when there is none. */
  note: string;
}

/** The time a player has left for their decision, counting down. */
function TurnClock({ endsAt, mine }: { endsAt: number; mine: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [endsAt]);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const text = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  return (
    <span className={`turn-clock ${left <= 10 ? 'low' : ''}`} role="timer"
      aria-label={mine ? trn(left, 'You have {n} second', 'You have {n} seconds') : trn(left, 'They have {n} second', 'They have {n} seconds')}>
      {text}
    </span>
  );
}

/** How long a move from the other phone waits after the last change on screen, so nothing flashes past. */
const SHOW_GAP: Partial<Record<TableAction['type'], number>> = {
  nextSequence: 1400, count: 350, showCrib: 350, deal: 350, nextRound: 0, newGame: 0,
};

/** Someone teaching the game: what they say, and what they are waiting for. */
export interface Coach {
  say: string;
  /** True while this is a hint after a wrong move. */
  hint: boolean;
  /** Which lesson, and how far through it: steps done, of all there are. */
  title: string;
  progress: [number, number];
  /** The game stands still while there is something to read or answer. */
  hold: boolean;
  /** A button to go on, or numbers to choose from. */
  buttons: { label: string; onClick: () => void }[];
  /** How many cards of the hand to tap, and what to do with them. */
  find: number;
  onFind: (cards: string[]) => void;
}

interface Props {
  net?: TableLink;
  coach?: Coach;
  /** What this game has earned, once it is over. */
  earned?: Earned;
  session: Session;
  settings: Settings;
  dispatch: (action: SessionAction) => void;
  onSettings: (patch: Partial<Settings>) => void;
  onNewGame: () => void;
  onHome: () => void;
}

export function GameScreen({ net, coach, earned, session, settings, dispatch, onSettings, onNewGame, onHome }: Props) {
  const { game, counting, me } = session;
  const them = 1 - me;
  const speed = SPEED_FACTOR[settings.speed];
  const [selected, setSelected] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [openAugment, setOpenAugment] = useState<number | null>(null);
  const [showRules, setShowRules] = useState(false);
  /** An ace waiting to be told what it counts as. */
  const [ace, setAce] = useState<string | null>(null);
  /** A House Rule waiting to be told which other one makes way for it. */
  const [incoming, setIncoming] = useState<number | null>(null);
  /** An augment waiting to be told which playing card it acts on. */
  const [swapping, setSwapping] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const teacher = useRef<HTMLElement>(null);
  // Whatever has to be chosen while someone is teaching starts below what they say, however long that is.
  const taught = coach !== undefined;
  useEffect(() => {
    const box = teacher.current;
    if (!box) return undefined;
    const measure = () => root.current?.style.setProperty('--coach-end', `${Math.ceil(box.getBoundingClientRect().bottom)}px`);
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    window.addEventListener('resize', measure);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [taught]);
  const match = useMemo(() => matchOf(session), [session.game, session.aug]);
  /** Play at a shared table has stopped: someone ended it, or it ran out of time. */
  const stopped = net ? net.ended !== null || net.closed : false;
  const otherName = net?.opponent || tr('Your opponent');
  const [myName] = useState(loadName);
  /** Stopped with the game unfinished. A finished game keeps its result on screen instead. */
  const cutShort = stopped && !(game.phase === 'gameOver' && !counting);

  useFlip(root, game.round, 380 * Math.min(1, speed + 0.25));

  const send = net?.send;
  const engine = useCallback((action: MatchAction) => {
    if (send) send(action);
    else dispatch({ type: 'engine', action });
  }, [dispatch, send]);

  // A question half asked does not outlive the moment it was asked in.
  useEffect(() => { setAce(null); setIncoming(null); setSwapping(null); }, [session.step]);

  // Clear the discard selection whenever the phase moves on.
  useEffect(() => setSelected([]), [game.phase, game.round]);

  // ---- Pacing: run automatic steps and AI turns on timers.
  const paused = showMenu || showFeedback || coach?.hold === true;
  /** When the table last changed on this screen. */
  const changedAt = useRef(Date.now());
  useEffect(() => {
    changedAt.current = Date.now();
  }, [session.step]);
  const waiting = net?.next ?? null;
  const advance = net?.advance;
  const busy = net?.busy ?? false;
  const asked = net?.asked ?? null;
  useEffect(() => {
    if (counting || paused) return;
    // Leave a beat after an augment so everyone can see what it did.
    const beat = session.lastEvents.some((e) => e.type === 'augmentPlayed') ? 1300
      : session.lastEvents.some((e) => e.type === 'hiddenCard') ? 1500 : 0;
    const since = Date.now() - changedAt.current;

    if (waiting && advance) {
      // A move from the table that this screen has not shown yet.
      const kind = waiting.action?.type;
      const theirs = waiting.seat !== me;
      // The other player moving on does not close this player's round summary or result.
      // Unless this player has asked for the same thing.
      if (theirs && (kind === 'nextRound' || kind === 'newGame') && asked !== kind) return;
      const gap = theirs && kind ? (SHOW_GAP[kind] ?? 450) + beat : 0;
      const timer = setTimeout(advance, Math.max(0, gap * speed - since));
      return () => clearTimeout(timer);
    }
    if (busy) return;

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
          // The player picks the card. Across two phones, so does the other player.
          if (cutterOf(game) === me || session.remote) return;
          delay = 800;
          break;
        case 'nextSequence': delay = 1400; break;
        case 'count': delay = game.countIndex === 0 ? 900 : 350; break;
        case 'showCrib': delay = 350; break;
      }
      next = { type: 'engine', action: auto };
    } else if (!session.remote && pendingInMatch(match).includes(them)) {
      next = { type: 'ai', player: them, level: settings.level };
      delay = dropNeed(match, them) > 0 || offerFor(match, them).length > 0 ? 600 : game.phase === 'discard' ? 1500 : game.phase === 'count' ? 2200 : 1000;
    }
    if (!next) return;
    delay = (delay + beat) * speed;
    const action = next;
    if (send && action.type === 'engine') {
      // Either phone may take the steps nobody decides. The one that joined hangs
      // back a moment, so that as a rule only one of them writes each step.
      const step = action.action;
      const timer = setTimeout(() => send(step), Math.max(0, delay - since) + (me === 0 ? 0 : 1200));
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => dispatch(action), delay);
    return () => clearTimeout(timer);
  }, [game, match, counting, paused, speed, settings.level, dispatch, session.lastEvents, session.remote,
    waiting, advance, busy, asked, send, me, them]);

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
      else if (e.type === 'gameOver') (e.winner === me ? sfx.win : sfx.lose)();
    }
  }, [session.step, session.lastEvents]);

  // Points stir up whatever is moving over the table.
  const stir = session.lastEvents.reduce((sum, e) => sum + (e.type === 'score' ? e.points : 0), 0);

  const onRevealed = useCallback(() => {
    dispatch({ type: 'revealCount' });
  }, [dispatch]);
  useEffect(() => {
    if (counting?.revealed && counting.event.breakdown.total > 0) sfx.score(counting.event.breakdown.total);
  }, [counting?.revealed, counting?.event]);

  // ---- What the table shows.
  const phase = game.phase;
  const hidden = countingIds(session);
  const myTurn = phase === 'pegging' && !game.peg.awaitingReset && game.peg.turn === me;
  const legal = useMemo(() => new Set(legalPlays(game, me).map((c) => c.id)), [game]);
  const myHand = useMemo(() => sortCards(game.hands[me]), [game.hands]);
  const shaking = useMemo(() => (settings.hints && myTurn ? scoringWith(game, me, legal) : new Set<string>()), [settings.hints, myTurn, game, legal, me]);
  const need = discardNeed(game, me);
  /** Augments held beyond the limit. They go before anything else. */
  const over = dropNeed(match, me);
  /** Cards from the player's own deck, to keep one of. This comes before everything else. */
  const offer = offerFor(match, me);
  const discarding = phase === 'discard' && need > 0 && over === 0 && offer.length === 0;
  /** An augment has left the player owing the opponent a card. */
  const owed = session.aug.pending?.player === me ? session.aug.pending : null;
  const giving = owed !== null && !counting;
  const finding = coach?.find ?? 0;
  const pick = finding || (giving || swapping !== null ? 1 : need);
  const showPile = phase === 'pegging' || (phase === 'gameOver' && game.countIndex === 0);
  const dealerIsMe = game.dealer === me;
  const cribIsMine = cribOwnerOf(game) === me;

  // ---- Augments.
  const augmentsOn = session.aug.config.enabled;
  const held = session.aug.hands[me];
  const playable = useMemo(() => new Set(playableAugments(match, me).map((h) => h.uid)), [match]);
  const openWindow = blockingWindow(game);
  const blockers = windowBlockers(match);
  const myWindow = !counting && blockers.includes(me) ? openWindow : null;
  const waitingOnOpponent = !counting && !myWindow && blockers.includes(them);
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
  const starterLabel = !starter ? tr('Deck|the pack of cards on the table')
    : second ? tr('Top cards')
    : cribPhase && game.cribStarter ? tr("Crib's top card")
    : game.burned.length > 0 ? tr('Recut top card') : tr('Top card');
  const startersText = !starter ? '' : second ? tr('{name} and {name2}', { name: cardText(starter), name2: cardText(second) }) : cardText(starter);
  /** The player's turn to cut the starter, once any augment decisions are made. */
  const cutting = !counting && !coach?.hold && phase === 'cut' && cutterOf(game) === me && nextMatchAuto(match) !== null;
  const starterRecut = starter !== null && (game.burned.length > 0 || starter === game.cribStarter);
  const timed = settings.augmentTimer && !coach ? AUGMENT_SECONDS[settings.speed] : null;

  // A soft cue when a decision starts waiting on you.
  useEffect(() => {
    if (myWindow) sfx.window();
  }, [myWindow, game.round]);

  /** The newest augments, as many as are over the limit: marked as new when there is one to drop. */
  const fresh = new Set(held.map((h) => h.uid).sort((a, b) => b - a).slice(0, over));

  const playAugment = (h: HeldAugment) => {
    setOpenAugment(null);
    if (handlerFor(augmentDef(h.id)).needsCard) setSwapping(h.uid);
    else if (isHouseRule(augmentDef(h.id)) && rulesFull(session.aug)) setIncoming(h.uid);
    else engine({ type: 'augment', player: me, uid: h.uid });
  };
  const pass = () => engine({ type: 'pass', player: me });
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
    if (finding) {
      const cards = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
      setSelected(cards.length < finding ? cards : []);
      if (cards.length === finding) coach!.onFind(cards);
    } else if (discarding || giving) toggle(id);
    else if (myTurn && legal.has(id)) {
      const card = game.hands[me].find((c) => c.id === id);
      // An ace that could be either is asked about; any other card just goes down.
      if (card && canGoHigh(game, card)) setAce((cur) => (cur === id ? null : id));
      else engine({ type: 'play', player: me, card: id });
    }
  };
  const playAce = (high: boolean) => {
    if (ace) engine({ type: 'play', player: me, card: ace, ...(high ? { high } : {}) });
  };

  // ---- The prompt under the hand.
  let prompt = '';
  /** The other player is being waited for. */
  let theirs = false;
  let button: { label: string; onClick: () => void; disabled?: boolean } | null = null;
  if (offer.length > 0) {
    prompt = tr('Choose an augment to keep');
  } else if (over > 0) {
    prompt = trn(over, 'Drop an augment first', 'Drop {n} augments first');
  } else if (giving) {
    prompt = tr('You took the {card}. Choose a card to give back', { card: cardText(owed!.taken) });
    button = {
      label: tr('Give it back'),
      disabled: selected.length !== 1,
      onClick: () => engine({ type: 'give', player: me, card: selected[0] }),
    };
  } else if (session.aug.pending) {
    prompt = tr('{name} is choosing a card to give you…', { name: otherName });
    theirs = true;
  } else if (phase === 'discard') {
    if (discarding && swapping !== null) {
      prompt = tr('Tap the card to swap');
      button = {
        label: tr('Swap it'),
        disabled: selected.length !== 1,
        onClick: () => engine({ type: 'augment', player: me, uid: swapping, card: selected[0] }),
      };
    } else if (discarding) {
      prompt = dealerIsMe ? trn(need, 'Choose {n} card for your crib', 'Choose {n} cards for your crib') : trn(need, "Choose {n} card for your opponent's crib", "Choose {n} cards for your opponent's crib");
      button = {
        label: tr('Send to crib'),
        disabled: selected.length !== need,
        onClick: () => engine({ type: 'discard', player: me, cards: selected }),
      };
    } else {
      prompt = tr('{name} is choosing…', { name: otherName });
      theirs = true;
    }
  } else if (waitingOnOpponent) {
    prompt = tr('{name} is deciding on an augment…', { name: otherName });
    theirs = true;
  } else if (phase === 'cut') {
    prompt = cutting ? tr('Your cut.') : tr('Cutting the deck…');
  } else if (phase === 'pegging') {
    if (game.peg.awaitingReset) {
      prompt = game.peg.count === 31 ? tr('Thirty-one. The count starts again.') : tr('Nobody can play. The count stops at {count}.', { count: game.peg.count });
    } else if (myTurn && ace) {
      prompt = tr('Your ace: 1 or {n}?', { n: game.rules.aceHigh });
    } else if (myTurn) {
      prompt = game.peg.again === me ? tr('Your turn. You play again after this card.')
        : canPlay.length > 0 ? tr('Your turn. Play a card or an augment.')
        : game.peg.count === 0 ? tr('Your lead. Tap a card to play it.') : tr('Your turn. Tap a card to play it.');
    } else {
      prompt = tr('{name} is thinking…', { name: otherName });
      theirs = true;
    }
  } else if (phase === 'count') {
    prompt = tr('Counting the hands…');
  }

  // At a shared table, say whether whoever is being waited for is there.
  if (net && !stopped && theirs && net.present === false) {
    prompt = net.timer > 0 ? tr('{name} is away. The game plays for them when their time is up.', { name: otherName })
      : tr('{name} is away. Waiting for them to come back…', { name: otherName });
  }
  if (net?.note) prompt = net.note;
  if (net?.slow) prompt = tr('Trouble reaching the table. Still trying…');
  if (net?.ending && !stopped) prompt = tr('Ending the game…');

  // Someone teaching says what to do instead.
  if (coach && !button) prompt = '';
  if (coach?.hold) { prompt = ''; button = null; }

  // ---- The augment dock: the moment the game waits on your augment decision.
  const DOCK = {
    beforeCut: { title: tr('Before the cut'), hint: tr('You can play an augment now or cut the deck.'), skip: tr('Cut the deck') },
    afterCut: {
      title: tr('After the cut'),
      hint: second ? tr('The top cards are {card}.', { card: startersText }) : game.starter ? tr('The top card is {card}.', { card: cardText(game.starter) }) : '',
      skip: tr('Start pegging'),
    },
    cribCount: { title: tr('Before the crib is counted'), hint: tr('The crib is face up.'), skip: tr('Count it') },
  } as const;
  const dock = myWindow && myWindow in DOCK ? DOCK[myWindow as keyof typeof DOCK] : null;
  const cribUp = cribOpen ? sortCards(game.crib) : [];
  const cribScore = cribOpen && starter ? scoreCards(game.crib, startersFor(game, cribOwnerOf(game), true), true, game.rules).total : 0;

  // The latest thing said at the table: a score, a go, an augment drawn.
  const said = session.callouts
    .map((callout, player) => (callout ? { ...callout, player } : null))
    .filter((c) => c !== null)
    .sort((a, b) => b.id - a.id)[0] ?? null;

  const seat = (player: number) => {
    return (
      <div className={`badge p${player}`}>
        <span className="dot" style={{ background: PEG_COLORS[player] }} />
        <span className="who">{player !== me && net?.opponent ? net.opponent : player === me && myName ? myName : nameOf(player, me)}</span>
        {player !== me && net && net.present !== null && (
          <span className={`presence ${net.present ? 'here' : 'away'}`}>{net.present ? tr('here') : tr('away')}</span>
        )}
        {net?.clock?.seat === player && !counting && <TurnClock endsAt={net.clock.endsAt} mine={player === me} />}
        <b className="score" key={session.pegs.front[player]}>{session.pegs.front[player]}</b>
        {game.dealer === player && game.round > 0 && <span className="chip">{tr('Dealer')}</span>}
        {player !== me && effects(player)}
        {augmentsOn && player === them && session.aug.hands[them].length > 0 && (
          <span className="aug-count" aria-label={tr('Opponent holds {n} augments', { n: session.aug.hands[them].length })}>
            ✦ {session.aug.hands[them].length}
          </span>
        )}
      </div>
    );
  };

  /** What is in force for a player this round: active augments and what they changed. */
  const effects = (player: number) => (
    <>
      {game.cribOwner === player && game.dealer !== player && <span className="chip active">{tr('✦ Has the crib')}</span>}
      {game.noStarter[player] && <span className="chip active" title={tr('This hand counts without the top card')}>{tr('✦ No top card')}</span>}
      {game.peg.again === player && <span className="chip active">{tr('✦ Plays twice')}</span>}
      {activeFor(player).map((e) => (
        <span key={e.uid} className="chip active" title={trData(augmentDef(e.id).summary)}>✦ {trData(augmentDef(e.id).name)}</span>
      ))}
    </>
  );
  const myEffects = game.cribOwner === me && game.dealer !== me || game.noStarter[me]
    || game.peg.again === me || activeFor(me).length > 0;

  const banner = (player: number) => session.announcement?.player === player && (
    <PlayedBanner key={session.announcement.id} me={me} player={player}
      augment={session.announcement.augment} detail={session.announcement.detail} />
  );

  const overlayOpen = !cutShort && (phase === 'cutForDeal' || (phase === 'deal' && game.round === 0));

  return (
    <div className={`game phase-${phase} ${cribOpen ? 'crib-open' : ''} ${coach ? 'coached' : ''}`} ref={root}>
      {settings.motion && <Drift at={session.step} stir={stir} />}
      <header className="topbar">
        <div className="top-left">
          {coach
            ? <button type="button" data-back="" className="icon-btn" onClick={onHome} aria-label={tr('Leave the lesson')}>✕</button>
            : <button type="button" data-back="" className="icon-btn" onClick={() => setShowMenu(true)} aria-label={tr('Menu')}>☰</button>}
          <RuleStrip rules={session.aug.rules} onOpen={() => setShowRules(true)} />
        </div>
        <div className="title">
          {game.round > 0 ? <>{tr('Round {round}', { round: game.round })} <span>· {cribIsMine ? tr('Your crib') : tr("Opponent's crib")}</span></> : GAME_NAME}
        </div>
        <div className="top-right">
          {!coach && <FullscreenButton />}
          {!coach && <button type="button" className="icon-btn text" onClick={() => setShowLog(true)}>{tr('Log')}</button>}
        </div>
      </header>
      {coach && (
        <aside ref={teacher} className={`coach ${coach.hint ? 'hint' : ''}`} aria-label={coach.title}>
          <i className="coach-bar" style={{ width: `${(coach.progress[0] / coach.progress[1]) * 100}%` }} />
          <p key={coach.say} aria-live="polite">{coach.say}</p>
          {coach.buttons.map((b) => <button key={b.label} type="button" className="btn primary" onClick={b.onClick}>{b.label}</button>)}
        </aside>
      )}

      <div className="board-wrap">
        <Board scores={session.pegs.front} backPegs={session.pegs.back} colors={PEG_COLORS} />
      </div>

      <section className="seat seat-opp" aria-label={tr('Opponent')}>
        {banner(them)}
        {seat(them)}
        <div className="hand opp-hand">
          {game.hands[them].map((card) => (
            <CardView key={card.id} card={card} faceDown={!session.aug.peeks.some((p) => p.player === me && p.card === card.id)} />
          ))}
        </div>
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
            <span className={`label ${starterRecut ? 'recut' : ''}`}>{starterLabel}</span>
          </div>
          <div className={`crib ${cribIsMine ? 'mine' : 'theirs'}`}>
            <div className="crib-cards">
              {cribCards.map((card, i) => (
                <CardView key={card.id} card={card} faceDown style={{ left: `${i * 9}%`, top: `${i * 2}%` }} />
              ))}
            </div>
            {game.round > 0 && <span className="label">{cribIsMine ? tr('Your crib') : tr("Opponent's crib")}</span>}
          </div>
        </div>

        <CountRing count={phase === 'pegging' || showPile ? game.peg.count : 0} active={phase === 'pegging'} />

        <p className="ticker" aria-live="polite">
          {said && (
            <span key={said.id} className={`say p${said.player} tone-${said.tone}`}>
              <i className="dot" style={{ background: PEG_COLORS[said.player] }} />
              <b>{nameOf(said.player, me)}</b><span>{said.text}</span>
            </span>
          )}
        </p>

        <div className={`pile ${cribOpen ? 'crib-open' : ''}`} aria-label={cribOpen ? tr('The crib') : tr('Cards played')}>
          {cribOpen && (
            <>
              <p className="crib-note">
                {trx('{whose}: {score} with {starters}', { whose: cribIsMine ? tr('Your crib') : tr("Opponent's crib"), score: <b>{cribScore}</b>, starters: startersText })}
              </p>
              <div className="crib-up">
                {cribUp.map((card) => <CardView key={card.id} card={card} />)}
              </div>
            </>
          )}
          {showPile && game.peg.played.map((p, i) => (
            <CardView key={p.card.id} card={p.card}
              wiggle={shaking.has(p.card.id)}
              className={[
                p.player === me ? 'mine' : 'theirs',
                p.seq !== game.peg.seq ? 'old' : '',
                i > 0 && game.peg.played[i - 1].seq !== p.seq ? 'gap' : '',
              ].join(' ')} />
          ))}
          {showPile && game.peg.played.length === 0 && <span className="pile-empty">{tr('Played cards go here')}</span>}
        </div>
      </section>

      <section className="seat seat-you" aria-label={tr('You')}>
        <div className="you-top">
          {banner(me)}
          {seat(me)}
          {augmentsOn && (held.length > 0 || myEffects) && (
            <div className="aug-tray" aria-label={tr('Your augments')} onWheel={wheelSideways}>
              {myEffects && <span className="aug-effects">{effects(me)}</span>}
              {trayOrder.map(({ held: h, copies }) => {
                const now = !counting && playable.has(h.uid);
                return (
                  <button key={h.uid} type="button" className={`aug-chip ${now ? 'playable' : ''}`}
                    onClick={() => setOpenAugment(h.uid)}>
                    <AugmentArt id={h.id} />
                    <b>{trData(augmentDef(h.id).name)}{copies > 1 ? ` ×${copies}` : ''}</b>
                    <small>{now ? tr('play now') : windowsShort(augmentDef(h.id))}</small>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className={`hand your-hand ${myTurn ? 'my-turn' : ''}`}>
          {myHand.map((card) => {
            const playable = myTurn && !coach?.hold && legal.has(card.id);
            return (
              <CardView key={card.id} card={card}
                selected={selected.includes(card.id) || ace === card.id}
                highlight={giving && card.id === owed!.taken.id}
                dimmed={!giving && phase === 'pegging' && myTurn && !coach?.hold && !playable}
                onClick={() => tapCard(card.id)}
                disabled={!(finding > 0 || (discarding && !coach?.hold) || giving || playable)} />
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
            {myTurn && ace && [false, true].map((high) => (
              <button key={String(high)} type="button" className="btn primary ace-btn" onClick={() => playAce(high)}> {tr('Play as {n}', { n: high ? game.rules.aceHigh! : 1 })} </button>
            ))}
            {swapping !== null && <button type="button" className="btn" onClick={() => setSwapping(null)}>{tr('Cancel')}</button>}
            {(myTurn || discarding) && !giving && !ace && swapping === null && distinctAugments(canPlay).map(({ held: h, copies }) => (
              <button key={h.uid} type="button" className="btn aug-btn" onClick={() => playAugment(h)}>
                ✦ {trData(augmentDef(h.id).name)}{copies > 1 ? ` ×${copies}` : ''}
              </button>
            ))}
          </div>
        </footer>
      )}

      {overlayOpen && (
        <CutPanel me={me} cuts={game.cutCards} tied={phase === 'cutForDeal' && game.cutCards !== null} dealer={game.dealer}
          pack={cutForDealPack(game).length}
          onPick={(index) => (net ? net.send(cutForDealAction(session, index)[0]) : dispatch({ type: 'cutForDeal', index }))}
          onDeal={() => engine({ type: 'deal' })} />
      )}
      {cutting && !cutShort && !showMenu && !showFeedback && !showLog && (
        <StarterCut key={game.round} count={game.deck.length} onPick={(index) => engine({ type: 'cut', index })} />
      )}
      {counting && !cutShort && (
        <CountPanel me={me} key={`${game.round}-${game.countIndex}`} event={counting.event} stepMs={750 * speed}
          recut={counting.event.what === 'crib' && game.cribStarter !== null}
          onRevealed={onRevealed} onContinue={() => dispatch({ type: 'ackCount' })} />
      )}
      {game.hiddenCrib && phase === 'count' && !counting && !cutShort && !showMenu && !showFeedback && !showLog && (
        <TurnPanel me={me} owner={cribOwnerOf(game)} crib={game.hiddenCrib} thrown={game.thrown[me]}
          starters={startersFor(game, cribOwnerOf(game), true)}
          result={game.hiddenCrib.done ? session.lastEvents.find((e) => e.type === 'hiddenCard') ?? { swap: false } : null}
          onChoose={(swap) => engine({ type: 'hiddenCard', player: me, swap })} />
      )}
      {phase === 'roundEnd' && !counting && !cutShort && !coach?.hold && (
        <RoundSummary me={me} game={game} round={session.roundStats}
          onNext={() => (waiting?.action?.type === 'nextRound' ? advance?.() : engine({ type: 'nextRound' }))} />
      )}
      {phase === 'gameOver' && !counting && !showFeedback && !coach && (
        <GameOver me={me} earned={earned} game={game} stats={session.stats} augments={augmentsOn} onHome={onHome}
          left={!stopped ? undefined : net?.closed ? tr('This table has closed.') : net?.ended === me ? tr('You left the table.') : tr('{name} left the table.', { name: otherName })}
          again={!net ? tr('Play again') : waiting?.action?.type === 'newGame' ? tr('Join the rematch') : net.busy ? tr('Asking…') : tr('Rematch')}
          onAgain={() => (waiting?.action?.type === 'newGame' ? advance?.() : onNewGame())}
          onFeedback={() => setShowFeedback(true)} />
      )}
      {offer.length > 0 && !coach?.hold && !cutShort && !showMenu && !showFeedback && !showLog && !opened && (
        <AugmentPick key={offer[0].uid} title={tr('Keep one')} hint={tr('The others go to your discards.')}
          held={offer} pick={1} fresh={NONE} label={tr('Keep it')}
          note={held.length > 0 ? tr('You hold {list}.', { list: held.map((h) => trData(augmentDef(h.id).name)).join(', ') }) : undefined}
          onPick={([uid]) => engine({ type: 'choose', player: me, uid })}>
          {canPlay.slice(0, 1).map((h) => (
            <button key={h.uid} type="button" className="btn aug-btn" onClick={() => playAugment(h)}>✦ {trData(augmentDef(h.id).name)}</button>
          ))}
        </AugmentPick>
      )}
      {over > 0 && !cutShort && !showMenu && !showFeedback && !showLog && !opened && (
        <AugmentPick key={game.round} title={tr('You can hold {n}', { n: session.aug.config.handLimit ?? 0 })}
          hint={over === 1 ? tr('Tap the one to drop.') : tr('Tap {n} to drop.', { n: over })}
          held={held} pick={over} fresh={fresh} label={over === 1 ? tr('Drop it') : tr('Drop {n}', { n: over })}
          onPick={(uids) => engine({ type: 'drop', player: me, uids })} />
      )}
      {incoming !== null && !counting && (
        <AugmentPick title={tr('{n} House Rules at once', { n: session.aug.rules.length })} hint={tr('Tap the one that makes way.')}
          held={session.aug.rules} pick={1} fresh={NONE} label={tr('Replace it')} onCancel={() => setIncoming(null)}
          onPick={([replace]) => engine({ type: 'augment', player: me, uid: incoming, replace })} />
      )}
      {showRules && (
        <RuleSheet me={me} rules={session.aug.rules} limit={session.aug.config.ruleLimit} onClose={() => setShowRules(false)} />
      )}
      {opened && (
        <AugmentSheet held={opened} playable={playable.has(opened.uid)}
          onPlay={() => playAugment(opened)} onClose={() => setOpenAugment(null)} />
      )}
      {showLog && <LogDrawer log={session.log} onClose={() => setShowLog(false)} />}
      {showMenu && (
        <Menu settings={settings} onChange={onSettings} onClose={() => setShowMenu(false)} table={net?.code}
          onEnd={net && !stopped ? () => { setShowMenu(false); net.end(); } : undefined}
          onNew={() => { setShowMenu(false); onNewGame(); }} onHome={onHome}
          onFeedback={() => { setShowMenu(false); setShowFeedback(true); }} />
      )}
      {cutShort && net && !showMenu && !showFeedback && !showLog && (
        <TableOver code={net.code} scores={[game.scores[me], game.scores[them]]} round={game.round} onHome={onHome}
          why={net.closed && net.ended === null ? tr('Tables close a day after they are opened.')
            : net.ended === me ? tr('You ended the game.') : tr('{name} ended the game.', { name: otherName })} />
      )}
      {showFeedback && (
        <FeedbackSheet where="game" session={session} settings={settings} onClose={() => setShowFeedback(false)} />
      )}
    </div>
  );
}
