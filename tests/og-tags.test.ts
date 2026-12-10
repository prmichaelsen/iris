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
  it('has og:title', () => {
    expect(html).toContain('property="og:title"')
  })

  it('has og:description', () => {
    expect(html).toContain('property="og:description"')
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

  it('has twitter:card = summary (no image until static assets arrive)', () => {
    expect(html).toContain('twitter:card')
    expect(html).toContain('summary')
    expect(html).not.toContain('summary_large_image')
  })

  it('has twitter:title', () => {
    expect(html).toContain('twitter:title')
  })

  it('has twitter:description', () => {
    expect(html).toContain('twitter:description')
  })

  it('does not have og:image (no static image asset yet)', () => {
    expect(html).not.toContain('property="og:image"')
  })

  it('does not have twitter:image (no static image asset yet)', () => {
    expect(html).not.toContain('twitter:image')
  })

  it('has meta description', () => {
    expect(html).toContain('name="description"')
  })

  it('has canonical link', () => {
    expect(html).toContain('rel="canonical"')
  })
})
