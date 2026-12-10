/**
 * BottomSheet — shared bottom-sheet component for T1 confirmation dialogs.
 *
 * Usage:
 *   <BottomSheet
 *     open={show}
 *     onClose={dismiss}
 *     title="Delete all memories?"
 *     body="This permanently deletes…"
 *     primaryLabel="Delete all"
 *     primaryVariant="danger"
 *     onPrimary={doDelete}
 *     secondaryLabel="Cancel"
 *     onSecondary={dismiss}
 *   />
 *
 * Features:
 *   - Scrim (rgba 0.65 — dark enough to read on the dark theme)
 *   - Grab handle
 *   - Safe-area bottom padding
 *   - Tap scrim to dismiss
 *   - Escape key to dismiss
 *   - Focus trapped while open
 *   - Theme tokens throughout (no hex literals)
 *   - T1 only
 */

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export interface BottomSheetProps {
  open: boolean
  onClose: () => void
  title: string
  /** Body text shown between title and buttons. */
  body: string
  primaryLabel: string
  /** 'default' = accent fill; 'danger' = accent-alt fill. Defaults to 'default'. */
  primaryVariant?: 'default' | 'danger'
  onPrimary: () => void
  primaryDisabled?: boolean
  secondaryLabel: string
  onSecondary: () => void
}

/** Focusable elements we include in the trap. */
const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled])'

export function BottomSheet({
  open,
  onClose,
  title,
  body,
  primaryLabel,
  primaryVariant = 'default',
  onPrimary,
  primaryDisabled,
  secondaryLabel,
  onSecondary,
}: BottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)

  // Focus trap + Escape handler
  useEffect(() => {
    if (!open) return
    const sheet = sheetRef.current
    if (!sheet) return

    // Move focus into the sheet
    const first = sheet.querySelector<HTMLElement>(FOCUSABLE)
    first?.focus()

    function onKeyDown(e: KeyboardEvent) {
      if (!sheet) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return

      const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (focusable.length === 0) return
      const firstEl = focusable[0]
      const lastEl = focusable[focusable.length - 1]
      if (e.shiftKey) {
        if (document.activeElement === firstEl) {
          e.preventDefault()
          lastEl.focus()
        }
      } else {
        if (document.activeElement === lastEl) {
          e.preventDefault()
          firstEl.focus()
        }
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open, onClose])

  if (!open) return null

  const content = (
    <div
      className="bs-scrim"
      aria-modal="true"
      role="alertdialog"
      aria-labelledby="bs-title"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bs-sheet" ref={sheetRef}>
        <div className="bs-handle" aria-hidden="true" />
        <h2 className="bs-title" id="bs-title">{title}</h2>
        <p className="bs-body">{body}</p>
        <div className="bs-actions">
          <button
            className={`btn btn-md btn-primary btn--full${primaryVariant === 'danger' ? ' bs-btn-danger' : ''}`}
            onClick={onPrimary}
            disabled={primaryDisabled}
          >
            {primaryLabel}
          </button>
          <button className="btn btn-md btn-ghost btn--full" onClick={onSecondary}>
            {secondaryLabel}
          </button>
        </div>
      </div>
    </div>
  )

  return createPortal(content, document.body)
}
