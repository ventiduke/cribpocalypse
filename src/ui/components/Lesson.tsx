// A lesson: the real table, with someone saying what to do. What happens is in
// data/lessons.json and src/ui/lessons.ts.

import { useEffect, useMemo, useReducer, useState } from 'react';
import { LESSONS, holding, progressOf, reduceLesson, sayOf, startLesson, stepOf } from '../lessons';
import { sfx } from '../sound';
import { Earned } from '../../progress';
import { payLesson } from '../progress';
import { Settings, randomSeed, saveLearned } from '../storage';
import { Coach, GameScreen } from './GameScreen';
import { EarnedLine } from './Rewards';
import { Sheet } from './panels';
import { tr, trData } from '../../text';

interface Props {
  id: string;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  /** Goes on to another lesson. */
  onLesson: (id: string) => void;
  onExit: () => void;
}

export function Lesson({ id, settings, onSettings, onLesson, onExit }: Props) {
  const [state, dispatch] = useReducer(reduceLesson, id, (lesson) => startLesson(lesson, randomSeed()));
  const { lesson, session, wrong, done } = state;
  const step = stepOf(state);
  const at = LESSONS.indexOf(lesson);
  const following = LESSONS[at + 1];

  const [earned, setEarned] = useState<Earned | null>(null);
  useEffect(() => {
    if (!done) return;
    saveLearned(lesson.id);
    const paid = payLesson(lesson.id, tr('Lesson done'));
    if (paid) setEarned(paid);
    sfx.win();
  }, [done, lesson]);
  useEffect(() => { if (wrong > 0) sfx.wrong(); }, [wrong]);
  // Lets automated browser tests read the lesson.
  useEffect(() => { (window as unknown as { __lesson?: unknown }).__lesson = state; }, [state]);

  const coach = useMemo<Coach>(() => ({
    say: trData(sayOf(state)),
    hint: wrong > 0,
    title: tr('Lesson {n}: {name}', { n: at + 1, name: trData(lesson.name) }),
    progress: progressOf(state),
    hold: holding(state),
    buttons: done ? [] : step.guess ? step.guess.map((value) => ({ label: String(value), onClick: () => dispatch({ type: 'guess', value }) }))
      : step.next ? [{ label: trData(step.next), onClick: () => dispatch({ type: 'next' }) }] : [],
    find: !done && step.find ? step.cards ?? 2 : 0,
    onFind: (cards) => dispatch({ type: 'find', cards }),
  }), [state, wrong, done, step, at, lesson]);

  return (
    <>
      <GameScreen coach={coach} session={session} settings={settings} dispatch={dispatch}
        onSettings={onSettings} onNewGame={onExit} onHome={onExit} />
      {done && (
        <Sheet label={tr('Lesson done')} className="lesson-done">
          <h2>{tr('{name}: done', { name: trData(lesson.name) })}</h2>
          <p>{trData(lesson.done)}</p>
          {earned && <EarnedLine earned={earned} />}
          <div className="row">
            <button type="button" data-back="" className="btn" onClick={onExit}>{tr('Title screen')}</button>
            {following && <button type="button" className="btn primary" onClick={() => onLesson(following.id)}>{tr('Next: {name}', { name: trData(following.name) })}</button>}
          </div>
        </Sheet>
      )}
    </>
  );
}
