/**
 * ResizablePanel — shared admin component.
 *
 * Renders a draggable resize handle that controls a CSS variable
 * (cssVar) on `shell`. Each page/panel passes a unique `panelId`
 * so widths are persisted per-panel in localStorage under
 * `iris-admin:panel:<panelId>:width`.
 *
 * Keyboard: ArrowLeft/Right adjust by step (default 16px; Shift=64px).
 *           Home/End jump to max/min. Double-click resets to defaultWidth.
 *
 * Accessibility: role="separator", aria-orientation="vertical",
 *                aria-valuenow/min/max maintained live.
 *
 * Usage:
 *   <div ref={shellRef} style={{ '--adm-detail-w': '460px' }}>
 *     <main>...</main>
 *     <ResizablePanel
 *       shellRef={shellRef}
 *       panelId="weblabs.detail"
 *       cssVar="--adm-detail-w"
 *       defaultWidth={460}
 *       minWidth={360}
 *       reserveFn={() => 220 + 9 + 300}
 *     />
 *     <aside>...</aside>
 *   </div>
 */
import { useEffect, useRef } from 'react'

interface ResizablePanelProps {
  shellRef: React.RefObject<HTMLElement | null>
  panelId: string
  cssVar: string
  defaultWidth: number
  /** Minimum panel width in px */
  minWidth: number
  /**
   * Returns the number of px already reserved by other columns
   * (nav + resizer itself + min content area).
   * Panel max = shell.clientWidth - reserveFn().
   */
  reserveFn: () => number
}

const STORAGE_PREFIX = 'iris-admin:panel:'

function storageKey(panelId: string): string {
  return `${STORAGE_PREFIX}${panelId}:width`
}

export default function ResizablePanel({
  shellRef,
  panelId,
  cssVar,
  defaultWidth,
  minWidth,
  reserveFn,
}: ResizablePanelProps) {
  const handleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handle = handleRef.current
    const shell = shellRef.current
    if (!handle || !shell) return

    function maxWidth(): number {
      return Math.max(minWidth, (shell?.clientWidth ?? 0) - reserveFn())
    }

    function clamp(w: number): number {
      return Math.round(Math.min(maxWidth(), Math.max(minWidth, w)))
    }

    function setWidth(w: number): number {
      const clamped = clamp(w)
      shell?.style.setProperty(cssVar, `${clamped}px`)
      handle?.setAttribute('aria-valuenow', String(clamped))
      handle?.setAttribute('aria-valuemin', String(minWidth))
      handle?.setAttribute('aria-valuemax', String(maxWidth()))
      return clamped
    }

    function save(w: number): void {
      try { localStorage.setItem(storageKey(panelId), String(w)) } catch { /* ignore */ }
    }

    // Restore saved width or use default
    let saved = 0
    try { saved = Number(localStorage.getItem(storageKey(panelId))) } catch { /* ignore */ }
    setWidth(saved || defaultWidth)

    // Drag
    function onPointerDown(e: PointerEvent): void {
      e.preventDefault()
      handle?.setPointerCapture(e.pointerId)
      handle?.classList.add('adm-dragging')
      document.body.classList.add('adm-resizing')
    }

    function onPointerMove(e: PointerEvent): void {
      if (!handle?.hasPointerCapture(e.pointerId)) return
      const rect = shell?.getBoundingClientRect()
      if (!rect) return
      setWidth(rect.right - e.clientX - 4)
    }

    function onPointerEnd(): void {
      if (!handle?.classList.contains('adm-dragging')) return
      handle.classList.remove('adm-dragging')
      document.body.classList.remove('adm-resizing')
      save(Number(handle.getAttribute('aria-valuenow')))
    }

    // Keyboard
    function onKeyDown(e: KeyboardEvent): void {
      const step = e.shiftKey ? 64 : 16
      let w = Number(handle?.getAttribute('aria-valuenow'))
      if (e.key === 'ArrowLeft') w += step
      else if (e.key === 'ArrowRight') w -= step
      else if (e.key === 'Home') w = maxWidth()
      else if (e.key === 'End') w = minWidth
      else return
      e.preventDefault()
      save(setWidth(w))
    }

    // Double-click resets
    function onDblClick(): void {
      save(setWidth(defaultWidth))
    }

    // Resize observer to re-clamp when shell changes size
    function onResize(): void {
      setWidth(Number(handle?.getAttribute('aria-valuenow')))
    }

    handle.addEventListener('pointerdown', onPointerDown)
    handle.addEventListener('pointermove', onPointerMove)
    handle.addEventListener('pointerup', onPointerEnd)
    handle.addEventListener('pointercancel', onPointerEnd)
    handle.addEventListener('keydown', onKeyDown)
    handle.addEventListener('dblclick', onDblClick)
    window.addEventListener('resize', onResize)

    return () => {
      handle.removeEventListener('pointerdown', onPointerDown)
      handle.removeEventListener('pointermove', onPointerMove)
      handle.removeEventListener('pointerup', onPointerEnd)
      handle.removeEventListener('pointercancel', onPointerEnd)
      handle.removeEventListener('keydown', onKeyDown)
      handle.removeEventListener('dblclick', onDblClick)
      window.removeEventListener('resize', onResize)
    }
  }, [shellRef, panelId, cssVar, defaultWidth, minWidth, reserveFn])

  return (
    <div
      ref={handleRef}
      className="adm-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize detail panel"
      tabIndex={0}
    />
  )
}
