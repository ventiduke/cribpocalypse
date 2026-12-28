// The testers' guide: what the game is, how to install it, what to try and
// what we want to know. Its words are in data/testers.json, in English only,
// like the testing tools. It goes when they do: see testing.ts.

import { useEffect, useRef, useState } from 'react';
import data from '../../../data/testers.json';
import { sendFeedback } from '../../cloud';
import { Settings, loadNoteName } from '../storage';
import { ANSWER_LIMIT, QUESTIONS, loadAnswers, saveAnswers, surveyText } from '../survey';
import { TESTING } from '../testing';
import { feedbackContext } from './Feedback';
import { InstallButton } from './Install';

/** Places the guide can take a tester to. */
export type GuideGo = keyof typeof data.go;

interface Part { heading?: string; text?: string; list?: string[][]; steps?: string[]; go?: string; questions?: boolean }
const SECTIONS = data.sections as { name: string; title: string; parts: Part[] }[];

/** The way in, on the title screen. Nothing at all when testing is over. */
export function GuideLink({ onClick }: { onClick: () => void }) {
  return TESTING ? <button type="button" className="guide-link" onClick={onClick}>Testers start here</button> : null;
}

/** Where the reader was, so that coming back from trying something does not lose the place. */
let place = 0;

export function Guide({ settings, onGo, onExit }: { settings: Settings; onGo: (where: GuideGo) => void; onExit: () => void }) {
  const page = useRef<HTMLDivElement>(null);
  const [here, setHere] = useState(0);
  const look = () => {
    const box = page.current;
    if (!box) return;
    place = box.scrollTop;
    const tops = [...box.querySelectorAll('section')].map((s) => s.offsetTop - box.offsetTop);
    // At the very end the last one is meant, even if it is too short to reach the top.
    const end = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    setHere(end ? tops.length - 1 : Math.max(0, tops.filter((top) => top <= box.scrollTop + 60).length - 1));
  };
  useEffect(() => { if (page.current) page.current.scrollTop = place; look(); }, []);
  const show = (i: number) => {
    const box = page.current;
    const section = box?.querySelectorAll('section')[i];
    if (box && section) box.scrollTop = section.offsetTop - box.offsetTop;
  };
  return (
    <main className="home guide">
      <nav aria-label="Parts of the guide">
        <button type="button" data-back="" className="btn" onClick={onExit}>‹ Title screen</button>
        {SECTIONS.map(({ name }, i) => <button key={name} type="button" className="guide-part" aria-current={i === here} onClick={() => show(i)}>{name}</button>)}
      </nav>
      <div className="guide-page" ref={page} onScroll={look} tabIndex={-1}>
        {SECTIONS.map(({ name, title, parts }, i) => (
          <section key={name}>
            {i === 0 ? <h1>{title}</h1> : <h2>{title}</h2>}
            {parts.map((part, at) => (
              <div key={at} className={part.heading && part.go ? 'guide-try' : undefined}>
                {part.heading && <h3>{part.heading}</h3>}
                {part.text && <p>{part.text}</p>}
                {part.steps && <ol>{part.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
                {part.list && <dl>{part.list.map(([what, about]) => <div key={what}><dt>{what}</dt><dd>{about}</dd></div>)}</dl>}
                {part.go && <button type="button" className="btn" onClick={() => onGo(part.go as GuideGo)}>{data.go[part.go as GuideGo]}</button>}
                {part.questions && <Survey settings={settings} />}
              </div>
            ))}
            {name === 'How to install' && <InstallButton />}
          </section>
        ))}
      </div>
    </main>
  );
}

function Survey({ settings }: { settings: Settings }) {
  const [answers, setAnswers] = useState(loadAnswers);
  const [name, setName] = useState(loadNoteName);
  const [state, setState] = useState<'writing' | 'sending' | 'sent' | 'saved'>('writing');
  const answer = (id: string, text: string) => {
    const next = { ...answers, [id]: text };
    setAnswers(next);
    saveAnswers(next);
    setState('writing');
  };
  const text = surveyText(answers);
  const send = async () => {
    setState('sending');
    const note = { kind: 'other', text, name, writtenAt: Date.now(), ...feedbackContext('survey', null, settings) } as const;
    setState(await sendFeedback(note).catch(() => 'saved' as const));
  };
  return (
    <div className="survey">
      {QUESTIONS.map(({ id, ask, answers: choices }) => (
        <div key={id} className="survey-ask">
          <p id={`ask-${id}`}>{ask}</p>
          {choices ? (
            <div className="segmented" role="radiogroup" aria-labelledby={`ask-${id}`}>
              {choices.map((choice) => (
                <button key={choice} type="button" role="radio" aria-checked={answers[id] === choice} className={answers[id] === choice ? 'on' : ''}
                  onClick={() => answer(id, choice)}>{choice}</button>
              ))}
            </div>
          ) : <textarea className="note" rows={3} maxLength={ANSWER_LIMIT} aria-labelledby={`ask-${id}`} value={answers[id] ?? ''} onChange={(e) => answer(id, e.target.value)} />}
        </div>
      ))}
      <div className="survey-ask">
        <p id="ask-name">What is your name? You can leave this empty.</p>
        <input className="note-name" type="text" maxLength={40} aria-labelledby="ask-name" autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <button type="button" className="btn primary" disabled={!text || state !== 'writing'} onClick={send}>{state === 'sending' ? 'Sending…' : state === 'writing' ? 'Send my answers' : 'Sent'}</button>
      <p className="muted small" role="status">
        {state === 'sent' ? 'Thank you! Your answers have been sent. You can change them and send them again.'
          : state === 'saved' ? 'Thank you! Your answers could not be sent just now. They will go the next time the game opens with a connection.'
          : text ? 'Your screen size, your browser and your game settings are sent with your answers.' : 'Answer at least one question, and then you can send your answers.'}
      </p>
    </div>
  );
}
