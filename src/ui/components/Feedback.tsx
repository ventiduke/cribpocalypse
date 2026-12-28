import { useEffect, useRef, useState } from 'react';
import { FEEDBACK_LIMITS, FeedbackInput, FeedbackKind, sendFeedback } from '../../cloud';
import { BUILD } from '../build';
import { Session } from '../session';
import { Settings, loadNoteName, saveNoteName } from '../storage';
import { Sheet } from './panels';
import { msg, tr, trData } from '../../text';

const KINDS: readonly (readonly [FeedbackKind, string])[] = [
  ['bug', msg('Bug')], ['idea', msg('Idea')], ['balance', msg('Balance')], ['other', msg('Other')],
];

/** What goes with a note so it can be acted on: where the player was and what the game looked like. */
export function feedbackContext(
  where: string, session: Session | null, settings: Settings,
): Pick<FeedbackInput, 'build' | 'where' | 'seed' | 'round' | 'scores' | 'screen' | 'agent' | 'details'> {
  const inGame = session !== null && where.startsWith('game');
  const game = inGame ? session.game : null;
  const base = {
    level: settings.level, speed: settings.speed, augments: settings.augments,
    ...(game && session ? {
      dealer: game.dealer === session.me ? 'you' : 'opponent',
      held: session.aug.hands[session.me].map((held) => held.id),
      opponentHolds: session.aug.hands.filter((_h, seat) => seat !== session.me).map((hand) => hand.length),
      active: session.aug.active.map((effect) => `${effect.id}:${effect.player === session.me ? 'you' : 'opponent'}`),
    } : {}),
  };
  // The latest log lines, as many as fit.
  let log = game && session ? session.log.slice(-14).map((entry) => entry.text) : [];
  let details = JSON.stringify({ ...base, log });
  while (details.length > FEEDBACK_LIMITS.details && log.length > 0) {
    log = log.slice(1);
    details = JSON.stringify({ ...base, log });
  }
  return {
    build: BUILD,
    where: game ? `${where}:${game.phase}` : where,
    seed: game ? game.config.seed : 0,
    round: game ? game.round : 0,
    scores: game ? game.scores.join('-') : '',
    screen: `${window.innerWidth}x${window.innerHeight}`,
    agent: navigator.userAgent,
    details,
  };
}

/** A sheet for writing a playtest note. */
export function FeedbackSheet({ where, session, settings, onClose }: {
  where: string; session: Session | null; settings: Settings; onClose: () => void;
}) {
  const [kind, setKind] = useState<FeedbackKind>('idea');
  const [text, setText] = useState('');
  const [name, setName] = useState(loadNoteName);
  const [state, setState] = useState<'writing' | 'sending' | 'sent' | 'saved'>('writing');
  const box = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { box.current?.focus(); }, []);

  const send = async () => {
    if (!text.trim() || state !== 'writing') return;
    setState('sending');
    saveNoteName(name);
    const input: FeedbackInput = {
      kind, text, name, writtenAt: Date.now(), ...feedbackContext(where, session, settings),
    };
    const result = await sendFeedback(input).catch(() => 'saved' as const);
    if (alive.current) setState(result);
  };

  if (state === 'sent' || state === 'saved') {
    return (
      <Sheet label={tr('Feedback')} className="feedback" onClose={onClose}>
        <h2>{state === 'sent' ? tr('Thank you!') : tr('Saved for later')}</h2>
        <p className="muted">
          {state === 'sent'
            ? tr('Your note has been sent.')
            : tr('Your note could not be sent just now. It is saved on this device and will go the next time the game opens with a connection.')}
        </p>
        <div className="row">
          <button type="button" className="btn primary" onClick={onClose}>{tr('Close')}</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet label={tr('Feedback')} className="feedback form" onClose={state === 'sending' ? undefined : onClose}>
      <h2>{tr('Send feedback')}</h2>
      <div className="segmented" role="radiogroup" aria-label={tr('Kind of note')}>
        {KINDS.map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={value === kind}
            className={value === kind ? 'on' : ''} onClick={() => setKind(value)}>{trData(label)}</button>
        ))}
      </div>
      <textarea ref={box} className="note" rows={5} maxLength={FEEDBACK_LIMITS.text} value={text}
        aria-label={tr('Your note')} placeholder={tr('What happened, or what would make it better?')}
        onChange={(e) => setText(e.target.value)} />
      <input className="note-name" type="text" maxLength={FEEDBACK_LIMITS.name} value={name}
        aria-label={tr('Your name')} placeholder={tr('Your name (optional)')} autoComplete="nickname"
        onChange={(e) => setName(e.target.value)} />
      <p className="muted small">
        {tr('Your note also sends where you are in the game, the seed, the scores, the latest log lines, your augments, your screen size and your browser.')}
      </p>
      <div className="row">
        <button type="button" className="btn" onClick={onClose} disabled={state === 'sending'}>{tr('Cancel')}</button>
        <button type="button" className="btn primary" onClick={send} disabled={!text.trim() || state === 'sending'}>
          {state === 'sending' ? tr('Sending…') : tr('Send')}
        </button>
      </div>
    </Sheet>
  );
}
