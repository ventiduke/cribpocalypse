import { CSSProperties, ReactNode, useEffect, useRef, useState } from 'react';
import { cardText } from '../../engine/cards';
import { RngState, seedRng } from '../../engine/rng';
import { ScoreItem } from '../../engine/scoring';
import {
  BonusWindow, COUNT_BONUS, CountPuzzle, DISCARD_BONUS, DRILL_LENGTH, DiscardGrade, DiscardPuzzle, Grade,
  MAX_COUNT_RUN, MAX_DISCARD_RUN, POSSIBLE_SCORES, countPoints, dealCountPuzzle, dealDiscardPuzzle, discardScore,
  gradeDiscard, speedBonus,
} from '../../practice/practice';
import { setSoundEnabled, sfx } from '../sound';
import { randomSeed } from '../storage';
import { CardView } from './Card';
import { trx } from '../words';
import { msg, tr, trData, trLabel } from '../../text';

export type Drill = 'count' | 'discard';

export const DRILL_NAMES: Record<Drill, string> = { count: msg('Speed count'), discard: msg('Discard trainer') };

interface DrillProps {
  sound: boolean;
  /** The best score saved on this device, or 0. */
  best: number;
  onBest: (score: number) => void;
  onExit: () => void;
}

interface Result {
  points: number;
  /** A right count, or the best throw. */
  ok: boolean;
  ms: number;
  /** Discard trainer: points given up against the best throw. */
  loss: number;
  /** The part of `points` earned for speed. */
  speed: number;
}

/** Runs one drill: deals each puzzle, times it and keeps the results. */
function useDrill<P>(drill: Drill, deal: (rng: RngState) => [P, RngState], sound: boolean) {
  const [state, setState] = useState(() => {
    const [puzzle, rng] = deal(seedRng(randomSeed()));
    return { index: 0, puzzle, rng };
  });
  const [results, setResults] = useState<Result[]>([]);
  const started = useRef(performance.now());
  const done = state.index >= DRILL_LENGTH;

  useEffect(() => setSoundEnabled(sound), [sound]);
  useEffect(() => {
    started.current = performance.now();
  }, [state.index]);

  // Lets automated browser tests read the puzzle.
  useEffect(() => {
    (window as unknown as { __practice?: unknown }).__practice = { drill, index: state.index, puzzle: state.puzzle, done };
  }, [drill, state, done]);

  const deal1 = (index: number) => setState((s) => {
    const [puzzle, rng] = deal(s.rng);
    return { index, puzzle, rng };
  });

  return {
    index: state.index,
    puzzle: state.puzzle,
    results,
    done,
    score: results.reduce((sum, r) => sum + r.points, 0),
    elapsed: () => performance.now() - started.current,
    record: (r: Result) => setResults((rs) => [...rs, r]),
    /** Moves to the next hand, or to the results after the last one. */
    next: () => (state.index + 1 >= DRILL_LENGTH ? setState((s) => ({ ...s, index: DRILL_LENGTH })) : deal1(state.index + 1)),
    restart: () => {
      setResults([]);
      deal1(0);
    },
  };
}

/** The speed bonus still on offer, counting down while the clock runs. */
function useLiveBonus(elapsed: () => number, bonus: BonusWindow, running: boolean, index: number): number {
  const [value, setValue] = useState(bonus.max);
  useEffect(() => setValue(bonus.max), [index, bonus.max]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setValue(speedBonus(elapsed(), bonus)), 100);
    return () => clearInterval(timer);
  }, [running, index, bonus]);
  return value;
}

function Frame({ drill, index, score, bonus, running, elapsed, onExit, children }: {
  drill: Drill; index: number; score: number; bonus: BonusWindow; running: boolean;
  elapsed: () => number; onExit: () => void; children: ReactNode;
}) {
  const live = useLiveBonus(elapsed, bonus, running, index);
  return (
    <main className={`practice drill-${drill}`}>
      <header className="drill-top">
        <button type="button" data-back="" className="icon-btn text" onClick={onExit}>{tr('‹ Exit')}</button>
        <div className="title">{trData(DRILL_NAMES[drill])} <span>· {tr('hand {n} of {all}', { n: index + 1, all: DRILL_LENGTH })}</span></div>
        <b className="drill-score" key={score} aria-label={tr('Score {n}', { n: score })}>{score}</b>
      </header>
      <div className={`bonus ${live === 0 ? 'spent' : live < bonus.max * 0.35 ? 'low' : ''} ${running ? '' : 'stopped'}`}
        role="timer" aria-label={tr('Speed bonus: {n} points left', { n: live })}>
        <span>{tr('Speed bonus')}</span>
        <div className="bonus-track">
          <i key={index} style={{
            animationDelay: `${bonus.fullMs}ms`,
            animationDuration: `${bonus.zeroMs - bonus.fullMs}ms`,
            animationPlayState: running ? 'running' : 'paused',
          }} />
        </div>
        <b className="bonus-now">+{live}</b>
      </div>
      {children}
    </main>
  );
}

