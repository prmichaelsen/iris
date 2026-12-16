// <!-- @scry.entry
// id: code.iris-aasa-test~9ecadca0
// kind: code
// status: active
// weight: 0.4
// tags: ["topic:ios", "ios", "topic:password-autofill", "password-autofill", "test", "iris"]
// summary: >
//   Vitest for the Iris AASA route: both paths return 200 application/json
//   with webcredentials DFDZG3VAF2.chat.askiris.app (not the HTML shell),
//   other paths and methods fall through, wrangler.toml runs the Worker first
//   on both paths. Also: apple-app-site-association test, webcredentials test.
// rationale: Guards against the SPA fallback swallowing the AASA path again.
// applies: changing worker routing, editing wrangler assets config, changing the AASA body
// seeded_questions:
//   - "Is the iris AASA route tested?"
//   - "apple-app-site-association vitest"
// @scry.entry.end -->
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  appleAppSiteAssociation,
  AASA_PATHS,
  IRIS_IOS_APP_ID,
} from '../worker/apple-app-site-association'

const req = (path: string, method = 'GET') =>
  new Request(`https://askiris.chat${path}`, { method })

describe('apple-app-site-association', () => {
  for (const path of AASA_PATHS) {
    it(`serves JSON at ${path}`, async () => {
      const res = appleAppSiteAssociation(req(path), path)
      expect(res).not.toBeNull()
      expect(res!.status).toBe(200)
      expect(res!.headers.get('Content-Type')).toBe('application/json')
      const text = await res!.text()
      expect(text).not.toMatch(/<html|<!doctype/i)
      const body = JSON.parse(text)
      expect(body).toEqual({ webcredentials: { apps: ['DFDZG3VAF2.chat.askiris.app'] } })
      expect(body.applinks).toBeUndefined()
    })
  }

  it('answers HEAD with headers and no body', async () => {
    const res = appleAppSiteAssociation(req(AASA_PATHS[0], 'HEAD'), AASA_PATHS[0])
    expect(res!.status).toBe(200)
    expect(res!.headers.get('Content-Type')).toBe('application/json')
    expect(await res!.text()).toBe('')
  })

  it('falls through for other paths and methods', () => {
    expect(appleAppSiteAssociation(req('/'), '/')).toBeNull()
    expect(appleAppSiteAssociation(req('/.well-known/other'), '/.well-known/other')).toBeNull()
    expect(appleAppSiteAssociation(req(AASA_PATHS[0], 'POST'), AASA_PATHS[0])).toBeNull()
  })

  it('uses the Team ID prefixed bundle id', () => {
    expect(IRIS_IOS_APP_ID).toBe('DFDZG3VAF2.chat.askiris.app')
  })

  function runWorkerFirst(): string {
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8')
    const m = toml.match(/^run_worker_first\s*=\s*\[[\s\S]*?\]/m)
    expect(m).not.toBeNull()
    return m![0]
  }

  it('wrangler.toml runs the Worker first on both paths', () => {
    const list = runWorkerFirst()
    for (const path of AASA_PATHS) expect(list).toContain(`"${path}"`)
  })

  // Regression (2026-12-16): a run_worker_first list makes every unlisted
  // path asset-first. Without /api/* the asset server answered
  // POST /api/auth/login with 405 and GET /api/* with the SPA shell.
  it('wrangler.toml runs the Worker first on every Worker route', () => {
    const list = runWorkerFirst()
    for (const path of ['/api/*', '/healthz', '/grammar-review']) {
      expect(list).toContain(`"${path}"`)
    }
  })

  it('worker/index.ts checks AASA before CSRF and routing', () => {
    const src = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8')
    const aasa = src.indexOf('appleAppSiteAssociation(request, url.pathname)')
    const csrf = src.indexOf('checkCsrfOrigin(request, url.pathname)')
    expect(aasa).toBeGreaterThan(-1)
    expect(aasa).toBeLessThan(csrf)
  })
})
