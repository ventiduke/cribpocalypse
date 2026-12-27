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

type Loaded =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; games: StoredGame[]; players: StoredProfile[]; uid: string; at: number };

const TABS = [['boards', 'Boards'], ['you', 'You'], ['balance', 'Balance']] as const;
type Tab = typeof TABS[number][0];

const WHOSE = [['all', 'Everyone'], ['mine', 'This device']] as const;
const SEATS = [['players', 'Players'], ['ai', 'The AI']] as const;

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
      name: AUGMENTS[id]?.name ?? id,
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
          <div className="segmented stats-filter" role="radiogroup" aria-label="Whose games">
            {WHOSE.map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={value === whose}
                className={value === whose ? 'on' : ''} onClick={() => setWhose(value)}>{label}</button>
            ))}
          </div>

          {view.games.length === 0 ? (
            <p className="muted stats-state">
              {whose === 'mine'
                ? 'No finished games from this device yet.'
                : 'No finished games yet. Finish a game with Share stats on and it will show up here.'}
            </p>
          ) : (
            <>
              <section className="tiles" aria-label="Overview">
                <Tile label="Games" value={String(view.games.length)}
                  note={`${view.devices} ${view.devices === 1 ? 'device' : 'devices'}${view.online ? ` · ${view.online} with a friend` : ''}`} />
                <Tile label="Players win" value={view.solo.games ? pct(view.solo.winRate[HUMAN]) : '–'} note="against the AI" />
                <Tile label="Rounds per game" value={one(view.all.avgRounds)}
                  note={view.minutes ? `about ${Math.round(view.minutes)} min` : undefined} />
                <Tile label="Skunks" value={pct(view.all.skunkRate)} note="of games" />
                <Tile label="Dealer's round" value={one(view.all.dealerPerRound)} note="points" />
                <Tile label="Non-dealer's round" value={one(view.all.ponePerRound)} note="points" />
              </section>

              <section className="stats-augments" aria-label="Augments">
                <div className="stats-head">
                  <h2>Augments</h2>
                  <div className="segmented" role="radiogroup" aria-label="Played by">
                    {SEATS.map(([value, label]) => (
                      <button key={value} type="button" role="radio" aria-checked={value === side}
                        className={value === side ? 'on' : ''} onClick={() => setSide(value)}>{label}</button>
                    ))}
                  </div>
                </div>
                {table.length === 0 ? (
                  <p className="muted">No games with augments yet.</p>
                ) : (
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Augment</th>
                        <th scope="col">Drawn</th>
                        <th scope="col">Played</th>
                        <th scope="col">Points a play</th>
                        <th scope="col">Round score</th>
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
                  From {view.augmented.games} {view.augmented.games === 1 ? 'game' : 'games'} with augments.
                  Points a play is the swing in the player's favour each time the augment was played.
                  Round score is what that player scored in the rounds they played it; a round with no augment
                  averages {one(view.augmented.plainRoundScore[seat] ?? 0)}. With few plays these numbers jump around.
                </p>
              </section>
            </>
          )}
        </>
  );
}

// ---------------------------------------------------------------- boards

/** A name for a player nobody has named: the tail of their id. */
const anonymous = (player: string) => `Player ${player.slice(-4).toUpperCase()}`;

const LEVELS: [string, string][] = [['easy', 'Easy AI'], ['medium', 'Medium AI'], ['hard', 'Hard AI'], ['online', 'Friends']];