function Results({ drill, results, best, max, onAgain, onExit }: {
  drill: Drill; results: Result[]; best: number; max: number; onAgain: () => void; onExit: () => void;
}) {
  const score = results.reduce((sum, r) => sum + r.points, 0);
  const right = results.filter((r) => r.ok).length;
  const seconds = results.reduce((sum, r) => sum + r.ms, 0) / results.length / 1000;
  const loss = results.reduce((sum, r) => sum + r.loss, 0);
  const speed = results.reduce((sum, r) => sum + r.speed, 0);
  // `best` is the best before this run: the new score is saved by the caller.
  const record = score > best;
  return (
    <main className="practice">
      <div className="sheet drill-results" role="dialog" aria-label={tr('Results')}>
        <p className="eyebrow">{trData(DRILL_NAMES[drill])}</p>
        <h2>{score} <span>/ {max}</span></h2>
        {record
          ? <p className="new-best">{best > 0 ? tr("That's a new best! Your old best was {best}.", { best }) : tr('New best!')}</p>
          : <p className="muted">{tr('Your best is {best}.', { best })}</p>}
        <table>
          <tbody>
            <tr>
              <th>{drill === 'count' ? tr('Counted right') : tr('Best throw found')}</th>
              <td>{right} / {results.length}</td>
            </tr>
            {drill === 'discard' && (
              <tr><th>{tr('Points given up')}</th><td>{loss.toFixed(1)}</td></tr>
            )}
            <tr><th>{tr('Average time')}</th><td>{tr('{n} s', { n: seconds.toFixed(1) })}</td></tr>
            <tr><th>{tr('Points from speed')}</th><td>{speed}</td></tr>
          </tbody>
        </table>
        <div className="row">
          <button type="button" data-back="" className="btn" onClick={onExit}>{tr('Title screen')}</button>
          <button type="button" className="btn primary" onClick={onAgain}>{tr('Go again')}</button>
        </div>
      </div>
    </main>
  );
}

/** Saves a finished run's score once. */
function useSaveBest(done: boolean, score: number, onBest: (score: number) => void) {
  const saved = useRef(false);
  useEffect(() => {
    if (done && !saved.current) onBest(score);
    saved.current = done;
  }, [done, score, onBest]);
}

/** The best score as it stood before the run now on screen finished. */
function useBestBefore(done: boolean, best: number): number {
  const before = useRef(best);
  if (!done) before.current = best;
  return before.current;
}

// ---------------------------------------------------------------- speed count

/** "Fifteen ×3" style lines from a hand's items. */
function grouped(items: ScoreItem[]): { label: string; points: number }[] {
  const out: { label: string; count: number; points: number }[] = [];
  for (const item of items) {
    const same = out.find((o) => o.label === item.label);
    if (same) {
      same.count += 1;
      same.points += item.points;
    } else {
      out.push({ label: item.label, count: 1, points: item.points });
    }
  }
  return out.map((o) => ({ label: o.count > 1 ? `${trLabel(o.label)} ×${o.count}` : trLabel(o.label), points: o.points }));
}

