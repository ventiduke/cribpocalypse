import { CSSProperties } from 'react';
import { Card, SUIT_NAMES, SUIT_SYMBOLS, isRed, rankLabel, rankName } from '../../engine/cards';
import { cssUrl, useArt } from '../look';
import { tr, trData } from '../../text';

/** Where the symbols go on a number card, across and down, in hundredths. They keep clear of the corner. */
const [L, M, R] = [45, 64, 83];
const pair = (...rows: number[]): [number, number][] => rows.flatMap((y) => [[L, y], [R, y]] as [number, number][]);
const middle = (...rows: number[]): [number, number][] => rows.map((y) => [M, y]);
const PIPS: Record<number, [number, number][]> = {
  2: middle(20, 80), 3: middle(20, 50, 80), 4: pair(20, 80), 5: [...pair(20, 80), ...middle(50)],
  6: pair(20, 50, 80), 7: [...pair(20, 50, 80), ...middle(35)], 8: [...pair(20, 50, 80), ...middle(35, 65)],
  9: [...pair(16, 39, 61, 84), ...middle(50)], 10: [...pair(16, 39, 61, 84), ...middle(27.5, 72.5)],
};

interface Props {
  card: Card;
  faceDown?: boolean;
  /** Track this card for travel animation. Off for a second copy of a card already on screen. */
  flip?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  highlight?: boolean;
  /** Shake the card, to draw the eye to it. */
  wiggle?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

export function CardView({
  card, faceDown, flip = true, selected, dimmed, highlight, wiggle, onClick, disabled, className, style,
}: Props) {
  const art = useArt();
  // A theme may supply a picture for this card's face and a shape for its suit; without them both are drawn as text.
  const picture = faceDown ? undefined : art.faces[card.id];
  const shape = art.suits[card.suit];
  const suit = shape
    ? <i className="suit-art" style={{ WebkitMaskImage: cssUrl(shape), maskImage: cssUrl(shape) }} />
    : <i>{SUIT_SYMBOLS[card.suit]}</i>;
  const pips = PIPS[card.rank];
  const classes = [
    'card',
    faceDown ? 'back' : isRed(card) ? 'red' : 'black',
    picture && 'has-art',
    !picture && !faceDown && pips && 'number',
    selected && 'selected',
    dimmed && 'dimmed',
    highlight && 'highlight',
    wiggle && 'would-score',
    onClick && !disabled && 'tappable',
  ].filter(Boolean).join(' ');

  const face = faceDown ? null : (
    <>
      {picture && <span className="face-art" style={{ backgroundImage: cssUrl(picture) }} />}
      <span className="idx"><b>{rankLabel(card.rank)}</b>{suit}</span>
      {!picture && <span className={`pip ${pips ? 'lone' : ''}`}>{suit}</span>}
      {!picture && pips?.map(([x, y]) => (
        <span key={`${x},${y}`} className={`spot ${y > 50 ? 'down' : ''}`} style={{ left: `${x}%`, top: `${y}%` }}>{suit}</span>
      ))}
    </>
  );
  const label = faceDown ? tr('Face-down card') : tr('{rank} of {suit}', { rank: trData(rankName(card.rank)), suit: trData(SUIT_NAMES[card.suit]) });

  return (
    <div className={`card-slot ${className ?? ''}`} data-flip={flip ? card.id : undefined} style={style}>
      {onClick ? (
        <button type="button" className={classes} onClick={onClick} disabled={disabled} aria-label={label} aria-pressed={selected}>
          {face}
        </button>
      ) : (
        <div className={classes} role="img" aria-label={label}>{face}</div>
      )}
    </div>
  );
}
