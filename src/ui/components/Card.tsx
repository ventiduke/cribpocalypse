import { CSSProperties } from 'react';
import { Card, SUIT_NAMES, SUIT_SYMBOLS, isRed, rankLabel, rankName } from '../../engine/cards';
import { cssUrl, useArt } from '../look';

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
  const classes = [
    'card',
    faceDown ? 'back' : isRed(card) ? 'red' : 'black',
    picture && 'has-art',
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
      {!picture && <span className="pip">{suit}</span>}
    </>
  );
  const label = faceDown ? 'Face-down card' : `${rankName(card.rank)} of ${SUIT_NAMES[card.suit]}`;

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
