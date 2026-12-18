// Which build of the game this is: the hash in the main script's file name,
// which changes whenever the code does. "dev" when not built.

export const BUILD = import.meta.url.match(/index-([\w-]+)\.js/)?.[1] ?? 'dev';
