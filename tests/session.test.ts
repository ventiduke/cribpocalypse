import { describe, expect, test } from 'vitest';
import { nextMatchAuto, pendingInMatch } from '../src/augments';
import { Session, matchOf, newSession, reduceSession } from '../src/ui/session';

const nextAutoAction = (s: Session) => nextMatchAuto(matchOf(s));
const pendingPlayers = (s: Session) => pendingInMatch(matchOf(s));

/** Drives a session the way the screen does, with the AI playing both seats. */
function playOut(seed: number, augments = false): Session {
  let s = newSession(seed, augments);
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
    const auto = nextAutoAction(s);
    s = auto
      ? reduceSession(s, { type: 'engine', action: auto })
      : reduceSession(s, { type: 'ai', player: pendingPlayers(s)[0], level: 'medium' });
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

  test('a whole game with augments runs, and augments get drawn and played', () => {
    const s = playOut(6, true);
    expect(s.game.scores[s.game.winner!]).toBe(121);
    expect(s.log.some((e) => /drew/.test(e.text))).toBe(true);
    expect(s.stats[0].augmentsPlayed + s.stats[1].augmentsPlayed).toBeGreaterThan(0);
  });

  test('an illegal action leaves the session unchanged', () => {
    const s = newSession(1);
    expect(reduceSession(s, { type: 'engine', action: { type: 'play', player: 0, card: 'AS' } })).toBe(s);
  });

  test('a session survives a JSON round trip', () => {
    let s = newSession(9);
    for (let i = 0; i < 12; i++) {
      const auto = nextAutoAction(s);
      s = auto
        ? reduceSession(s, { type: 'engine', action: auto })
        : reduceSession(s, { type: 'ai', player: pendingPlayers(s)[0], level: 'hard' });
      if (s.counting) s = reduceSession(s, { type: 'ackCount' });
    }
    const copy = JSON.parse(JSON.stringify(s)) as Session;
    const next = (x: Session) => {
      const auto = nextAutoAction(x);
      return auto
        ? reduceSession(x, { type: 'engine', action: auto })
        : reduceSession(x, { type: 'ai', player: pendingPlayers(x)[0], level: 'hard' });
    };
    expect(next(copy).game).toEqual(next(s).game);
  });

  test('a played augment is announced, and a recut says which card changed', () => {
    let recuts = 0;
    let others = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let s = newSession(seed, true);
      for (let guard = 0; s.game.phase !== 'gameOver' || s.counting; guard++) {
        if (guard > 20000) throw new Error('session did not finish');
        if (s.counting) {
          s = reduceSession(reduceSession(s, { type: 'revealCount' }), { type: 'ackCount' });
          continue;
        }
        const auto = nextAutoAction(s);
        const before = s.step;
        s = auto
          ? reduceSession(s, { type: 'engine', action: auto })
          : reduceSession(s, { type: 'ai', player: pendingPlayers(s)[0], level: 'medium' });
        if (s.step === before) continue;
        const played = s.lastEvents.find((e) => e.type === 'augmentPlayed');
        if (!played || played.type !== 'augmentPlayed') continue;
        expect(s.announcement).toMatchObject({ player: played.player, augment: played.id });
        if (played.id === 'recut') {
          recuts += 1;
          expect(s.announcement!.detail).toMatch(/starter is now/);
        } else {
          others += 1;
          expect(s.announcement!.detail).toBeUndefined();
        }
      }
    }
    expect(recuts).toBeGreaterThan(5);
    expect(others).toBeGreaterThan(5);
  });
});
