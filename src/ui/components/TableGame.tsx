import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Rooms, reportGame, rooms } from '../../cloud';
import {
  PRESENCE_BEAT_MS, TIMEOUT_GRACE_MS, TableAction, allowedFrom, encodeAction, stillThere, tableClosed,
} from '../../online';
import { encodeDeck } from '../../augments';
import { Earned } from '../../progress';
import { cardsOwned, payGame } from '../progress';
import { gameReport } from '../report';
import { SessionAction, matchOf } from '../session';
import { Settings, loadTables, markReported, openDeck, playDeck, randomSeed, saveTables, wasReported, withEnded } from '../storage';
import { Table, defaultMove, nextMove, openTable, owing, reduceTable, setupOwed, tableReady } from '../table';
import { GameScreen, TableLink } from './GameScreen';
import { tr } from '../../text';

interface Props {
  table: Table;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  onHome: () => void;
}

/** A game at a table shared with another phone: reads the table's moves, shows them, and writes this player's. */
export function TableGame({ table, settings, onSettings, onHome }: Props) {
  const [state, dispatch] = useReducer(reduceTable, table, openTable);
  const [service, setService] = useState<Rooms | null>(null);
  const [failed, setFailed] = useState(false);
  /** The move this player has made that is not yet stored. One at a time. */
  const [outgoing, setOutgoing] = useState<TableAction | null>(null);
  const [writing, setWriting] = useState(false);
  /** The number of the last move this device stored. */
  const [written, setWritten] = useState(-1);
  /** A move number the table refused: someone else got there first, and their move is on its way. */
  const [refused, setRefused] = useState(-1);
  const [slow, setSlow] = useState(false);
  /** This player has asked to end play at the table. */
  const [ending, setEnding] = useState(false);
  /** A table runs out of time a day after it is opened. */
  const [closed, setClosed] = useState(() => tableClosed(table.openedAt, Date.now()));
  /**
   * How far this device's clock is ahead of the server's, as near as it can
   * tell: learnt each time something it wrote comes back with the server's time.
   */
  const ahead = useRef(0);
  /** The latest thing this device wrote whose server time it is waiting to learn. */
  const sent = useRef<{ n: number; at: number } | null>(null);
  /** When each player's phone last said it was here, by the server's clock. Null until the table has been read. */
  const [seen, setSeen] = useState<{ mine: number; theirs: number } | null>(null);
  /** Ticks, so that "still here" and the clocks are worked out afresh. */
  const [tick, setTick] = useState(0);
  /** A line about a move the game made for someone who ran out of time. */
  const [note, setNote] = useState('');
  const them = 1 - table.me;

  useEffect(() => {
    let stop = () => {};
    let gone = false;
    rooms().then((found) => {
      if (gone) return;
      setService(found);
      stop = found.watchMoves(
        table.code,
        (moves) => dispatch({ type: 'moves', moves, now: Date.now() }),
        () => setFailed(true),
      );
    }, () => setFailed(true));
    return () => {
      gone = true;
      stop();
    };
  }, [table.code]);

  // Lets automated browser tests read the game state.
  useEffect(() => {
    (window as unknown as { __crib?: unknown }).__crib = state.session;
  }, [state.session]);

  const { session, shown, ended } = state;
  const upToDate = state.live && shown === state.moves.length;
  const finished = ended !== null || closed;

  // Ending is written straight after the last move known, whatever this screen has got to.
  const known = state.moves.length;
  useEffect(() => {
    if (!service || !ending || finished || !state.live) return;
    let again: ReturnType<typeof setTimeout> | undefined;
    const write = () => {
      service.move(table.code, { n: known, seat: table.me, action: encodeAction({ type: 'end' }) })
        // If it did not take, another move got in first: this runs again when that move is read.
        .catch(() => { again = setTimeout(write, 3000); });
    };
    write();
    return () => clearTimeout(again);
  }, [service, ending, finished, known, state.live, table]);

  // An ended table is not offered again in the lobby.
  useEffect(() => {
    if (finished) saveTables(withEnded(loadTables(), table.code));
  }, [finished, table.code]);
  useEffect(() => {
    if (slow && tableClosed(table.openedAt, Date.now())) setClosed(true);
  }, [slow, table.openedAt]);

  // Saying "I am here": this phone marks the table every so often while it is on
  // screen, and watches for the other phone's mark.
  useEffect(() => {
    if (!service || finished) return;
    let beatAt = 0;
    let lastMine = 0;
    const beat = () => {
      if (document.hidden) return;
      const at = Date.now();
      // A table whose rules are older than this refuses: then nothing is shown about who is here.
      void service.beat(table.code, table.me).then((result) => { if (result === 'ok') beatAt = at; }, () => undefined);
    };
    const stop = service.watchRoom(table.code, (room) => {
      if (!room) return;
      const mine = table.me === 0 ? room.hostSeen : room.guestSeen;
      if (mine > 0 && mine !== lastMine && beatAt > 0) ahead.current = beatAt - mine;
      lastMine = mine;
      setSeen({ mine, theirs: table.me === 0 ? room.guestSeen : room.hostSeen });
    }, () => undefined);
    beat();
    const timer = setInterval(beat, PRESENCE_BEAT_MS);
    const ticker = setInterval(() => setTick((t) => t + 1), 5000);
    document.addEventListener('visibilitychange', beat);
    return () => {
      stop();
      clearInterval(timer);
      clearInterval(ticker);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [service, finished, table.code, table.me]);

  // A move of this device's that has come back tells it the server's time.
  const moves = state.moves;
  useEffect(() => {
    const mine = sent.current;
    if (!mine || mine.n >= moves.length) return;
    if (moves[mine.n].seat === table.me && moves[mine.n].at > 0) ahead.current = mine.at - moves[mine.n].at;
    sent.current = null;
  }, [moves, table.me]);

  // The other player is here if their phone has marked the table lately, or they have just moved.
  const present = useMemo(() => {
    if (!seen || (seen.mine === 0 && seen.theirs === 0)) return null;
    const lastMove = [...moves].reverse().find((move) => move.seat === them)?.at ?? 0;
    return stillThere(Math.max(seen.theirs, lastMove), Date.now() - ahead.current);
    // `tick` is here so that this is looked at again as time passes.
  }, [seen, moves, them, tick]);

  // ---- The turn timer. Each decision has `table.timer` seconds from when it began to wait,
  // counted on the server's clock so both phones agree.
  const limit = table.timer * 1000;
  const timing = limit > 0 && upToDate && !finished && session.game.phase !== 'gameOver';
  const mineSince = timing ? state.owedSince[table.me] : 0;
  const theirsSince = timing ? state.owedSince[them] : 0;
  const busyNow = outgoing !== null || writing || written >= shown;

  // Out of time on this side: the game plays for this player, from their own phone.
  useEffect(() => {
    if (!mineSince || busyNow) return;
    const timer = setTimeout(() => {
      const move = defaultMove(session, table.me);
      if (!move) return;
      setOutgoing((waiting) => waiting ?? move);
      setNote(tr('You ran out of time, so the game played for you.'));
    }, Math.max(0, mineSince + limit + ahead.current - Date.now()));
    return () => clearTimeout(timer);
  }, [mineSince, limit, busyNow, session, table.me]);

  // Out of time on the other side, and their phone has not moved: ask the table to play for them.
  const lastTimeout = useRef(0);
  useEffect(() => {
    if (!theirsSince || busyNow) return;
    const due = Math.max(theirsSince + limit + TIMEOUT_GRACE_MS + ahead.current, lastTimeout.current + 5000);
    const timer = setTimeout(() => {
      lastTimeout.current = Date.now();
      setOutgoing((waiting) => waiting ?? { type: 'timeout' });
    }, Math.max(0, due - Date.now()));
    return () => clearTimeout(timer);
  }, [theirsSince, limit, busyNow]);

  // Say so when the table has played for the other player.
  const timedOut = state.timedOut;
  useEffect(() => {
    if (timedOut && timedOut.seat === them && timedOut.move === shown - 1) {
      setNote(tr('{name} ran out of time, so the game played for them.', { name: table.opponent || tr('Your opponent') }));
    }
  }, [timedOut, shown, them, table.opponent]);
  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(() => setNote(''), 6000);
    return () => clearTimeout(timer);
  }, [note]);

  // Write the waiting move as the next in the table's list. If the table has
  // moved on since the player chose it, check that it still makes sense first.
  useEffect(() => {
    if (!service || !outgoing || writing || finished || !upToDate || written >= shown || refused === shown) return;
    const stillGood = outgoing.type === 'setup' ? setupOwed(state) === table.me : outgoing.type === 'timeout'
      ? owing(session).includes(them) : allowedFrom(matchOf(session), table.me, outgoing);
    if (!stillGood) {
      setOutgoing(null);
      return;
    }
    const n = shown;
    sent.current = { n, at: Date.now() };
    setWriting(true);
    const dragging = setTimeout(() => setSlow(true), 4000);
    service.move(table.code, { n, seat: table.me, action: encodeAction(outgoing) }).then((result) => {
      if (result === 'ok') {
        setWritten(n);
        setOutgoing(null);
        setSlow(false);
      } else {
        // The other phone wrote move n first. It will arrive; if it does not, try again.
        setRefused(n);
        setTimeout(() => setRefused((at) => (at === n ? -1 : at)), 2500);
      }
    }, () => {
      setSlow(true);
      setRefused(n);
      setTimeout(() => setRefused((at) => (at === n ? -1 : at)), 3000);
    }).finally(() => {
      clearTimeout(dragging);
      setWriting(false);
    });
  }, [service, outgoing, writing, finished, upToDate, written, refused, shown, session, table, them]);

  // Before the first deal each phone says what its player brings: whoever opened the table chooses the kind of game.
  const mustSetUp = upToDate && !finished && setupOwed(state) === table.me;
  const brings = table.me === 0 && !settings.decks ? null : 'deck';
  /** All cards may be used here, unlocked or not. Whoever opened the table says so with their deck. */
  const open = table.me === 0 ? settings.allCards : state.open;
  useEffect(() => {
    if (!mustSetUp) return;
    // Someone with every card unlocked has no need of a deck kept for such tables.
    const deck = open && !settings.openAll ? openDeck() : playDeck(cardsOwned(settings.openAll));
    setOutgoing((waiting) => waiting ?? { type: 'setup', player: table.me, deck: brings && encodeDeck(deck), ...(open && brings ? { open: true as const } : {}) });
  }, [mustSetUp, brings, table.me, open, settings.openAll]);

  const send = useCallback((action: TableAction) => setOutgoing((waiting) => waiting ?? action), []);
  const advance = useCallback(() => dispatch({ type: 'advance', now: Date.now() }), []);
  const local = useCallback((action: SessionAction) => dispatch({ type: 'local', action }), []);
  const rematch = useCallback(() => send({ type: 'newGame', seed: randomSeed() }), [send]);
  const end = useCallback(() => setEnding(true), []);
  // Walking away from a finished game closes the table, so the other player is not left waiting for a rematch.
  const leave = () => {
    if (session.game.phase === 'gameOver' && !finished && service && upToDate) {
      void service.move(table.code, { n: known, seat: table.me, action: encodeAction({ type: 'end' }) }).catch(() => undefined);
      saveTables(withEnded(loadTables(), table.code));
    }
    onHome();
  };

  const waiting = nextMove(state);
  const busy = outgoing !== null || writing || written >= shown;
  // The clock on screen: this player's while they owe a decision, otherwise the other's.
  const clockSeat = mineSince ? table.me : theirsSince ? them : -1;
  const clockEnds = clockSeat < 0 ? 0 : (clockSeat === table.me ? mineSince : theirsSince) + limit + ahead.current;
  const net = useMemo((): TableLink => ({
    code: table.code, opponent: table.opponent, next: waiting, advance, send, busy, slow: slow && !finished,
    asked: outgoing?.type ?? null, end, ending, ended, closed,
    present: finished ? null : present, timer: table.timer,
    clock: clockSeat < 0 ? null : { seat: clockSeat, endsAt: clockEnds }, note,
  }), [table, waiting, advance, send, busy, slow, finished, outgoing, end, ending, ended, closed, present, clockSeat, clockEnds, note]);

  // The player who opened the table reports each finished game, once.
  const over = session.game.phase === 'gameOver';
  const share = settings.shareStats;
  useEffect(() => {
    if (!over || !share || table.me !== 0 || !upToDate || wasReported(session.gameId)) return;
    const report = gameReport(session, settings, Date.now(), 'online', table.opponentId);
    if (!report) return;
    markReported(session.gameId);
    void reportGame(session.gameId, report).catch(() => undefined);
    // Runs only when a game ends, or the player changes their mind about sharing.
  }, [over, share, upToDate, session.gameId]);

  const [earned, setEarned] = useState<{ game: string; what: Earned } | null>(null);
  useEffect(() => {
    if (!over || !upToDate) return;
    const what = payGame(session, 'online', settings.openAll);
    if (what) setEarned({ game: session.gameId, what });
    // Runs only when a game ends.
  }, [over, upToDate, session.gameId]);

  if (failed || !state.live || (!tableReady(state) && !finished)) {
    return (
      <main className="home lobby">
        <div className="home-card">
          <h1>{tr('Table {code}', { code: table.code })}</h1>
          <p className="tagline" role="status">
            {failed ? tr('The table could not be reached. Check your connection and try again.')
              : !state.live ? tr('Finding your seat…') : tr('Waiting for the decks…')}
          </p>
          <div className="home-actions">
            <button type="button" data-back="" className="btn" onClick={onHome}>{tr('Title screen')}</button>
          </div>
        </div>
      </main>
    );
  }
  return (
    <GameScreen net={net} earned={earned?.game === session.gameId ? earned.what : undefined} session={session} settings={settings} dispatch={local}
      onSettings={onSettings} onNewGame={rematch} onHome={leave} />
  );
}
