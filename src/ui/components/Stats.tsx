import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { AUGMENTS } from '../../augments';
import { PROFILE_LIMITS, StoredGame, StoredProfile, loadGames, loadPlayers } from '../../cloud';
import {
  BoardId, BoardRow, MIN_GAMES, MIN_PLAYS, PlayerTotals, Summary, augmentBoard, board, playerTotals, scoreBoard,
  summarize, topRows,
} from '../../stats';
import { syncProfile } from '../profile';
import { recordOf, sidesOf } from '../report';
import { HUMAN } from '../session';
import { PracticeBest, loadBoardName, loadName, saveBoardName } from '../storage';
import { msg, tr, trData, trn } from '../../text';

type Loaded =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; games: StoredGame[]; players: StoredProfile[]; uid: string; at: number };

const TABS = [['boards', msg('Boards|leaderboards')], ['you', msg('You')], ['balance', msg('Balance')]] as const;
type Tab = typeof TABS[number][0];

const WHOSE = [['all', msg('Everyone')], ['mine', msg('This device')]] as const;
const SEATS = [['players', msg('Players')], ['ai', msg('The AI')]] as const;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const one = (x: number) => x.toFixed(1);
const signed = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`;

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <b className="tile-value">{value}</b>
      {note && <span className="tile-note">{note}</span>}
    </div>
  );
}

interface Row {
  id: string;
  name: string;
  drawn: number;
  played: number;
  points: number | null;
  round: number | null;
}

/** One row for each augment, best first. An augment never played sits at the bottom. */
function rows(summary: Summary, seat: number): Row[] {
  const averages = summary.augmentsBySeat[seat] ?? {};
  const rounds = summary.augmentRounds[seat] ?? {};
  return Object.entries(averages).map(([id, a]): Row => {
    const played = Math.round(a.playedPerGame * summary.games);
    return {
      id,
      name: trData(AUGMENTS[id]?.name ?? id),
      drawn: Math.round(a.drawnPerGame * summary.games),
      played,
      points: played > 0 ? a.pointsPerPlay : null,
      round: rounds[id] ? rounds[id].avgScore : null,
    };
  }).sort((a, b) => (b.points ?? -Infinity) - (a.points ?? -Infinity) || a.name.localeCompare(b.name));
}

/** What everyone's finished games add up to: the numbers for tuning the game. */
function Balance({ loaded }: { loaded: Extract<Loaded, { status: 'ready' }> }) {
  const [whose, setWhose] = useState<'all' | 'mine'>('all');
  const [side, setSide] = useState<'players' | 'ai'>('players');

  const view = useMemo(() => {
    const games = whose === 'mine' ? loaded.games.filter((g) => g.uid === loaded.uid) : loaded.games;
    const withAugments = games.filter((g) => g.augments);
    // At a shared table both seats are people, so those games say nothing about the AI.
    const solo = games.filter((g) => g.level !== 'online');
    const timed = games.filter((g) => g.seconds > 0);
    return {
      games,
      devices: new Set(games.map((g) => g.uid)).size,
      all: summarize(games.map(recordOf), 2),
      augmented: summarize(withAugments.map(recordOf), 2),
      solo: summarize(solo.map(recordOf), 2),
      soloAugmented: summarize(withAugments.filter((g) => g.level !== 'online').map(recordOf), 2),
      online: games.length - solo.length,
      minutes: timed.length ? timed.reduce((sum, g) => sum + g.seconds, 0) / timed.length / 60 : 0,
      latest: games.reduce((at, g) => Math.max(at, g.createdAt), 0),
    };
  }, [loaded, whose]);

  const seat = side === 'players' ? HUMAN : 1 - HUMAN;
  const table = rows(side === 'players' ? view.augmented : view.soloAugmented, seat);

  return (
        <>
          <div className="segmented stats-filter" role="radiogroup" aria-label={tr('Whose games')}>
            {WHOSE.map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={value === whose}
                className={value === whose ? 'on' : ''} onClick={() => setWhose(value)}>{trData(label)}</button>
            ))}
          </div>

          {view.games.length === 0 ? (
            <p className="muted stats-state">
              {whose === 'mine'
                ? tr('No finished games from this device yet.')
                : tr('No finished games yet. Finish a game with Share stats on and it will show up here.')}
            </p>
          ) : (
            <>
              <section className="tiles" aria-label={tr('Overview')}>
                <Tile label={tr('Games')} value={String(view.games.length)}
                  note={`${trn(view.devices, '{n} device', '{n} devices')}${view.online ? ` · ${tr('{n} with a friend', { n: view.online })}` : ''}`} />
                <Tile label={tr('Players win')} value={view.solo.games ? pct(view.solo.winRate[HUMAN]) : '–'} note={tr('against the AI')} />
                <Tile label={tr('Rounds per game')} value={one(view.all.avgRounds)}
                  note={view.minutes ? tr('about {n} min', { n: Math.round(view.minutes) }) : undefined} />
                <Tile label={tr('Skunks')} value={pct(view.all.skunkRate)} note={tr('of games')} />
                <Tile label={tr("Dealer's round")} value={one(view.all.dealerPerRound)} note={tr('points')} />
                <Tile label={tr("Non-dealer's round")} value={one(view.all.ponePerRound)} note={tr('points')} />
              </section>

              <section className="stats-augments" aria-label={tr('Augments')}>
                <div className="stats-head">
                  <h2>{tr('Augments')}</h2>
                  <div className="segmented" role="radiogroup" aria-label={tr('Played by')}>
                    {SEATS.map(([value, label]) => (
                      <button key={value} type="button" role="radio" aria-checked={value === side}
                        className={value === side ? 'on' : ''} onClick={() => setSide(value)}>{trData(label)}</button>
                    ))}
                  </div>
                </div>
                {table.length === 0 ? (
                  <p className="muted">{tr('No games with augments yet.')}</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{tr('Augment')}</th>
                        <th scope="col">{tr('Drawn')}</th>
                        <th scope="col">{tr('Played')}</th>
                        <th scope="col">{tr('Points a play')}</th>
                        <th scope="col">{tr('Round score')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {table.map((row) => (
                        <tr key={row.id}>
                          <th scope="row">{row.name}</th>
                          <td>{row.drawn}</td>
                          <td>{row.played}</td>
                          <td>{row.points === null ? '–' : signed(row.points)}</td>
                          <td>{row.round === null ? '–' : one(row.round)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="muted small">
                  {trn(view.augmented.games, 'From {n} game with augments.', 'From {n} games with augments.')}{' '}
                  {tr("Points a play is the swing in the player's favor each time the augment was played. Round score is what that player scored in the rounds they played it; a round with no augment averages {average}. With few plays these numbers jump around.", { average: one(view.augmented.plainRoundScore[seat] ?? 0) })}
                </p>
              </section>
            </>
          )}
        </>
  );
}

// ---------------------------------------------------------------- boards

/** A name for a player nobody has named: the tail of their id. */
const anonymous = (player: string) => tr('Player {n}', { n: player.slice(-4).toUpperCase() });

const LEVELS: [string, string][] = [['easy', msg('Easy AI')], ['medium', msg('Medium AI')], ['hard', msg('Hard AI')], ['online', msg('Friends')]];

interface BoardSpec {
  title: string;
  /** What it takes to be on it. */
  entry: string;
  rows: BoardRow[];
  value: (row: BoardRow) => string;
  /** The small print beside a value. */
  note: (row: BoardRow) => string;
}

const NOTES = {
  hand: (n: number) => trn(n, '{n} hand', '{n} hands'),
  crib: (n: number) => trn(n, '{n} crib', '{n} cribs'),
  round: (n: number) => trn(n, '{n} round', '{n} rounds'),
  game: (n: number) => trn(n, '{n} game', '{n} games'),
};

function Board({ spec, me, nameOf }: { spec: BoardSpec; me: string; nameOf: (player: string) => string }) {
  const shown = topRows(spec.rows, 5, me);
  return (
    <section className="rank" aria-label={spec.title}>
      <h3>{spec.title}</h3>
      {shown.length === 0 ? <p className="muted small">{tr('Nobody yet.')} {spec.entry}</p> : (
        <ol>
          {shown.map(({ place, row }) => (
            <li key={row.player} className={row.player === me ? 'me' : ''}>
              <span className="rank-place">{place}</span>
              <span className="rank-who">{nameOf(row.player)}</span>
              <span className="rank-note">{spec.note(row)}</span>
              <b>{spec.value(row)}</b>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Boards({ totals, players, best, me, nameOf }: {
  totals: Map<string, PlayerTotals>; players: StoredProfile[]; best: PracticeBest; me: string;
  nameOf: (player: string) => string;
}) {
  const all = [...totals.values()];
  const of = (id: BoardId) => board(all, id);
  // This device's own bests count even before its profile has been sent.
  const practice = (pick: (p: PracticeBest) => number) => scoreBoard([
    ...players.filter((p) => p.uid !== me).map((p) => ({ player: p.uid, value: pick(p) })),
    { player: me, value: Math.max(pick(best), pick(players.find((p) => p.uid === me) ?? { count: 0, discard: 0 })) },
  ]);
  const specs: BoardSpec[] = [
    {
      title: tr('Wins against the Hard AI'), entry: tr('Beat the Hard AI once.'), rows: of('hardWins'),
      value: (r) => String(r.value), note: (r) => NOTES.game(r.sample),
    },
    {
      title: tr('Points per hand'), entry: tr('After {n} games.', { n: MIN_GAMES }), rows: of('perHand'),
      value: (r) => one(r.value), note: (r) => NOTES.hand(r.sample),
    },
    {
      title: tr('Pegging per round'), entry: tr('After {n} games.', { n: MIN_GAMES }), rows: of('pegging'),
      value: (r) => one(r.value), note: (r) => NOTES.round(r.sample),
    },
    {
      title: tr('Biggest win'), entry: tr('Win a game.|to get on this leaderboard'), rows: of('biggestWin'),
      value: (r) => `+${r.value}`, note: (r) => (r.score ? `${r.score[0]}–${r.score[1]}` : ''),
    },
    {
      title: tr('Best hand'), entry: tr('Count a hand in a game from this build on.'), rows: of('bestHand'),
      value: (r) => String(r.value), note: (r) => NOTES.game(r.sample),
    },
    {
      title: tr('Speed count'), entry: tr('Play the drill.'), rows: practice((p) => p.count),
      value: (r) => String(r.value), note: () => tr('best run'),
    },
    {
      title: tr('Discard trainer'), entry: tr('Play the drill.'), rows: practice((p) => p.discard),
      value: (r) => String(r.value), note: () => tr('best run'),
    },
  ];
  const augments = Object.values(AUGMENTS)
    .map((def) => ({ def, rows: augmentBoard(all, def.id) }))
    .sort((a, b) => (b.rows[0]?.value ?? -Infinity) - (a.rows[0]?.value ?? -Infinity) || a.def.name.localeCompare(b.def.name));
  const mine = totals.get(me);
  return (
    <>
      <div className="ranks">
        {specs.map((spec) => <Board key={spec.title} spec={spec} me={me} nameOf={nameOf} />)}
      </div>
      <section className="stats-augments" aria-label={tr('Best with each augment')}>
        <div className="stats-head"><h2>{tr('Best with each augment')}</h2></div>
        <table>
          <thead>
            <tr><th scope="col">{tr('Augment')}</th><th scope="col">{tr('Best player')}</th><th scope="col">{tr('Points a play')}</th><th scope="col">{tr('You')}</th></tr>
          </thead>
          <tbody>
            {augments.map(({ def, rows: ranked }) => {
              const top = ranked[0];
              const my = mine?.augments[def.id];
              return (
                <tr key={def.id} className={top?.player === me ? 'me' : ''}>
                  <th scope="row">{trData(def.name)}</th>
                  <td className="name">{top ? nameOf(top.player) : '–'}</td>
                  <td>{top ? <>{signed(top.value)} <small>{top.sample}×</small></> : '–'}</td>
                  <td>{my && my.played > 0 ? <>{signed(my.points / my.played)} <small>{my.played}×</small></> : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small">
          {tr("Points a play is the swing in the player's favor each time they played the augment, after at least {n} plays. The small number is how many times they played it. Scores come from each player's own device and are not checked: this is for friends.", { n: MIN_PLAYS })}
        </p>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- you

function You({ totals, best, me, share, named, pending, onName }: {
  totals: PlayerTotals | undefined; best: PracticeBest; me: string; share: boolean;
  /** The name on the boards now. */
  named: string;
  /** The name is saved here but the server does not have it yet. */
  pending: boolean;
  onName: (name: string) => void;
}) {
  const [name, setName] = useState(() => named || loadBoardName() || loadName());
  const [saved, setSaved] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onName(name);
    setSaved(true);
  };
  const t = totals;
  const augments = Object.entries(t?.augments ?? {})
    .filter(([, a]) => a.drawn > 0 || a.played > 0)
    .sort(([x, a], [y, b]) => b.played - a.played || x.localeCompare(y));
  return (
    <>
      <form className="home-fields board-name" onSubmit={submit}>
        <label className="field-label" htmlFor="board-name">{tr('Your name on the boards')}</label>
        <div className="join-row">
          <input id="board-name" className="note-name" type="text" maxLength={PROFILE_LIMITS.name} value={name}
            autoComplete="nickname" onChange={(e) => { setName(e.target.value); setSaved(false); }} />
          <button type="submit" className="btn" disabled={!share || (saved && name.trim() === named)}>
            {saved ? tr('Saved') : tr('Save')}
          </button>
        </div>
        <p className="muted small">
          {!share ? tr('Share stats is off, so your games, bests and name are not sent. Turn it on in Settings on the title screen.')
            : pending ? tr('Your name is saved on this device but has not reached the boards yet. It will be sent again when you next open the game.')
            : named ? tr('Everyone who opens the boards sees {name}.', { name: named })
            : tr('Until you save a name, the boards show you as {name}.', { name: anonymous(me) })}
        </p>
      </form>

      {!t ? (
        <p className="muted stats-state">{tr('No finished games from this device yet.')}</p>
      ) : (
        <>
          <section className="tiles" aria-label={tr('Your numbers')}>
            <Tile label={tr('Games')} value={String(t.games)} note={tr('{n} won', { n: t.wins })} />
            <Tile label={tr('Points per hand')} value={one(t.hands ? t.handPoints / t.hands : 0)} note={NOTES.hand(t.hands)} />
            <Tile label={tr('Points per crib')} value={one(t.cribs ? t.cribPoints / t.cribs : 0)} note={NOTES.crib(t.cribs)} />
            <Tile label={tr('Pegging per round')} value={one(t.rounds ? t.pegging / t.rounds : 0)} note={NOTES.round(t.rounds)} />
            <Tile label={tr('Biggest win')} value={t.biggestWin ? `+${t.biggestWin.margin}` : '–'}
              note={t.biggestWin ? `${t.biggestWin.score[0]}–${t.biggestWin.score[1]}` : tr('no wins yet')} />
            <Tile label={tr('Best hand')} value={t.bestHand ? String(t.bestHand) : '–'} note={tr('in a game')} />
            <Tile label={tr('Speed count')} value={best.count ? String(best.count) : '–'} note={tr('best run')} />
            <Tile label={tr('Discard trainer')} value={best.discard ? String(best.discard) : '–'} note={tr('best run')} />
          </section>

          <section className="stats-augments" aria-label={tr('Your record')}>
            <div className="stats-head"><h2>{tr('Your record')}</h2></div>
            <table>
              <thead><tr><th scope="col">{tr('Against')}</th><th scope="col">{tr('Played')}</th><th scope="col">{tr('Won')}</th><th scope="col">{tr('Lost')}</th></tr></thead>
              <tbody>
                {LEVELS.filter(([level]) => t.byLevel[level]).map(([level, label]) => (
                  <tr key={level}>
                    <th scope="row">{trData(label)}</th>
                    <td>{t.byLevel[level].games}</td>
                    <td>{t.byLevel[level].wins}</td>
                    <td>{t.byLevel[level].games - t.byLevel[level].wins}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {augments.length > 0 && (
            <section className="stats-augments" aria-label={tr('Your augments')}>
              <div className="stats-head"><h2>{tr('Your augments')}</h2></div>
              <table>
                <thead><tr><th scope="col">{tr('Augment')}</th><th scope="col">{tr('Drawn')}</th><th scope="col">{tr('Played')}</th><th scope="col">{tr('Points a play')}</th></tr></thead>
                <tbody>
                  {augments.map(([id, a]) => (
                    <tr key={id}>
                      <th scope="row">{trData(AUGMENTS[id]?.name ?? id)}</th>
                      <td>{a.drawn}</td>
                      <td>{a.played}</td>
                      <td>{a.played > 0 ? signed(a.points / a.played) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
      <p className="muted small">
        {tr('This counts games shared from this device and games your friends shared from a table you sat at. Only the latest games are included.')}
      </p>
    </>
  );
}

// ---------------------------------------------------------------- the page

/** Leaderboards, the player's own numbers, and what everyone's games add up to. */
export function Stats({ best, share, onExit }: { best: PracticeBest; share: boolean; onExit: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [tab, setTab] = useState<Tab>('boards');
  /** A name saved on this visit, shown at once without waiting for the database. */
  const [renamed, setRenamed] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoaded({ status: 'loading' });
    // The boards still work without anyone's names.
    Promise.all([loadGames(), loadPlayers().catch((): StoredProfile[] => [])]).then(
      ([{ games, uid }, players]) => setLoaded({ status: 'ready', games, players, uid, at: Date.now() }),
      () => setLoaded({ status: 'failed' }),
    );
  }, []);
  useEffect(load, [load]);

  const ready = loaded.status === 'ready' ? loaded : null;
  const totals = useMemo(() => playerTotals(ready ? ready.games.flatMap(sidesOf) : []), [ready]);
  const names = useMemo(() => new Map((ready?.players ?? []).map((p) => [p.uid, p.name])), [ready]);
  const me = ready?.uid ?? '';
  const myName = renamed ?? names.get(me) ?? '';
  const nameOf = useCallback((player: string) => {
    if (player === me) return myName ? tr('{name} (you)', { name: myName }) : tr('You');
    return names.get(player) || anonymous(player);
  }, [me, myName, names]);
  /** Whether a name saved on this visit has reached the server yet. */
  const [pending, setPending] = useState(false);
  const rename = (name: string) => {
    saveBoardName(name);
    setRenamed(loadBoardName());
    setPending(false);
    void syncProfile(best, share).then((result) => setPending(result === 'waiting'));
  };

  return (
    <main className="stats">
      <header className="drill-top">
        <button type="button" data-back="" className="icon-btn text" onClick={onExit}>{tr('‹ Back')}</button>
        <span className="title">{tr('Stats')}</span>
        <button type="button" className="icon-btn text" onClick={load} disabled={loaded.status === 'loading'}>{tr('Refresh')}</button>
      </header>

      {loaded.status === 'loading' && <p className="muted stats-state" role="status">{tr('Loading the games…')}</p>}
      {loaded.status === 'failed' && (
        <div className="stats-state">
          <p className="muted">{tr('The stats could not be loaded. Check your connection and try again.')}</p>
          <button type="button" className="btn" onClick={load}>{tr('Try again')}</button>
        </div>
      )}

      {ready && (
        <>
          <div className="segmented stats-tabs" role="tablist" aria-label={tr('Which stats')}>
            {TABS.map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={value === tab}
                className={value === tab ? 'on' : ''} onClick={() => setTab(value)}>{trData(label)}</button>
            ))}
          </div>
          {tab === 'boards' && <Boards totals={totals} players={ready.players} best={best} me={me} nameOf={nameOf} />}
          {tab === 'you' && <You totals={totals.get(me)} best={best} me={me} share={share} named={myName} pending={pending} onName={rename} />}
          {tab === 'balance' && <Balance loaded={ready} />}
        </>
      )}
    </main>
  );
}
