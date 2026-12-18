import { CSSProperties } from 'react';
import { Card, SUIT_NAMES, SUIT_SYMBOLS, isRed, rankLabel, rankName } from '../../engine/cards';

interface Props {
  card: Card;
  faceDown?: boolean;
  /** Track this card for travel animation. Off for a second copy of a card already on screen. */
  flip?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  highlight?: boolean;
  /** Points this card would score if played; shows a badge and a wiggle. */
  hint?: number;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

export function CardView({
  card, faceDown, flip = true, selected, dimmed, highlight, hint, onClick, disabled, className, style,
}: Props) {
  const classes = [
    'card',
    faceDown ? 'back' : isRed(card) ? 'red' : 'black',
    selected && 'selected',
    dimmed && 'dimmed',
    highlight && 'highlight',
    hint ? 'would-score' : '',
    onClick && !disabled && 'tappable',
  ].filter(Boolean).join(' ');

  const face = faceDown ? null : (
    <>
      <span className="idx"><b>{rankLabel(card.rank)}</b><i>{SUIT_SYMBOLS[card.suit]}</i></span>
      <span className="pip">{SUIT_SYMBOLS[card.suit]}</span>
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
      {hint ? <span className="hint">+{hint}</span> : null}
    </div>
  );
}
