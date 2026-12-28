// The testers' answers: kept on the device while they play, and sent as one
// playtest note. The questions are in data/testers.json.

import data from '../../data/testers.json';
import { FEEDBACK_LIMITS } from '../cloud';

export interface Question { id: string; ask: string; answers?: string[] }
export const QUESTIONS: Question[] = data.questions;
export type Answers = Record<string, string>;

const written = QUESTIONS.filter((q) => !q.answers).length;
/** Letters allowed in a written answer, so that all of them together fit in one note. */
export const ANSWER_LIMIT = Math.floor((FEEDBACK_LIMITS.text - 600) / written);

/** The note: one line for each question answered. */
export const surveyText = (answers: Answers): string => QUESTIONS.filter((q) => answers[q.id]?.trim()).map((q) => `${q.id}: ${answers[q.id].trim()}`).join('\n');

const KEY = 'cribpocalypse:survey:v1';

export function loadAnswers(): Answers {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return Object.fromEntries(Object.entries(saved ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return {};
  }
}

export function saveAnswers(answers: Answers): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(answers));
  } catch { /* They are still on the screen, and can be sent. */ }
}
