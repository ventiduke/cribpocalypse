import { useCallback, useEffect, useRef, useState } from 'react';
import { CloudError, RoomInfo, Rooms, classify, rooms, tables } from '../../cloud';
import { encodeDeck } from '../../augments';
import { cardsOwned } from '../progress';
import {
  CODE_LENGTH, NAME_LIMIT, TABLE_LIFE_MS, TURN_TIMERS, cleanCode, cleanName, cleanTimer, isCode, tableClosed, tableCode,
} from '../../online';
import { RULES } from '../build';
import {
  Settings, closedTables, loadName, loadTables, openDeck, openTableOf, playDeck, randomSeed, saveName, saveTables, withEnded, withTable,
} from '../storage';
import { Table } from '../table';
import { FullscreenButton } from './Fullscreen';
import { webAddress } from '../native';
import { Segmented } from './panels';
import { tr, trn } from '../../text';

/** The link that brings someone straight to joining this table. */
export function tableLink(code: string): string {
  return `${webAddress()}?join=${code}`;
}

/** A turn timer in words: "30 seconds", "2 minutes". */
export function timerText(seconds: number): string {
  return seconds < 60 ? trn(seconds, '{n} second', '{n} seconds') : trn(seconds / 60, '{n} minute', '{n} minutes');
}
const TIMER_LABEL = (seconds: number) => (seconds === 0 ? tr('Off') : seconds < 60 ? tr('{n} s', { n: seconds }) : tr('{n} min', { n: seconds / 60 }));

/** The database turned a table down because of its timer: its rules are older than the game. */
class TimerRefused extends Error {}
/** Or does not know big tables at all. */
class BigRefused extends Error {}

function explain(error: unknown): string {
  if (error instanceof TimerRefused) {
    return tr('The table service would not take a turn timer: its rules need updating. Set the timer to Off, or publish the latest rules.');
  }
  if (error instanceof BigRefused) return tr('The table service does not know big tables yet: its rules need updating. Tables for two work as before.');
  return error instanceof CloudError && error.failure === 'offline'
    ? tr('Could not reach the table service. Check your connection and try again.')
    : tr('The table service said no. Try again in a moment.');
}

interface Props {
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  /** A code from a shared link, to fill in. */
  code: string;
  onSeated: (table: Table) => void;
  /** Sits down at a big table, to wait for the others. */
  onBig: (code: string) => void;
  onExit: () => void;
}

