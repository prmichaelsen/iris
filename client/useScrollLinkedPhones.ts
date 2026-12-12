/**
 * useScrollLinkedPhones — drives demo page phone screen scrolling from the
 * page scroll position WITHOUT a scroll event listener (where supported).
 *
 * Uses CSS scroll-driven animations (animation-timeline: scroll(root)) to
 * translate the inner content on the compositor thread, which runs jitter-free
 * on iOS Safari (the scroll event approach caused visible jitter because iOS
 * delivers scroll events late from the compositor thread).
 *
 * Setup (runs once + on resize, never on scroll):
 *   1. Measures each track's inner content overflow.
 *   2. Sets phone.style.height explicitly from offsetWidth × 844/390 (WebKit
 *      fix: aspect-ratio alone does not cap height in Safari 17/18 when content
 *      is taller than the aspect-ratio-derived size).
 *   3. Sets track height = phone height + overflow so the phone stays sticky
 *      for exactly the content's scroll budget.
 *   4. Computes the page scroll range [scrollStart, scrollEnd] corresponding
 *      to the sticky period, and writes them as CSS custom properties.
 *   5. Marks scrollable tracks with the `.demo-phone-track--scrollable` class
 *      so DemoPage.css can apply the animation only where needed.
 *
 * The animation itself is pure CSS (DemoPage.css):
 *   translate: 0 0  → translate: 0 var(--phone-scroll)
 *   over animation-range-start: var(--scroll-start) to animation-range-end: var(--scroll-end)
 *   with animation-timeline: scroll(root block)
 *
 * rAF fallback for Safari 17/18 (no scroll-driven animation support):
 *   When CSS.supports('animation-timeline', 'scroll()') returns false, a
 *   passive scroll listener batched via requestAnimationFrame updates the
 *   --phone-scroll-offset custom property on each scrollable track.
 *   DemoPage.css maps --phone-scroll-offset to transform: translateY() inside
 *   an @supports not (animation-timeline: scroll()) block.
 */

import { useEffect, useRef } from 'react'

// Detect CSS scroll-driven animation support once at module load.
// Safari 26+ supports it; Safari 17/18 do not.
const HAS_SCROLL_DRIVEN =
  typeof CSS !== 'undefined' &&
  CSS.supports('animation-timeline', 'scroll()')

interface TrackItem {
  track: HTMLElement
  phone: HTMLElement
  sc: HTMLElement | null  // scrollable container inside the screen
  overflow: number
}

