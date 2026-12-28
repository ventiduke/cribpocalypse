// Which build of the game this is: the hash in the main script's file name,
// which changes whenever the code does. "dev" when not built.

export const BUILD = import.meta.url.match(/index-([\w-]+)\.js/)?.[1] ?? 'dev';

/** Written in by the build: see vite.config.ts. */
declare const __RULES__: string | undefined;

/** The rules this build plays by, as a short name from scripts/rules.ts. Phones share a table when theirs is the same. */
export const RULES = typeof __RULES__ === 'string' ? __RULES__ : 'dev';
