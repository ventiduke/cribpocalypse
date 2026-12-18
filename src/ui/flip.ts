// Makes cards travel when they change place (hand to pile, pile to crib, deck
// to hand) instead of jumping. Any element with a data-flip id is tracked: when
// its layout position changes between renders it animates from the old spot.
// An element seen for the first time flies in from the [data-flip-origin]
// element (the deck).

import { RefObject, useLayoutEffect, useRef } from 'react';

interface Box { x: number; y: number; w: number }

// Layout position from the offset chain. Unlike getBoundingClientRect this
// ignores transforms, so a card that is already mid-flight measures correctly.
function layoutBox(node: HTMLElement): Box {
  let x = 0;
  let y = 0;
  for (let el: HTMLElement | null = node; el; el = el.offsetParent as HTMLElement | null) {
    x += el.offsetLeft;
    y += el.offsetTop;
  }
  // Measure the card itself: a squeezed slot can be narrower than its card.
  const card = node.firstElementChild as HTMLElement | null;
  return { x, y, w: card?.offsetWidth || node.offsetWidth };
}

export function useFlip(root: RefObject<HTMLElement | null>, resetKey: unknown, duration: number): void {
  const boxes = useRef(new Map<string, Box>());
  const firstRun = useRef(true);
  const lastKey = useRef(resetKey);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (lastKey.current !== resetKey) {
      boxes.current.clear();
      lastKey.current = resetKey;
    }
    const originNode = el.querySelector<HTMLElement>('[data-flip-origin]');
    const origin = originNode ? layoutBox(originNode) : null;
    let fresh = 0;

    el.querySelectorAll<HTMLElement>('[data-flip]').forEach((node) => {
      const id = node.dataset.flip!;
      const now = layoutBox(node);
      const before = boxes.current.get(id);
      boxes.current.set(id, now);
      if (firstRun.current || duration <= 0 || typeof node.animate !== 'function') return;
      const from = before ?? origin;
      if (!from || now.w === 0) return;
      const dx = from.x + from.w / 2 - (now.x + now.w / 2);
      const dy = from.y - now.y + ((from.w - now.w) * 1.4) / 2;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      const scale = from.w / now.w;
      node.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, zIndex: 40 },
          { transform: 'none', zIndex: 40 },
        ],
        {
          duration,
          delay: before ? 0 : fresh++ * 60,
          easing: 'cubic-bezier(.2,.75,.25,1)',
          fill: 'backwards',
        },
      );
    });
    firstRun.current = false;
  });
}
