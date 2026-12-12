/**
 * useScrollLinkedPhones — drives demo page phone screen scrolling from the
 * page scroll position WITHOUT a scroll event listener.
 *
 * Uses CSS scroll-driven animations (animation-timeline: scroll(root)) to
 * translate the inner content on the compositor thread, which runs jitter-free
 * on iOS Safari (the scroll event approach caused visible jitter because iOS
 * delivers scroll events late from the compositor thread).
 *
 * Setup (runs once + on resize, never on scroll):
 *   1. Measures each track's inner content overflow.
 *   2. Sets track height = phone height + overflow so the phone stays sticky
 *      for exactly the content's scroll budget.
 *   3. Computes the page scroll range [scrollStart, scrollEnd] corresponding
 *      to the sticky period, and writes them as CSS custom properties.
 *   4. Marks scrollable tracks with the `.demo-phone-track--scrollable` class
 *      so DemoPage.css can apply the animation only where needed.
 *
 * The animation itself is pure CSS (DemoPage.css):
 *   translate: 0 0  → translate: 0 var(--phone-scroll)
 *   over animation-range-start: var(--scroll-start) to animation-range-end: var(--scroll-end)
 *   with animation-timeline: scroll(root block)
 *
 * No scroll event listener remains for the phones.
 */

import { useEffect, useRef } from 'react'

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

    // Phone frame CSS width (px). Used to compute uniform scale on narrow viewports.
    const PHONE_FRAME_WIDTH = 410

    function layout() {
      items.forEach(it => {
        // Scale the phone frame down uniformly when the track is narrower than
        // the frame. This keeps content laying out at the full 390px internal
        // width while the whole frame shrinks to fit — no cropping, no distortion.
        const trackWidth = it.track.offsetWidth
        const scale = Math.min(1, trackWidth / PHONE_FRAME_WIDTH)
        if (scale < 1) {
          it.phone.style.zoom = scale.toFixed(4)
          // Re-centre the scaled phone vertically in the viewport.
          const phoneVisualH = 864 * scale
          const centeredTop = Math.round(Math.max(8, (window.innerHeight - phoneVisualH) / 2))
          it.phone.style.top = `${centeredTop}px`
        } else {
          it.phone.style.zoom = ''
          it.phone.style.top = ''  // let CSS rule govern
        }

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
        } else {
          // No overflow: clean up
          it.track.style.height = ''
          it.track.classList.remove('demo-phone-track--scrollable')
          it.track.style.removeProperty('--phone-scroll')
          it.track.style.removeProperty('--scroll-start')
          it.track.style.removeProperty('--scroll-end')
        }
      })
    }

    collectItems()
    layout()

    // Recompute on resize (window geometry changes; no scroll listener needed).
    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    function onResize() {
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(layout, 100)
    }

    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      if (resizeTimer) clearTimeout(resizeTimer)
    }
  }, [])

  return containerRef
}
