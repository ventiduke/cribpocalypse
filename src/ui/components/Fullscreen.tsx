import { useEffect, useState } from 'react';
import { inApp } from '../native';

type Doc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type Root = HTMLElement & { webkitRequestFullscreen?: () => void };

const current = () => document.fullscreenElement ?? (document as Doc).webkitFullscreenElement ?? null;

/** True where the browser lets a page fill the screen. An iPhone does not, and the app always does. */
export function canFullscreen(): boolean {
  if (inApp()) return false;
  const root = document.documentElement as Root;
  return Boolean(root.requestFullscreen ?? root.webkitRequestFullscreen);
}

/** Fills the screen with the game, or leaves full screen. Renders nothing where the browser cannot. */
export function FullscreenButton({ className = '' }: { className?: string }) {
  const [on, setOn] = useState(() => current() !== null);

  useEffect(() => {
    const sync = () => setOn(current() !== null);
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);

  if (!canFullscreen()) return null;

  const toggle = () => {
    const root = document.documentElement as Root;
    const doc = document as Doc;
    try {
      if (current()) void (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc);
      else if (root.requestFullscreen) void root.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
      else root.webkitRequestFullscreen?.();
    } catch {
      // A browser that refuses is not worth an error: the game plays the same in a window.
    }
  };

  return (
    <button type="button" className={`icon-btn fullscreen-btn ${className}`} onClick={toggle}
      aria-label={on ? 'Leave full screen' : 'Full screen'} title={on ? 'Leave full screen' : 'Full screen'}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {on
          ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
          : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
      </svg>
    </button>
  );
}
