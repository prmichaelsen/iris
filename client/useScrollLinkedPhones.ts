/**
 * useScrollLinkedPhones — drives demo page phone screen scrolling from the
 * page scroll position.
 *
 * While a .demo-phone is sticky (pinned), scrolling the page scrolls the
 * phone's inner content 1:1. When the inner content is exhausted the phone
 * unpins and the page moves on. Same behaviour on desktop and mobile.
 *
 * Usage: attach the returned containerRef to the element that wraps all the
 * .demo-phone-track / .demo-phone pairs (the .demo-steps div).
 */

import { useEffect, useRef } from 'react'

interface TrackItem {
  track: HTMLElement   // .demo-phone-track
  phone: HTMLElement   // .demo-phone (sticky)
  sc: HTMLElement | null  // scrollable container inside the screen
  overflow: number     // sc.scrollHeight - sc.clientHeight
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

        // Find the scrollable child with the greatest overflow (mirrors mock logic)
        let best: HTMLElement | null = null
        let bestOverflow = 0
        track.querySelectorAll<HTMLElement>('.scroll, .quiz-body, .memories-body').forEach(el => {
          const over = el.scrollHeight - el.clientHeight
          if (over > bestOverflow) { bestOverflow = over; best = el }
        })

        items.push({ track, phone, sc: best, overflow: 0 })
      })
    }

    function layout() {
      items.forEach(it => {
        it.overflow = it.sc
          ? Math.max(0, it.sc.scrollHeight - it.sc.clientHeight)
          : 0
        // Track height = phone frame height + inner overflow so the phone
        // stays sticky for exactly as long as there's content to scroll.
        it.track.style.height = (it.phone.offsetHeight + it.overflow) + 'px'
      })
      update()
    }

    function update() {
      items.forEach(it => {
        if (!it.sc) return
        const computedTop = parseFloat(getComputedStyle(it.phone).top) || 0
        // Distance the track has scrolled above the phone's pinned position.
        const p = computedTop - it.track.getBoundingClientRect().top
        it.sc.scrollTop = Math.max(0, Math.min(it.overflow, p))
      })
    }

    collectItems()
    layout()

    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', layout)

    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', layout)
    }
  }, [])

  return containerRef
}
