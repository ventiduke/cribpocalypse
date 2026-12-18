import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { Rooms, reportGame, rooms } from '../../cloud';
import { TableAction, allowedFrom, encodeAction, tableClosed } from '../../online';
import { gameReport } from '../report';
import { SessionAction, matchOf } from '../session';
import { Settings, loadTables, markReported, randomSeed, saveTables, wasReported, withEnded } from '../storage';
import { Table, nextMove, openTable, reduceTable } from '../table';
import { GameScreen, TableLink } from './GameScreen';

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

  // Write the waiting move as the next in the table's list. If the table has
  // moved on since the player chose it, check that it still makes sense first.
  useEffect(() => {
    if (!service || !outgoing || writing || finished || !upToDate || written >= shown || refused === shown) return;
    if (!allowedFrom(matchOf(session), table.me, outgoing)) {
      setOutgoing(null);
      return;
    }
    const n = shown;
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
  }, [service, outgoing, writing, finished, upToDate, written, refused, shown, session, table]);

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
  const net = useMemo((): TableLink => ({
    code: table.code, opponent: table.opponent, next: waiting, advance, send, busy, slow: slow && !finished,
    asked: outgoing?.type ?? null, end, ending, ended, closed,
  }), [table, waiting, advance, send, busy, slow, finished, outgoing, end, ending, ended, closed]);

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

  if (failed || !state.live) {
    return (
      <main className="home lobby">
        <div className="home-card">
          <h1>Table {table.code}</h1>
          <p className="tagline" role="status">
            {failed ? 'The table could not be reached. Check your connection and try again.' : 'Finding your seat…'}
          </p>
          <div className="home-actions">
            <button type="button" className="btn" onClick={onHome}>Title screen</button>
          </div>
        </div>
      </main>
    );
  }
  return (
    <GameScreen net={net} session={session} settings={settings} dispatch={local}
      onSettings={onSettings} onNewGame={rematch} onHome={leave} />
  );
}