/** Where two players find each other: one opens a table and shares its code, the other types it in. */
export function Lobby({ settings, onSettings, code: given, onSeated, onBig, onExit }: Props) {
  const [name, setName] = useState(loadName);
  const [code, setCode] = useState(() => cleanCode(given));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  /** The table this device opened and is waiting at. */
  const [hosting, setHosting] = useState<RoomInfo | null>(null);
  const [copied, setCopied] = useState(false);
  /** The turn timer for a table this device opens, in seconds. */
  const [timer, setTimer] = useState(0);
  const last = openTableOf(loadTables(), Date.now());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // Tables this device sat at that have since closed are cleared out of the database, quietly.
  useEffect(() => {
    const old = closedTables(loadTables(), Date.now());
    if (old.length === 0) return;
    void (async () => {
      try {
        const service = await rooms();
        for (const code of old) {
          const result = await service.remove(code) === 'gone' && await (await tables()).remove(code) === 'gone' ? 'gone' : 'kept';
          // One the database will not let go is tried again next time, for a few days, then forgotten.
          const stale = loadTables().some((t) => t.code === code && tableClosed(t.at, Date.now() - 3 * TABLE_LIFE_MS));
          if (result === 'gone' || stale) saveTables(loadTables().filter((t) => t.code !== code));
        }
      } catch {
        // Tidying up can wait for the next visit.
      }
    })();
  }, []);

  const run = useCallback(async (label: string, work: (service: Rooms) => Promise<void>) => {
    setError('');
    setBusy(label);
    try {
      await work(await rooms());
    } catch (e) {
      if (alive.current) setError(explain(e));
    } finally {
      if (alive.current) setBusy('');
    }
  }, []);

  const big = settings.players > 2;
  /** The deck this player brings, for a table of this kind. */
  const deckFor = (kind: string) => (kind === 'decks' ? encodeDeck(playDeck(cardsOwned(settings.openAll)))
    : kind === 'open' ? encodeDeck(settings.openAll ? playDeck(cardsOwned(true)) : openDeck()) : '');
  const openBig = () => run(tr('Opening a table…'), async () => {
    saveName(name);
    const service = await tables();
    const kind = !settings.augments ? 'off' : !settings.decks ? 'quick' : settings.allCards ? 'open' : 'decks';
    for (let attempt = 0; attempt < 6; attempt++) {
      const fresh = tableCode();
      try {
        if (await service.create(fresh, {
          name: cleanName(name), deck: deckFor(kind), size: settings.players, level: settings.level, kind, seed: randomSeed(), build: RULES,
        }) === 'taken') continue;
      } catch (e) {
        throw classify(e).failure === 'denied' ? new BigRefused() : e;
      }
      saveTables(withTable(loadTables(), fresh, Date.now()));
      if (alive.current) onBig(fresh);
      return;
    }
    throw new Error('no free code');
  });
  /** Sits down at a big table with this code. False if there is none. */
  const joinBig = async (wanted: string): Promise<boolean> => {
    const service = await tables();
    // Rules older than big tables refuse to look: then there are none.
    const table = await service.find(wanted).catch((e: unknown) => { if (classify(e).failure === 'denied') return null; throw e; });
    if (!table) return false;
    if (tableClosed(table.createdAt, Date.now())) setError(tr('Table {code} has closed. Open a new one.', { code: wanted }));
    else if (!table.uids.includes(service.uid) && table.build !== RULES) setError(tr('One of your phones has an older version of the game. Reload the website, or update the app, then open a new table.'));
    else if (!table.uids.includes(service.uid) && await service.join(wanted, cleanName(name), deckFor(table.kind)) === 'full') setError(tr('That table is full, or its game has begun.'));
    else {
      saveTables(withTable(loadTables(), wanted, table.createdAt || Date.now()));
      if (alive.current) onBig(wanted);
    }
    return true;
  };

  const open = () => run(tr('Opening a table…'), async (service) => {
    saveName(name);
    for (let attempt = 0; attempt < 6; attempt++) {
      const fresh = tableCode();
      const room = { hostName: cleanName(name), seed: randomSeed(), augments: settings.augments, build: RULES, timer };
      let result: 'ok' | 'taken';
      try {
        result = await service.create(fresh, room);
      } catch (e) {
        if (timer > 0 && classify(e).failure === 'denied') throw new TimerRefused();
        throw e;
      }
      if (result === 'ok') {
        if (alive.current) {
          setHosting({
            code: fresh, host: service.uid, guest: '', hostName: room.hostName, guestName: '', seed: room.seed,
            augments: room.augments, build: room.build, createdAt: Date.now(), timer, hostSeen: 0, guestSeen: 0,
          });
        }
        return;
      }
    }
    throw new Error('no free code');
  });

  const join = (wanted: string) => run(tr('Finding the table…'), async (service) => {
    saveName(name);
    const room = await service.find(wanted);
    if (!alive.current) return;
    if (!room) {
      if (!await joinBig(wanted)) setError(tr('No table has the code {code}.', { code: wanted }));
      return;
    }
    if (tableClosed(room.createdAt, Date.now())) {
      saveTables(withEnded(loadTables(), wanted));
      setError(tr('Table {code} has closed. Open a new one.', { code: wanted }));
      return;
    }
    const seat = (me: number, opponent: string, opponentId = me === 0 ? room.guest : room.host) => onSeated({
      code: wanted, me, seed: room.seed, augments: room.augments, opponent, opponentId, openedAt: room.createdAt,
      timer: cleanTimer(room.timer),
    });
    if (room.host === service.uid) {
      // This device opened it: back to the same seat.
      if (room.guest) seat(0, room.guestName);
      else setHosting(room);
      return;
    }
    if (room.guest !== service.uid) {
      if (!room.guest && room.build !== RULES) {
        if (alive.current) setError(tr('One of your phones has an older version of the game. Reload the website, or update the app, then open a new table.'));
        return;
      }
      if (room.guest || await service.join(wanted, cleanName(name)) === 'full') {
        if (alive.current) setError(tr('That table already has two players.'));
        return;
      }
    }
    if (alive.current) seat(1, room.hostName);
  });

  // While waiting at a table this device opened, watch for the other player sitting down.
  const waitingAt = hosting?.code;
  useEffect(() => {
    if (!waitingAt) return;
    let stop = () => {};
    let gone = false;
    rooms().then((service) => {
      if (gone) return;
      stop = service.watchRoom(
        waitingAt,
        (room) => {
          if (room?.guest) {
            onSeated({
              code: waitingAt, me: 0, seed: room.seed, augments: room.augments, opponent: room.guestName,
              opponentId: room.guest, openedAt: room.createdAt, timer: cleanTimer(room.timer),
            });
          }
        },
        (e) => setError(explain(e)),
      );
    }, (e) => setError(explain(e)));
    return () => {
      gone = true;
      stop();
    };
  }, [waitingAt, onSeated]);

  const copy = async () => {
    if (!hosting) return;
    try {
      await navigator.clipboard.writeText(tableLink(hosting.code));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  // Three groups, so a wide screen can set them side by side: what this is,
  // what to do, and the small print. On a tall screen they simply stack.
  return (
    <main className="home lobby">
      <FullscreenButton className="home-fullscreen" />
      <div className="home-card">
        <div className="lobby-lead">
          <h1>{big ? tr('Play with friends') : tr('Play a friend')}</h1>
          {hosting ? (
            <p className="tagline">{tr('Your table is open. Give your friend this code, or send them the link.')}</p>
          ) : (
            <>
              <p className="tagline">{big ? tr('A table of {players}. One of you opens it, the others join with its code. The computer takes any empty seats.', { players: settings.players }) : tr('Open up a new table and send the code to your friend. Or join your friend with their code.')}</p>
              <div className="home-fields">
                <label className="field-label" htmlFor="lobby-name">{tr('Your name (optional)')}</label>
                <input id="lobby-name" className="note-name" type="text" maxLength={NAME_LIMIT} value={name}
                  autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
                {settings.augments && settings.decks && (
                  <Segmented label={tr('Decks at a table you open')} value={settings.allCards ? 'all' : 'own'}
                    options={[['own', tr('Cards you have')], ['all', tr('All cards')]] as const} onChange={(v) => onSettings({ allCards: v === 'all' })} />
                )}
              </div>
            </>
          )}
        </div>
        <div className="lobby-main">
          {hosting ? (
            <>
              <p className="table-code" aria-label={tr('Table code {code}', { code: hosting.code.split('').join(' ') })}>{hosting.code}</p>
              <p className="muted" role="status">{tr('Waiting for them to join…')}</p>
              <div className="home-actions">
                <button type="button" className="btn primary" onClick={copy}>{copied ? tr('Link copied') : tr('Copy the link')}</button>
                <button type="button" className="btn" onClick={() => setHosting(null)}>{tr('Back')}</button>
              </div>
            </>
          ) : (
            <>
              {!big && <div className="home-fields">
                <span className="field-label" id="lobby-timer">{tr('Turn timer for a table you open')}</span>
                <div className="segmented" role="radiogroup" aria-labelledby="lobby-timer">
                  {TURN_TIMERS.map((seconds) => (
                    <button key={seconds} type="button" role="radio" aria-checked={seconds === timer}
                      className={seconds === timer ? 'on' : ''} onClick={() => setTimer(seconds)}>{TIMER_LABEL(seconds)}</button>
                  ))}
                </div>
                <span className="muted small">
                  {timer === 0 ? tr('Take as long as you like over each decision.')
                    : `${tr('Each decision has {time}.', { time: timerText(timer) })} ${tr('When time runs out, the game plays a sensible card for that player.')}`}
                </span>
              </div>}
              <div className="home-actions">
                <button type="button" className="btn primary" disabled={busy !== ''} onClick={big ? openBig : open}>{big ? tr('Open a table of {players}', { players: settings.players }) : tr('Open a table')}</button>
              </div>
              <form className="home-fields join" onSubmit={(e) => { e.preventDefault(); if (isCode(code)) join(code); }}>
                <label className="field-label" htmlFor="lobby-code">{tr('Join with a code')}</label>
                <div className="join-row">
                  <input id="lobby-code" className="note-name code-input" type="text" inputMode="text" autoCapitalize="characters"
                    autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={CODE_LENGTH + 2} value={code}
                    placeholder={'·'.repeat(CODE_LENGTH)} onChange={(e) => setCode(cleanCode(e.target.value))} />
                  <button type="submit" className="btn" disabled={busy !== '' || !isCode(code)}>{tr('Join')}</button>
                </div>
              </form>
              {isCode(last) && last !== code && (
                <button type="button" className="link" disabled={busy !== ''} onClick={() => join(last)}>
                  {tr('Back to table {code}', { code: last })}
                </button>
              )}
            </>
          )}
        </div>
        <div className="lobby-foot">
          {hosting ? (
            <p className="muted small">
              {!hosting.augments ? tr('This table plays without augments.')
                : settings.decks && settings.allCards ? tr('This table plays with augments, and all cards are unlocked.') : tr('This table plays with augments.')}
              {hosting.timer > 0 && ` ${tr('Each decision has {time}.', { time: timerText(hosting.timer) })}`} {tr('It stays open for a day.')}
            </p>
          ) : (
            <p className="muted small">
              {!settings.augments ? tr('A table you open plays without augments. Change that on the title screen.')
                : settings.decks ? tr('A table you open plays with your own decks. Change that on the title screen.')
                : tr('A table you open plays a quick game. Change that on the title screen.')}{' '}
              {tr('Online play is for friends: it is not proof against a player who goes looking at the cards.')}
            </p>
          )}
          <p className="lobby-state" role="status" aria-live="polite">
            {busy && <span className="muted">{busy}</span>}
            {!busy && error && <span className="lobby-error">{error}</span>}
          </p>
          <p className="home-links">
            <button type="button" data-back="" className="link" onClick={onExit}>{tr('‹ Title screen')}</button>
          </p>
        </div>
      </div>
    </main>
  );
}
