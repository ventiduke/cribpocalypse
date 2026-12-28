// Text with parts of its own look inside it, such as a bold name.

import { Fragment, ReactNode } from 'react';
import { wordsFor } from '../text';

/** Like tr, but a gap can hold something drawn: trx('Trying on {name}', { name: <b>…</b> }). */
export function trx(english: string, parts: Record<string, ReactNode>): ReactNode {
  return wordsFor(english).split(/\{(\w+)\}/).map((bit, i) => <Fragment key={i}>{i % 2 ? parts[bit] : bit}</Fragment>);
}