export function SpeedCount({ sound, best, onBest, onExit }: DrillProps) {
  const drill = useDrill<CountPuzzle>('count', dealCountPuzzle, sound);
  const [answer, setAnswer] = useState<number | null>(null);
  const bestBefore = useBestBefore(drill.done, best);
  useSaveBest(drill.done, drill.score, onBest);

  const { puzzle } = drill;
  const total = puzzle.breakdown.total;
  const correct = answer === total;
  const next = drill.next;
  const advance = () => {
    setAnswer(null);
    next();
  };

  // A right answer moves on by itself; a wrong one waits to be read.
  useEffect(() => {
    if (answer === null || !correct) return;
    const timer = setTimeout(advance, 850);
    return () => clearTimeout(timer);
  }, [answer, correct, drill.index]);

  if (drill.done) {
    return (
      <Results drill="count" results={drill.results} best={bestBefore} max={MAX_COUNT_RUN}
        onAgain={() => { setAnswer(null); drill.restart(); }} onExit={onExit} />
    );
  }

  const pick = (n: number) => {
    if (answer !== null) return;
    const ms = drill.elapsed();
    const ok = n === total;
    const points = countPoints(ok, ms);
    drill.record({ ok, ms, points, loss: 0, speed: ok ? points - 100 : 0 });
    setAnswer(n);
    (ok ? sfx.right : sfx.wrong)();
  };
  const last = drill.results.at(-1);

  return (
    <Frame drill="count" index={drill.index} score={drill.score} bonus={COUNT_BONUS} running={answer === null}
      elapsed={drill.elapsed} onExit={onExit}>
      <section className="drill-table" aria-label={tr('The hand')}>
        <div className="drill-cards" key={drill.index}>
          {puzzle.hand.map((card) => <CardView key={card.id} card={card} flip={false} />)}
          <span className="count-plus" aria-hidden="true">+</span>
          <figure className="drill-starter">
            <CardView card={puzzle.starter} flip={false} />
            <figcaption className="label">{tr('Top card')}</figcaption>
          </figure>
        </div>
        <div className="drill-feedback" aria-live="polite">
          {answer === null && <p className="muted">{tr('How many points is this hand worth?')}</p>}
          {answer !== null && correct && <p className="verdict good">{tr("Right! It's {n}.", { n: total })} <b>+{last?.points}</b></p>}
          {answer !== null && !correct && (
            <>
              <p className="verdict bad">{trx("It isn't {answer}. This hand is worth {total}.", { answer, total: <b>{total}</b> })}</p>
              <ul className="drill-items">
                {grouped(puzzle.breakdown.items).map((line) => (
                  <li key={line.label}>{line.label} <b>{line.points}</b></li>
                ))}
                {total === 0 && <li>{tr('Nothing scores')}</li>}
              </ul>
            </>
          )}
        </div>
      </section>
      <section className="drill-answer" aria-label={tr('Your answer')}>
        <div className="score-grid">
          {POSSIBLE_SCORES.map((n) => (
            <button key={n} type="button" disabled={answer !== null} onClick={() => pick(n)}
              className={answer === null ? '' : n === total ? 'right' : n === answer ? 'wrong' : ''}>
              {n}
            </button>
          ))}
        </div>
        {answer !== null && !correct && (
          <button type="button" className="btn primary" onClick={advance}>
            {drill.index + 1 >= DRILL_LENGTH ? tr('See results') : tr('Next hand')}
          </button>
        )}
      </section>
    </Frame>
  );
}

// ---------------------------------------------------------------- discard trainer

const GRADE_TEXT: Record<Grade, string> = {
  best: msg('Best throw!'),
  good: msg('Close to the best.'),
  ok: msg('A playable throw.'),
  costly: msg('A costly throw.'),
};

/** The words on the tags under graded cards. The style sheet draws them. */
function tagWords(): CSSProperties {
  const yours = tr('Yours|the cards you threw');
  const best = tr('Best|the best cards to throw');
  return { '--yours': JSON.stringify(yours), '--best': JSON.stringify(best) } as CSSProperties;
}

