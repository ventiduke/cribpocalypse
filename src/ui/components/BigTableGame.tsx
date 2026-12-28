// A big table shared by several phones: the wait for people to sit down, then
// the game. Reads the table's moves, shows them, and writes this player's.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { RoomMove, TableInfo, Tables, tables } from '../../cloud';
import { ABSENT_MS, BigMove, encodeBig, tableClosed } from '../../online';
import { Earned } from '../../progress';
import { keeping, newBigTable, reduceBigTable, tableNames } from '../bigTable';
import { payBig } from '../progress';
import { Settings, loadTables, randomSeed, saveTables, withEnded } from '../storage';
import { BigGame, BigNet } from './BigGame';
import { FullscreenButton } from './Fullscreen';
import { tableLink } from './Lobby';
import { msg, tr, trData } from '../../text';

const KINDS: Record<string, string> = {
  decks: msg('Everyone plays their own deck'), open: msg('Everyone plays their own deck and all augments are unlocked'), quick: msg('Everyone gets a random deck'), off: msg('No augments'),
};

export function BigTableGame({ code, settings, onSettings, onHome }: {
  code: string; settings: Settings; onSettings: (patch: Partial<Settings>) => void; onHome: () => void;
}) {
  const [service, setService] = useState<Tables | null>(null);
  const [info, setInfo] = useState<TableInfo | null>(null);
  const [moves, setMoves] = useState<RoomMove[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [state, dispatch] = useReducer(reduceBigTable, undefined, newBigTable);

  useEffect(() => {
    let stops: (() => void)[] = [];
    let gone = false;
    tables().then((found) => {
      if (gone) return;
      setService(found);
      stops = [
        found.watch(code, (table) => (table ? setInfo(table) : setFailed(true)), () => setFailed(true)),
        found.watchMoves(code, setMoves, () => setFailed(true)),
      ];
    }, () => setFailed(true));
    return () => {
      gone = true;
      stops.forEach((stop) => stop());
    };
  }, [code]);
  useEffect(() => { if (info && moves) dispatch({ type: 'read', info, moves }); }, [info, moves]);

  const me = info && service ? info.uids.indexOf(service.uid) : -1;
  const { line, known } = state;
  const newest = line.length > 0 ? line[line.length - 1].state : null;

  // ---- Writing. One move at a time, as the next in the list; if someone else got there first, again when theirs is read.
  const [outgoing, setOutgoing] = useState<BigMove | null>(null);
  const [writing, setWriting] = useState(false);
  const [written, setWritten] = useState(-1);
  const [again, setAgain] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!service || !outgoing || writing || !state.live || me < 0 || written >= known) return undefined;
    // The table may have moved on so far that this makes no sense any more.
    if ((outgoing.type === 'move' || outgoing.type === 'crib' || outgoing.type === 'ready') && newest && !keeping(newest).includes(me)) {
      setOutgoing(null);
      return undefined;
    }
    let retry: ReturnType<typeof setTimeout> | undefined;
    const n = known;
    setWriting(true);
    const dragging = setTimeout(() => setSlow(true), 4000);
    const later = (ms: number) => { retry = setTimeout(() => setAgain((a) => a + 1), ms); };
    service.move(code, { n, seat: me, action: encodeBig(outgoing) }).then((result) => {
      if (result === 'ok') {
        setWritten(n);
        setOutgoing(null);
        setSlow(false);
      } else later(1500);
    }, () => {
      setSlow(true);
      later(3000);
    }).finally(() => {
      clearTimeout(dragging);
      setWriting(false);
    });
    // `retry` is left to run: leaving the page is the only thing that should stop it, and then it does nothing.
    return () => { void retry; };
  }, [service, outgoing, state.live, me, known, written, again]);
  const send = useCallback((move: BigMove) => setOutgoing((waiting) => waiting ?? move), []);
  const advance = useCallback(() => dispatch({ type: 'advance' }), []);

  // ---- Someone who keeps the table waiting. Timed on this device; the table judges by the server's clock.
  const owing = newest ? keeping(newest).filter((seat) => seat !== me) : [];
  const waited = useRef(new Map<number, { since: number; from: number }>());
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((t) => t + 1), 5000);
    return () => clearInterval(timer);
  }, []);
  for (const seat of [...waited.current.keys()]) if (!owing.includes(seat)) waited.current.delete(seat);
  for (const seat of owing) {
    // The same seat owing something new starts again.
    if (waited.current.get(seat)?.from !== state.since[seat]) waited.current.set(seat, { from: state.since[seat], since: Date.now() });
  }
  const late = owing.find((seat) => Date.now() - waited.current.get(seat)!.since > ABSENT_MS + 3000);

  // ---- The end of a game.
  const over = newest?.phase === 'over';
  const [earned, setEarned] = useState<{ game: number; what: Earned } | null>(null);
  useEffect(() => {
    if (!over || !newest || me < 0) return;
    const what = payBig(`big-${code}-${state.game}`, newest, me, 'online', settings.openAll);
    if (what) setEarned({ game: state.game, what });
    // Runs only when a game ends.
  }, [over, state.game, me]);

  // Getting up for good: the computer plays on. Closing the page, or the title screen, keeps the seat.
  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    saveTables(withEnded(loadTables(), code));
    setLeaving(true);
    send({ type: 'leave', seat: me });
  };
  useEffect(() => { if (leaving && !outgoing && !writing) onHome(); }, [leaving, outgoing, writing, onHome]);

  const names = useMemo(() => (state.info ? tableNames(state.info, state.people) : []), [state.info, state.people]);
  const net = useMemo((): BigNet => ({
    code, busy: outgoing !== null || writing || written >= known, slow,
    away: newest !== null && me >= 0 && newest.config.seats[me] === 'person' && newest.seats[me] !== 'person',
    late: late ?? null, playOn: (who) => send({ type: 'absent', seat: me, who }), back: () => send({ type: 'return', seat: me }), leave,
  }), [code, outgoing, writing, written, known, slow, newest, me, late, send]);

  const closed = info !== null && tableClosed(info.createdAt, Date.now());
  if (newest && me >= 0 && me < state.people) {
    return (
      <BigGame me={me} names={names} line={line} advance={advance} act={send} net={net} settings={settings} onSettings={onSettings}
        earned={earned?.game === state.game ? earned.what : undefined} onNewGame={() => send({ type: 'again', seat: me, seed: randomSeed() })} onHome={onHome} />
    );
  }
  const started = newest !== null;
  const people = info?.names ?? [];
  return (
    <main className="home lobby">
      <FullscreenButton className="home-fullscreen" />
      <div className="home-card">
        <div className="lobby-lead">
          <h1>{tr('Table of {n}', { n: info?.size ?? '…' })}</h1>
          {failed || closed || started ? (
            <p className="tagline" role="status">
              {failed ? tr('The table could not be reached. Check your connection and try again.') : closed ? tr('This table has closed.') : tr('The game began without you.')}
            </p>
          ) : (
            <>
              <p className="table-code" aria-label={tr('Table code {code}', { code: code.split('').join(' ') })}>{code}</p>
              <p className="tagline">{tr('Friends can join with this code or the link.')}</p>
            </>
          )}
        </div>
        <div className="lobby-main">
          {info && !started && !failed && (
            <ol className="seat-list">
              {Array.from({ length: info.size }, (_, seat) => (
                <li key={seat} className={seat < people.length ? 'taken' : ''}>
                  {seat < people.length ? seat === me ? tr('{name} (you)', { name: people[seat] || tr('Player {n}', { n: seat + 1 }) }) : people[seat] || tr('Player {n}', { n: seat + 1 }) : tr('Computer')}
                </li>
              ))}
            </ol>
          )}
          <div className="home-actions">
            {me === 0 && !started && !closed && (
              <button type="button" className="btn primary" disabled={outgoing !== null || people.length < 2} onClick={() => send({ type: 'start', people: people.length })}>
                {people.length < 2 ? tr('Waiting for a friend…') : outgoing ? tr('Starting…') : people.length === info!.size ? tr('Start') : tr('Start with {n} people', { n: people.length })}
              </button>
            )}
            {info && !started && <CopyLink code={code} />}
          </div>
        </div>
        <div className="lobby-foot">
          {info && !started && (
            <p className="muted small">
              {trData(KINDS[info.kind])} · {me === 0 ? tr('Empty seats are played by the computer.') : tr('Waiting for {name} to start.', { name: people[0] || tr('Player {n}', { n: 1 }) })}
            </p>
          )}
          {slow && <p className="lobby-error" role="status">{tr('Trouble reaching the table. Still trying…')}</p>}
          <p className="home-links"><button type="button" data-back="" className="link" onClick={onHome}>{tr('‹ Title screen')}</button></p>
        </div>
      </div>
    </main>
  );
}

function CopyLink({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => { navigator.clipboard.writeText(tableLink(code)).then(() => setCopied(true), () => setCopied(false)); };
  return <button type="button" className="btn" onClick={copy}>{copied ? tr('Link copied') : tr('Copy the link')}</button>;
}
