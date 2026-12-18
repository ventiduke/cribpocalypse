import { useCallback, useEffect, useMemo, useState } from 'react';
import { AUGMENTS } from '../../augments';
import { StoredGame, loadGames } from '../../cloud';
import { Summary, summarize } from '../../stats';
import { recordOf } from '../report';
import { HUMAN } from '../session';

type Loaded =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; games: StoredGame[]; uid: string; at: number };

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

/** What everyone's finished games add up to. */
export function Stats({ onExit }: { onExit: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [whose, setWhose] = useState<'all' | 'mine'>('all');
  const [side, setSide] = useState<'players' | 'ai'>('players');

  const load = useCallback(() => {
    setLoaded({ status: 'loading' });
    loadGames().then(
      ({ games, uid }) => setLoaded({ status: 'ready', games, uid, at: Date.now() }),
      () => setLoaded({ status: 'failed' }),
    );
  }, []);
  useEffect(load, [load]);

  const view = useMemo(() => {
    if (loaded.status !== 'ready') return null;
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
  const table = view ? rows(side === 'players' ? view.augmented : view.soloAugmented, seat) : [];

  return (
    <main className="stats">
      <header className="drill-top">
        <button type="button" className="icon-btn text" onClick={onExit}>‹ Back</button>
        <span className="title">Playtest stats</span>
        <button type="button" className="icon-btn text" onClick={load} disabled={loaded.status === 'loading'}>Refresh</button>
      </header>

      {loaded.status === 'loading' && <p className="muted stats-state" role="status">Loading the games…</p>}
      {loaded.status === 'failed' && (
        <div className="stats-state">
          <p className="muted">The stats could not be loaded. Check your connection and try again.</p>
          <button type="button" className="btn" onClick={load}>Try again</button>
        </div>
      )}

      {view && (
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
      )}
    </main>
  );
}