export function DiscardTrainer({ sound, best, onBest, onExit }: DrillProps) {
  const drill = useDrill<DiscardPuzzle>('discard', dealDiscardPuzzle, sound);
  const [selected, setSelected] = useState<string[]>([]);
  const [grade, setGrade] = useState<DiscardGrade | null>(null);
  const bestBefore = useBestBefore(drill.done, best);
  useSaveBest(drill.done, drill.score, onBest);

  const reset = () => {
    setSelected([]);
    setGrade(null);
  };

  if (drill.done) {
    return (
      <Results drill="discard" results={drill.results} best={bestBefore} max={MAX_DISCARD_RUN}
        onAgain={() => { reset(); drill.restart(); }} onExit={onExit} />
    );
  }

  const { puzzle } = drill;
  const toggle = (id: string) => {
    if (grade) return;
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-2)));
  };
  const submit = () => {
    const ms = drill.elapsed();
    const g = gradeDiscard(puzzle, selected);
    const scored = discardScore(g.loss, ms);
    drill.record({ ok: g.grade === 'best', ms, loss: g.loss, points: scored.total, speed: scored.speedPoints });
    setGrade(g);
    (g.grade === 'best' || g.grade === 'good' ? sfx.right : sfx.wrong)();
  };
  const last = drill.results.at(-1);
  const bestIds = grade ? grade.best.thrown.map((c) => c.id) : [];
  const sign = puzzle.ownCrib ? '+' : '−';
  const line = (o: DiscardGrade['chosen']) => (
    <>
      <b>{o.thrown.map(cardText).join(' ')}</b>
      <span>{tr('hand')} {o.handEv.toFixed(1)} {sign} {tr('crib')} {o.cribEv.toFixed(1)} = <b>{o.value.toFixed(1)}</b></span>
    </>
  );

  return (
    <Frame drill="discard" index={drill.index} score={drill.score} bonus={DISCARD_BONUS} running={!grade}
      elapsed={drill.elapsed} onExit={onExit}>
      <section className="drill-table" aria-label={tr('The hand')}>
        <p className={`crib-banner ${puzzle.ownCrib ? 'mine' : 'theirs'}`}>
          <b>{puzzle.ownCrib ? tr('Your crib') : tr("Opponent's crib")}</b>
          <span>{puzzle.ownCrib ? tr('What you throw scores for you.') : tr('What you throw scores for them.')}</span>
        </p>
        <div className="drill-cards" key={drill.index} style={tagWords()}>
          {puzzle.hand.map((card) => {
            const mine = selected.includes(card.id);
            const best = bestIds.includes(card.id);
            // Once graded, the cards are tagged: your throw, and the best one where it differs.
            const tag = !grade ? '' : mine && best ? 'tag-both' : mine ? 'tag-yours' : best ? 'tag-best' : '';
            return (
              <CardView key={card.id} card={card} flip={false} className={tag}
                selected={!grade && mine} dimmed={grade !== null && !mine && !best}
                onClick={() => toggle(card.id)} disabled={grade !== null} />
            );
          })}
        </div>
      </section>
      <section className="drill-answer" aria-label={tr('Your throw')}>
        <div className="drill-feedback" aria-live="polite">
          {!grade && <p className="muted">{puzzle.ownCrib ? tr('Pick the two cards to throw to your crib. Faster is worth more.') : tr("Pick the two cards to throw to your opponent's crib. Faster is worth more.")}</p>}
          {grade && (
            <>
              <p className={`verdict ${grade.grade === 'best' || grade.grade === 'good' ? 'good' : 'bad'}`}>
                {trData(GRADE_TEXT[grade.grade])} <b>+{last?.points}</b>
              </p>
              <p className="split">
                <span>{tr('Throw|noun')} <b>{(last?.points ?? 0) - (last?.speed ?? 0)}</b></span>
                <span>{tr('Speed')} <b>+{last?.speed}</b> · {tr('{n} s', { n: ((last?.ms ?? 0) / 1000).toFixed(1) })}</span>
              </p>
              <dl className="throws">
                <dt>{tr('You threw')}</dt><dd>{line(grade.chosen)}</dd>
                {grade.grade !== 'best' && (
                  <>
                    <dt>{tr('Best was')}</dt><dd>{line(grade.best)}</dd>
                  </>
                )}
              </dl>
              <p className="muted small">
                {grade.grade === 'best'
                  ? tr('No throw from this hand is worth more on average.')
                  : tr('This is number {place} of the 15 possible throws. It gives up {points} points on average.', { place: grade.place, points: grade.loss.toFixed(1) })}
              </p>
            </>
          )}
        </div>
        {grade
          ? (
            <button type="button" className="btn primary" onClick={() => { reset(); drill.next(); }}>
              {drill.index + 1 >= DRILL_LENGTH ? tr('See results') : tr('Next hand')}
            </button>
          )
          : <button type="button" className="btn primary" disabled={selected.length !== 2} onClick={submit}>{tr('Throw')}</button>}
      </section>
    </Frame>
  );
}