export function useScrollLinkedPhones() {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let items: TrackItem[] = []

    function collectItems() {
      if (!container) return
      items = []
      container.querySelectorAll<HTMLElement>('.demo-phone-track').forEach(track => {
        const phone = track.querySelector<HTMLElement>('.demo-phone')
        if (!phone) return

        // Find the scrollable child with the greatest overflow
        let best: HTMLElement | null = null
        let bestOverflow = 0
        track.querySelectorAll<HTMLElement>('.scroll, .quiz-body, .memories-body').forEach(el => {
          const over = el.scrollHeight - el.clientHeight
          if (over > bestOverflow) { bestOverflow = over; best = el }
        })

        items.push({ track, phone, sc: best, overflow: 0 })
      })
    }

    function getStickyTop(phone: HTMLElement): number {
      // Read the resolved CSS top value from the sticky phone element.
      // Called once per layout, never per scroll frame.
      return parseFloat(getComputedStyle(phone).top) || 16
    }

    function layout() {
      items.forEach(it => {
        // Floor mode: CSS drops sticky at very short viewports (landscape phones).
        // Skip scroll-linked setup when the phone is not sticky.
        if (getComputedStyle(it.phone).position !== 'sticky') {
          // Clear JS-set height so CSS aspect-ratio governs the floor-mode phone.
          it.phone.style.height = ''
          it.track.style.height = ''
          it.track.classList.remove('demo-phone-track--scrollable')
          it.track.style.removeProperty('--phone-scroll')
          it.track.style.removeProperty('--scroll-start')
          it.track.style.removeProperty('--scroll-end')
          it.track.style.removeProperty('--phone-scroll-offset')
          it.overflow = 0
          return
        }

        // WebKit fix: set an explicit pixel height so Safari 17/18 does not
        // expand the phone frame to match content height. aspect-ratio alone
        // does not constrain the frame when content is taller in those browsers.
        const phoneW = it.phone.offsetWidth
        it.phone.style.height = `${Math.round(phoneW * 844 / 390)}px`

        it.overflow = it.sc
          ? Math.max(0, it.sc.scrollHeight - it.sc.clientHeight)
          : 0

        if (it.overflow > 0) {
          // Track height = phone frame + inner overflow so the phone stays sticky
          // for exactly the right scroll budget.
          it.track.style.height = (it.phone.offsetHeight + it.overflow) + 'px'
          it.track.classList.add('demo-phone-track--scrollable')

          // Compute the page-scroll range that corresponds to the sticky period.
          //   scrollStart = when track.top (viewport) = stickyTop
          //               = track.absoluteTop - stickyTop
          //   scrollEnd   = when track.bottom (viewport) = stickyTop + phoneHeight
          //               = track.absoluteTop + overflow - stickyTop
          const stickyTop = getStickyTop(it.phone)
          const rect = it.track.getBoundingClientRect()
          const absTop = window.scrollY + rect.top  // absolute doc position
          const scrollStart = Math.max(0, absTop - stickyTop)
          const scrollEnd   = absTop + it.overflow - stickyTop

          it.track.style.setProperty('--phone-scroll',  `-${it.overflow}px`)
          it.track.style.setProperty('--scroll-start', `${scrollStart}px`)
          it.track.style.setProperty('--scroll-end',   `${scrollEnd}px`)

          // For the rAF fallback: initialize offset at 0 so the CSS default
          // matches the initial scroll position.
          if (!HAS_SCROLL_DRIVEN) {
            it.track.style.setProperty('--phone-scroll-offset', '0px')
          }
        } else {
          // No overflow: clean up
          it.track.style.height = ''
          it.track.classList.remove('demo-phone-track--scrollable')
          it.track.style.removeProperty('--phone-scroll')
          it.track.style.removeProperty('--scroll-start')
          it.track.style.removeProperty('--scroll-end')
          it.track.style.removeProperty('--phone-scroll-offset')
        }
      })
    }

    // rAF-batched scroll offset update for browsers without scroll-driven animations.
    // Called from the scroll listener below; also once after layout() so initial
    // positions are correct if the page is already scrolled.
    function updateScrollOffsets() {
      items.forEach(it => {
        if (!it.track.classList.contains('demo-phone-track--scrollable')) return
        if (getComputedStyle(it.phone).position !== 'sticky') return
        if (it.overflow <= 0) return

        const scrollYVal = window.scrollY
        const scrollStart = parseFloat(
          it.track.style.getPropertyValue('--scroll-start') || '0'
        )
        const scrollEnd = parseFloat(
          it.track.style.getPropertyValue('--scroll-end') || '0'
        )
        const range = scrollEnd - scrollStart
        if (range <= 0) return

        const progress = Math.max(0, Math.min(1,
          (scrollYVal - scrollStart) / range
        ))
        const offset = -(progress * it.overflow)
        it.track.style.setProperty('--phone-scroll-offset', `${offset}px`)
      })
    }

    collectItems()
    layout()

    // Run initial offset update for rAF fallback (page may already be scrolled).
    if (!HAS_SCROLL_DRIVEN) {
      updateScrollOffsets()
    }

    // Recompute on resize (window geometry changes; no scroll listener needed).
    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    function onResize() {
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        layout()
        // Re-run offset update after resize in case scroll position changed
        if (!HAS_SCROLL_DRIVEN) updateScrollOffsets()
      }, 100)
    }

    window.addEventListener('resize', onResize)

    // rAF-batched scroll listener for the Safari 17/18 fallback path.
    let rafPending = false
    let rafId: number | null = null

    function onScroll() {
      if (!rafPending) {
        rafPending = true
        rafId = requestAnimationFrame(() => {
          rafPending = false
          updateScrollOffsets()
        })
      }
    }

    if (!HAS_SCROLL_DRIVEN) {
      window.addEventListener('scroll', onScroll, { passive: true })
    }

    return () => {
      window.removeEventListener('resize', onResize)
      if (resizeTimer) clearTimeout(resizeTimer)
      if (!HAS_SCROLL_DRIVEN) {
        window.removeEventListener('scroll', onScroll)
      }
      if (rafId !== null) cancelAnimationFrame(rafId)
    }
  }, [])

  return containerRef
}
