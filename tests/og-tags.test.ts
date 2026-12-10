/**
 * og-tags.test.ts
 *
 * Verifies that index.html carries the full set of OG / Twitter meta tags
 * required for rich link previews on iMessage, Slack, Discord, X, Facebook,
 * and LinkedIn.
 *
 * These tags must be in the static HTML (not set by React) because link-preview
 * crawlers do not execute JavaScript.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'

const html = readFileSync(join(process.cwd(), 'index.html'), 'utf-8')

describe('index.html OG / Twitter meta tags', () => {
  it('has og:title matching B2 copy', () => {
    expect(html).toContain('property="og:title"')
    expect(html).toContain('Iris: speak to Iris and Iris speaks back')
  })

  it('has og:description matching B2 copy', () => {
    expect(html).toContain('property="og:description"')
    expect(html).toContain('The new way to learn a language: with a real conversation partner.')
  })

  it('has og:type = website', () => {
    expect(html).toContain('og:type')
    expect(html).toContain('website')
  })

  it('has og:url pointing to askiris.site', () => {
    expect(html).toContain('property="og:url"')
    expect(html).toContain('askiris.site')
  })

  it('has og:site_name', () => {
    expect(html).toContain('og:site_name')
  })

  it('has og:image pointing to static PNG', () => {
    expect(html).toContain('property="og:image"')
    expect(html).toContain('https://askiris.site/og-image.png')
  })

  it('has og:image:width = 1200', () => {
    expect(html).toContain('og:image:width')
    expect(html).toContain('1200')
  })

  it('has og:image:height = 630', () => {
    expect(html).toContain('og:image:height')
    expect(html).toContain('630')
  })

  it('has og:image:type = image/png', () => {
    expect(html).toContain('og:image:type')
    expect(html).toContain('image/png')
  })

  it('has og:image:alt', () => {
    expect(html).toContain('og:image:alt')
  })

  it('has twitter:card = summary_large_image', () => {
    expect(html).toContain('twitter:card')
    expect(html).toContain('summary_large_image')
  })

  it('has twitter:title matching B2 copy', () => {
    expect(html).toContain('twitter:title')
    expect(html).toContain('Iris: speak to Iris and Iris speaks back')
  })

  it('has twitter:description matching B2 copy', () => {
    expect(html).toContain('twitter:description')
    expect(html).toContain('The new way to learn a language: with a real conversation partner.')
  })

  it('has twitter:image pointing to static PNG', () => {
    expect(html).toContain('twitter:image')
    expect(html).toContain('https://askiris.site/og-image.png')
  })

  it('has meta description matching B2 copy', () => {
    expect(html).toContain('name="description"')
    expect(html).toContain('The new way to learn a language: with a real conversation partner.')
  })

  it('has canonical link', () => {
    expect(html).toContain('rel="canonical"')
  })
})
