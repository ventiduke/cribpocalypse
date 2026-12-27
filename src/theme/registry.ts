// The themes that ship with the game: every file in data/themes. To add one,
// add a file there; nothing here needs to change.

import { BoardShape } from './boards';
import { buildThemes } from './validate';

const files = import.meta.glob('../../data/themes/*.json', { eager: true, import: 'default' });

/** The theme every slot falls back to. It must fill all five. */
export const DEFAULT_THEME = 'classic';

export const THEMES = buildThemes(
  Object.keys(files).sort((a, b) => Number(b.endsWith(`/${DEFAULT_THEME}.json`)) - Number(a.endsWith(`/${DEFAULT_THEME}.json`)) || a.localeCompare(b))
    .map((path) => files[path]),
);

const boards = import.meta.glob('../../data/boards/*.json', { eager: true, import: 'default' });

/** The board shapes a theme can name: every file in data/boards. The tests check each one. */
export const BOARDS = new Map(Object.values(boards).map((shape) => [(shape as BoardShape).id, shape as BoardShape]));
