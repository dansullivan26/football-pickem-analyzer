import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { BowlRankMove } from './bowlRankMoves.ts'

export default function BowlRankMovesModal({
  moves,
  onDismiss,
}: {
  moves: BowlRankMove[]
  onDismiss: () => void
}) {
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onDismiss()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onDismiss])

  return createPortal(
    <div className="suggested-card-overlay heads-up-overlay" onClick={onDismiss}>
      <div
        ref={dialogRef}
        className="suggested-card heads-up-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bowl-rank-moves-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="suggested-card-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M3.2 3.2 12.8 12.8M12.8 3.2 3.2 12.8"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <div className="suggested-card-body">
          <p className="eyebrow">Heads up</p>
          <h2 id="bowl-rank-moves-title">
            {moves.length === 1
              ? '1 confidence point moved'
              : `${moves.length} confidence points moved`}
          </h2>
          <p className="suggested-card-note">
            The last DraftKings pull changed these generated points. A row
            you locked keeps its number.
          </p>
          <ol className="heads-up-list">
            {moves.map((move) => (
              <li key={move.key}>
                <strong>
                  {move.away} vs {move.home}
                </strong>
                <span>{move.bowlName}</span>
                <span>
                  {move.beforePoints} to {move.afterPoints}
                  {move.beforeSpread !== move.afterSpread
                    ? ` · ${move.beforeSpread} to ${move.afterSpread}`
                    : ''}
                </span>
              </li>
            ))}
          </ol>
          <div className="heads-up-actions">
            <button type="button" onClick={onDismiss}>
              Got it
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
