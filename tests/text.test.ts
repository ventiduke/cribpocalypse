import { afterEach, describe, expect, test } from 'vitest';
import { fullDeck } from '../src/engine/cards';
import { scoreCards } from '../src/engine/scoring';
import { nextMatchAuto, pendingInMatch } from '../src/augments';
import { matchOf, newSession, reduceSession } from '../src/ui/session';
import { LABELS, pickLanguage, setWords, tr, trLabel, trn } from '../src/text';
import { OTHERS, catalogue, collect, fault, scan } from '../scripts/text';

const { all, loose } = collect();
afterEach(() => setWords('en', {}));

describe('translations', () => {
  test('everything a player reads can be translated', () => {
    expect(all.size).toBeGreaterThan(800);
    expect(loose, 'put these through tr(): see docs/translating.md').toEqual([]);
  });
  test.each(OTHERS)('%s has every piece of text, with its gaps', (code) => {
    const has = catalogue(code);
    const faults = [...all].map(([english, entry]) => [fault(code, english, entry, has[english]), english]).filter(([what]) => what);
    expect(faults, `run: npm run text -- todo ${code}`).toEqual([]);
    expect(Object.keys(has).filter((english) => !all.has(english)), 'no longer used').toEqual([]);
  });
  test('text that is not put through tr() is noticed', () => {
    const find = (code: string) => scan('x.tsx', `const X = () => ${code};`).loose.length;
    expect(find('<p>Hello there</p>')).toBe(1);
    expect(find('<p aria-label="Your hand">{tr(\'Hello\')}</p>')).toBe(1);
    expect(find('<p>{n > 1 ? "Some cards" : null}</p>')).toBe(1);
    expect(find('<p>{`Round ${n} of the game`}</p>')).toBe(1);
    expect(find('<b className={on ? "here" : "away"}>{on ? "here" : "away"}</b>')).toBe(2);
    expect(find('names.join(" and ")')).toBe(1);
    expect(find('tr(`Round ${n} of the game`)')).toBeGreaterThan(0);
    expect(find('<p className="big card">{trn(n, "{n} card", "{n} cards")}</p>')).toBe(0);
  });
});

describe('the writing rules, docs/writing.md', () => {
  const said = [...all].flatMap(([english, entry]) => [english, entry.one ?? '']).map((text) => text.split('|')[0].replace(/\{\w+\}/g, ''));
  test('the words the designer chose are the ones used', () => {
    // "Starter" is taught once, in the lesson about the cut.
    expect(said.filter((text) => /\bstarters?\b/i.test(text) && !text.includes('"starter" or "top card"'))).toEqual([]);
    expect(said.filter((text) => /\b(pack|pays?|paid|neighbour|favour|colour|centre)\b/i.test(text))).toEqual([]);
  });
  test('what augments, lessons and feats say ends as a sentence does', () => {
    const sentences = [...all].filter(([, entry]) => /^(rules text|said when|how to do|lesson)/.test(entry.where) && !entry.where.endsWith('button'));
    expect(sentences.map(([text]) => text).filter((text) => / .* /.test(text) && !/[.!?]$/.test(text) && text !== 'A short game')).toEqual([]);
  });
});

describe('a whole game', () => {
  test('says nothing in English when another language is on', () => {
    // A made-up language: every piece of text becomes a mark and its gaps. What is still letters was never translated.
    const blank = (english: string) => `◆${(english.split('|')[0].match(/\{\w+\}/g) ?? []).join('◆')}`;
    setWords('de', Object.fromEntries([...all].map(([english, entry]) =>
      [english, entry.one === undefined ? blank(english) : { one: blank(entry.one), other: blank(english) }])));
    const left = new Set<string>();
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      let s = newSession(seed, true);
      for (let guard = 0; s.game.phase !== 'gameOver' || s.counting; guard++) {
        if (guard > 20000) throw new Error('the game did not finish');
        const auto = s.counting ? null : nextMatchAuto(matchOf(s));
        s = reduceSession(s, s.counting ? { type: s.counting.revealed ? 'ackCount' : 'revealCount' }
          : auto ? { type: 'engine', action: auto } : { type: 'ai', player: pendingInMatch(matchOf(s))[0], level: 'easy' });
        for (const said of s.callouts) if (said && /[a-z]{2}/i.test(said.text)) left.add(said.text);
      }
      for (const line of s.log) {
        kinds.add(line.kind);
        for (const text of [line.text, ...(line.detail ?? [])]) if (/[a-z]{2}/i.test(text)) left.add(text);
      }
    }
    expect(kinds.size).toBeGreaterThan(3);
    expect([...left]).toEqual([]);
  });
});

describe('words', () => {
  test('gaps are filled, and a note after a bar is not shown', () => {
    expect(tr('Drew {name}', { name: 'Recut' })).toBe('Drew Recut');
    expect(tr('Deck|the pack of cards on the table')).toBe('Deck');
  });
  test('a number picks its form', () => {
    expect(trn(1, '{n} card', '{n} cards')).toBe('1 card');
    setWords('ru', { '{n} cards': { one: '{n} карта', few: '{n} карты', many: '{n} карт', other: '{n} карты' } });
    expect([1, 3, 5, 21].map((n) => trn(n, '{n} card', '{n} cards'))).toEqual(['1 карта', '3 карты', '5 карт', '21 карта']);
  });
  test('the phone\'s language is used if the game has it', () => {
    expect(pickLanguage(['nl-NL', 'fr-CA', 'en'])).toBe('fr');
    expect(pickLanguage(['pt-PT'])).toBe('pt-BR');
    expect(pickLanguage(['zh-CN'])).toBe('zh-Hans');
    expect(pickLanguage(['nl'])).toBe('en');
  });
  test('every label the scoring gives is known', () => {
    const known = LABELS.map((label) => new RegExp(`^${label.replace(/\{\w+\}/g, '.+')}$`));
    const deck = fullDeck();
    let at = 7;
    const labels = new Set<string>();
    for (let i = 0; i < 6000; i++) {
      const cards = [...deck];
      const hand = Array.from({ length: 6 }, () => { at = (at * 48271) % 2147483647; return cards.splice(at % cards.length, 1)[0]; });
      // Two starters at most, so six cards.
      for (const item of scoreCards(hand.slice(0, 4), hand.slice(4)).items) labels.add(item.label);
    }
    // Every way six cards from a few ranks can repeat inside a run.
    for (const repeats of [[1, 1, 4], [1, 2, 3], [2, 2, 2], [1, 1, 2, 2], [1, 1, 1, 3], [1, 1, 1, 1, 2], [1, 1, 1, 1, 1, 1]]) {
      const hand = repeats.flatMap((n, i) => deck.filter((card) => card.rank === i + 3).slice(0, n));
      for (const item of scoreCards(hand.slice(0, 4), hand.slice(4)).items) labels.add(item.label);
    }
    expect(labels.size).toBeGreaterThan(20);
    expect([...labels].filter((label) => !known.some((k) => k.test(label)))).toEqual([]);
  });
  test('a label with a name in it is translated inside and out', () => {
    setWords('de', { 'Flush With': 'x', '{name}: flush of {n}': '{name}: Flush mit {n}', 'Flush with Points': 'Punktflush', 'Run of {n}': '{n}er-Folge' });
    expect(trLabel('Flush with Points: flush of 4')).toBe('Punktflush: Flush mit 4');
    expect(trLabel('Run of 4')).toBe('4er-Folge');
  });
});
