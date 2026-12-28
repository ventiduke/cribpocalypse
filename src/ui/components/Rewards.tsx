// The track of rewards, what earns points, and the line that says what a game
// or lesson has just earned.

import { useEffect, useRef, useState } from 'react';
import { AiLevel } from '../../ai';
import { Earned, FEATS, Step, TRACK, stepsReached, towards } from '../../progress';
import { lookOf } from '../../theme';
import { sharedPicture } from '../look';
import { LEVEL_NAMES } from '../levels';
import { loadProgress, rewardText, saveProgress } from '../progress';
import { trx } from '../words';
import { AugmentPreview, ComesAt, LookPreview, Meter } from './Preview';
import { Scene } from './Scene';
import { AugmentArt } from './panels';
import { tr, trData, trLabel } from '../../text';

function RewardArt({ step }: { step: Step }) {
  const { kind, id } = step.reward;
  if (kind === 'augment') return <span className="reward-art"><AugmentArt id={id} /></span>;
  return <span className="reward-art"><Scene look={lookOf(id)} show={kind} /></span>;
}

/** A reward, seen large. */
function RewardPreview({ step, points, onClose }: { step: Step; points: number; onClose: () => void }) {
  const { kind, id } = step.reward;
  const { name, kind: what } = rewardText(step);
  const note = step.at <= points ? <p className="muted">{what} · {tr('Yours')}</p> : <><p className="muted">{what}</p><ComesAt step={step} points={points} /></>;
  if (kind === 'augment') return <AugmentPreview id={id} onClose={onClose}>{note}</AugmentPreview>;
  return <LookPreview look={lookOf(id)} show={kind} name={name} onClose={onClose}>{note}</LookPreview>;
}

const Pin = ({ name }: { name: 'star' | 'lock' | 'chest' }) => <img className="pin" src={sharedPicture(name)} alt="" />;

/** Points and new rewards, on the game over screen and at the end of a lesson. */
export function EarnedLine({ earned }: { earned: Earned }) {
  return (
    <div className="earned" role="status">
      <p>
        <Pin name="star" /><b>+{earned.points}</b>
        <span>{earned.lines.map((line) => `${trLabel(line.text)} ${line.points}`).join(' · ')}</span>
      </p>
      {earned.steps.length + earned.levels.length > 0 && (
        <ul>
          {earned.levels.map((level) => <li key={level}><Pin name="star" /><span><small>{tr('New difficulty level')}</small><b>{trData(LEVEL_NAMES[level as AiLevel])}</b></span></li>)}
          {earned.steps.map((step) => {
            const { name, kind } = rewardText(step);
            return <li key={step.number}><RewardArt step={step} /><span><small>{tr('New: {kind}', { kind })}</small><b>{name}</b></span></li>;
          })}
        </ul>
      )}
    </div>
  );
}

/** The way to the rewards, on the title screen: the step being worked towards, and how near it is. */
export function RewardsButton({ onClick }: { onClick: () => void }) {
  // Read each time: the testing tools change it while this is on screen.
  const { points, seen } = loadProgress();
  const next = towards(points);
  const fresh = stepsReached(points) - seen;
  return (
    <button type="button" className="rewards-button" onClick={onClick}>
      <Pin name={fresh > 0 ? 'chest' : 'star'} />
      <span>
        <b>{fresh > 0 ? tr('{n} new', { n: fresh }) : tr('Rewards')}</b>
        <Meter done={next?.done ?? 1} of={next?.of ?? 1} />
      </span>
    </button>
  );
}

export function Rewards({ openAll, onExit }: { openAll: boolean; onExit: () => void }) {
  const [progress] = useState(loadProgress);
  const { points, feats } = progress;
  const reached = stepsReached(points);
  const next = towards(points);
  // Looking at them is what makes them no longer new.
  useEffect(() => { if (progress.seen < reached) saveProgress({ ...progress, seen: reached }); }, [progress, reached]);
  const [closer, setCloser] = useState<Step | null>(null);
  const row = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = row.current;
    const at = list?.children[Math.max(0, reached - 1)] as HTMLElement | undefined;
    if (list && at) list.scrollLeft = at.offsetLeft - list.offsetLeft - 12;
  }, [reached]);
  return (
    <main className="home decks rewards">
      <header className="decks-head">
        <button type="button" data-back="" className="btn" onClick={onExit}>{tr('‹ Done')}</button>
        <p className="rewards-points"><Pin name="star" />{trx('{n} points', { n: <b>{points}</b> })}</p>
        <Meter done={next?.done ?? 1} of={next?.of ?? 1} />
      </header>
      <div className="decks-body">
        {openAll && <p className="muted small">{tr('Everything is unlocked on this device for testing. Turn that off in Settings to earn rewards like a new player.')}</p>}
        <ol className="track" ref={row} aria-label={tr('The track')}>
          {TRACK.map((step) => {
            const { name, kind } = rewardText(step);
            const mine = step.number <= reached;
            return (
              <li key={step.number} className={mine ? 'mine' : step === next?.step ? 'next' : ''}>
                <button type="button" onClick={() => setCloser(step)}>
                  <small>{step.number} · {kind}</small>
                  <RewardArt step={step} />
                  <b>{name}</b>
                {mine ? <em aria-label={tr('Yours')}>✓</em> : <span className="track-at">{tr('{n} points', { n: step.at })}</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <section aria-label={tr('First times')}>
          <h2 className="field-label">{tr('First times')} <span>· {tr('Each feat can be completed once for progress. Every finished game earns progress too, and a win earns more.')}</span></h2>
          <ul className="feats">
            {FEATS.map((feat) => {
              const did = feats.includes(feat.id);
              return <li key={feat.id} className={did ? 'mine' : ''}><b>{trData(feat.name)}</b><span>{trData(feat.text)}</span><em>{did ? '✓' : `+${feat.points}`}</em></li>;
            })}
          </ul>
        </section>
      </div>
      {closer && <RewardPreview step={closer} points={points} onClose={() => setCloser(null)} />}
    </main>
  );
}
