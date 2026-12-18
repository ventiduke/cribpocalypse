import { describe, expect, test } from 'vitest';
import { nextAutoAction, pendingPlayers } from '../src/engine/game';
import { Session, newSession, reduceSession } from '../src/ui/session';

/** Drives a session the way the screen does, with the AI playing both seats. */
function playOut(seed: number): Session {
  let s = newSession(seed);
  for (let guard = 0; s.game.phase !== 'gameOver' || s.counting; guard++) {
    if (guard > 20000) throw new Error('session did not finish');
    if (s.counting) {
      // Pegs wait until the count has been shown.
      const team = s.counting.event.player;
      if (s.counting.event.breakdown.total > 0) {
        expect(s.pegs.front[team]).toBeLessThan(s.game.scores[team]);
      }
      s = reduceSession(s, { type: 'revealCount' });
      expect(s.pegs.front).toEqual(s.game.scores);
      s = reduceSession(s, { type: 'ackCount' });
      continue;
    }
    const auto = nextAutoAction(s.game);
    s = auto
      ? reduceSession(s, { type: 'engine', action: auto })
      : reduceSession(s, { type: 'ai', player: pendingPlayers(s.game)[0], level: 'medium' });
  }
  return s;
}

describe('play session', () => {
  test('a whole game runs through the session reducer', () => {
    const s = playOut(3);
    expect(s.game.scores[s.game.winner!]).toBe(121);
    expect(s.log.at(-1)!.kind).toBe('result');
    expect(s.log.some((e) => e.kind === 'round')).toBe(true);
  });

  test('stats add up to the scores', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = playOut(seed);
      s.stats.forEach((p, seat) => {
        const total = p.pegging + p.hands + p.cribs;
        // The winner's last points can be cut short at 121.
        if (seat === s.game.winner) expect(total).toBeGreaterThanOrEqual(121);
        else expect(total).toBe(s.game.scores[seat]);
      });
    }
  });

  test('an illegal action leaves the session unchanged', () => {
    const s = newSession(1);
    expect(reduceSession(s, { type: 'engine', action: { type: 'play', player: 0, card: 'AS' } })).toBe(s);
  });

  test('a session survives a JSON round trip', () => {
    let s = newSession(9);
    for (let i = 0; i < 12; i++) {
      const auto = nextAutoAction(s.game);
      s = auto
        ? reduceSession(s, { type: 'engine', action: auto })
        : reduceSession(s, { type: 'ai', player: pendingPlayers(s.game)[0], level: 'hard' });
      if (s.counting) s = reduceSession(s, { type: 'ackCount' });
    }
    const copy = JSON.parse(JSON.stringify(s)) as Session;
    const next = (x: Session) => {
      const auto = nextAutoAction(x.game);
      return auto
        ? reduceSession(x, { type: 'engine', action: auto })
        : reduceSession(x, { type: 'ai', player: pendingPlayers(x.game)[0], level: 'hard' });
    };
    expect(next(copy).game).toEqual(next(s).game);
  });
});
