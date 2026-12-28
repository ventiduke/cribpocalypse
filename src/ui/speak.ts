// Fetches a language's words and puts them in use. English needs none: it is in the code.

import { Catalogue, LanguageCode, pickLanguage, setWords } from '../text';

/** Each language is a file of its own, fetched only when it is wanted. */
const FILES = import.meta.glob<Catalogue>('../../data/text/*.json', { import: 'default' });

/** The language chosen in the settings, or else the phone's own. */
export async function speak(chosen: LanguageCode | ''): Promise<void> {
  const code = chosen || pickLanguage(navigator.languages ?? [navigator.language]);
  try {
    setWords(code, code === 'en' ? {} : await FILES[`../../data/text/${code}.json`]());
    document.documentElement.lang = code;
  } catch {
    setWords('en', {}); // the file could not be fetched: English will do
    document.documentElement.lang = 'en';
  }
}