interface BoardSpec {
  title: string;
  /** What it takes to be on it. */
  entry: string;
  rows: BoardRow[];
  value: (row: BoardRow) => string;
  /** The small print beside a value. */
  note: (row: BoardRow) => string;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Board({ spec, me, nameOf }: { spec: BoardSpec; me: string; nameOf: (player: string) => string }) {
  const shown = topRows(spec.rows, 5, me);
  return (
    <section className="rank" aria-label={spec.title}>
      <h3>{spec.title}</h3>
      {shown.length === 0 ? <p className="muted small">Nobody yet. {spec.entry}</p> : (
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
      title: 'Wins against the Hard AI', entry: 'Beat the Hard AI once.', rows: of('hardWins'),
      value: (r) => String(r.value), note: (r) => `of ${r.sample}`,
    },
    {
      title: 'Points per hand', entry: `After ${MIN_GAMES} games.`, rows: of('perHand'),
      value: (r) => one(r.value), note: (r) => count(r.sample, 'hand'),
    },
    {
      title: 'Pegging per round', entry: `After ${MIN_GAMES} games.`, rows: of('pegging'),
      value: (r) => one(r.value), note: (r) => count(r.sample, 'round'),
    },
    {
      title: 'Biggest win', entry: 'Win a game.', rows: of('biggestWin'),
      value: (r) => `+${r.value}`, note: (r) => (r.score ? `${r.score[0]}–${r.score[1]}` : ''),
    },
    {
      title: 'Best hand', entry: 'Count a hand in a game from this build on.', rows: of('bestHand'),
      value: (r) => String(r.value), note: (r) => count(r.sample, 'game'),
    },
    {
      title: 'Speed count', entry: 'Play the drill.', rows: practice((p) => p.count),
      value: (r) => String(r.value), note: () => 'best run',
    },
    {
      title: 'Discard trainer', entry: 'Play the drill.', rows: practice((p) => p.discard),
      value: (r) => String(r.value), note: () => 'best run',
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
      <section className="stats-augments" aria-label="Best with each augment">
        <div className="stats-head"><h2>Best with each augment</h2></div>
        <table>
          <thead>
            <tr><th scope="col">Augment</th><th scope="col">Best player</th><th scope="col">Points a play</th><th scope="col">You</th></tr>
          </thead>
          <tbody>
            {augments.map(({ def, rows: ranked }) => {
              const top = ranked[0];
              const my = mine?.augments[def.id];
              return (
                <tr key={def.id} className={top?.player === me ? 'me' : ''}>
                  <th scope="row">{def.name}</th>
                  <td className="name">{top ? nameOf(top.player) : '–'}</td>
                  <td>{top ? <>{signed(top.value)} <small>{top.sample}×</small></> : '–'}</td>
                  <td>{my && my.played > 0 ? <>{signed(my.points / my.played)} <small>{my.played}×</small></> : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small">
          Points a play is the swing in the player's favour each time they played the augment, after
          at least {MIN_PLAYS} plays. The small number is how many times they played it.
          Scores come from each player's own device and are not checked: this is for friends.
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
        <label className="field-label" htmlFor="board-name">Your name on the boards</label>
        <div className="join-row">
          <input id="board-name" className="note-name" type="text" maxLength={PROFILE_LIMITS.name} value={name}
            autoComplete="nickname" onChange={(e) => { setName(e.target.value); setSaved(false); }} />
          <button type="submit" className="btn" disabled={!share || (saved && name.trim() === named)}>
            {saved ? 'Saved' : 'Save'}
          </button>
        </div>
        <p className="muted small">
          {!share ? 'Share stats is off, so your games, bests and name are not sent. Turn it on under More settings on the title screen.'
            : pending ? 'Saved on this device, but it has not reached the boards yet. It will be sent again when you next open the game.'
            : named ? `Everyone who opens the boards sees ${named}.`
            : `Until you save a name, the boards show you as ${anonymous(me)}.`}
        </p>
      </form>

      {!t ? (
        <p className="muted stats-state">No finished games from this device yet.</p>
      ) : (
        <>
          <section className="tiles" aria-label="Your numbers">
            <Tile label="Games" value={String(t.games)} note={`${t.wins} won`} />
            <Tile label="Points per hand" value={one(t.hands ? t.handPoints / t.hands : 0)} note={count(t.hands, 'hand')} />
            <Tile label="Points per crib" value={one(t.cribs ? t.cribPoints / t.cribs : 0)} note={count(t.cribs, 'crib')} />
            <Tile label="Pegging per round" value={one(t.rounds ? t.pegging / t.rounds : 0)} note={count(t.rounds, 'round')} />
            <Tile label="Biggest win" value={t.biggestWin ? `+${t.biggestWin.margin}` : '–'}
              note={t.biggestWin ? `${t.biggestWin.score[0]}–${t.biggestWin.score[1]}` : 'no wins yet'} />
            <Tile label="Best hand" value={t.bestHand ? String(t.bestHand) : '–'} note="in a game" />
            <Tile label="Speed count" value={best.count ? String(best.count) : '–'} note="best run" />
            <Tile label="Discard trainer" value={best.discard ? String(best.discard) : '–'} note="best run" />
          </section>

          <section className="stats-augments" aria-label="Your record">
            <div className="stats-head"><h2>Your record</h2></div>
            <table>
              <thead><tr><th scope="col">Against</th><th scope="col">Played</th><th scope="col">Won</th><th scope="col">Lost</th></tr></thead>
              <tbody>
                {LEVELS.filter(([level]) => t.byLevel[level]).map(([level, label]) => (
                  <tr key={level}>
                    <th scope="row">{label}</th>
                    <td>{t.byLevel[level].games}</td>
                    <td>{t.byLevel[level].wins}</td>
                    <td>{t.byLevel[level].games - t.byLevel[level].wins}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {augments.length > 0 && (
            <section className="stats-augments" aria-label="Your augments">
              <div className="stats-head"><h2>Your augments</h2></div>
              <table>
                <thead><tr><th scope="col">Augment</th><th scope="col">Drawn</th><th scope="col">Played</th><th scope="col">Points a play</th></tr></thead>
                <tbody>
                  {augments.map(([id, a]) => (
                    <tr key={id}>
                      <th scope="row">{AUGMENTS[id]?.name ?? id}</th>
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
        From the games this device has shared, among the latest recorded, and games friends reported
        from a table you sat at.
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
    if (player === me) return myName ? `${myName} (you)` : 'You';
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
        <button type="button" data-back="" className="icon-btn text" onClick={onExit}>‹ Back</button>
        <span className="title">Stats</span>
        <button type="button" className="icon-btn text" onClick={load} disabled={loaded.status === 'loading'}>Refresh</button>
      </header>

      {loaded.status === 'loading' && <p className="muted stats-state" role="status">Loading the games…</p>}
      {loaded.status === 'failed' && (
        <div className="stats-state">
          <p className="muted">The stats could not be loaded. Check your connection and try again.</p>
          <button type="button" className="btn" onClick={load}>Try again</button>
        </div>
      )}

      {ready && (
        <>
          <div className="segmented stats-tabs" role="tablist" aria-label="Which stats">
            {TABS.map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={value === tab}
                className={value === tab ? 'on' : ''} onClick={() => setTab(value)}>{label}</button>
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
