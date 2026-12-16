// <!-- @scry.entry
// id: code.iris-apple-app-site-association~9e276dd5
// kind: code
// status: active
// weight: 0.6
// tags: ["topic:ios", "ios", "topic:password-autofill", "password-autofill", "topic:associated-domains", "associated-domains", "iris", "iris-mobile"]
// summary: >
//   Iris Worker route that serves the Apple App Site Association JSON
//   ({"webcredentials":{"apps":["DFDZG3VAF2.chat.askiris.app"]}}) at
//   /.well-known/apple-app-site-association and /apple-app-site-association,
//   before the SPA fallback, so iOS password AutoFill ties the Iris app to
//   askiris.chat passwords. Also: AASA, apple-app-site-association,
//   webcredentials, associated domains, iCloud Keychain, Team ID DFDZG3VAF2,
//   chat.askiris.app, run_worker_first.
// rationale: >
//   The SPA fallback answered the AASA path with the HTML shell, so iOS
//   could not verify the app's webcredentials entitlement.
// applies: changing the iOS app's associated domains, adding applinks or universal links, debugging iOS password AutoFill in the Iris app
// seeded_questions:
//   - "Where does Iris serve apple-app-site-association?"
//   - "What is the Apple Team ID for the Iris iOS app?"
//   - "iris AASA webcredentials route"
// @scry.entry.end -->
//
// Apple App Site Association (AASA) for iOS password AutoFill.
//
// The Iris iOS app (iris-mobile, bundle chat.askiris.app) carries the
// entitlement `webcredentials:askiris.chat`. iOS confirms that claim by
// fetching this file from the domain. Without it, the SPA fallback
// answers with the HTML shell and iOS will not tie the app to the
// askiris.chat passwords in iCloud Keychain.
//
// Team ID DFDZG3VAF2 comes from the "Iris Chat App Store" provisioning
// profile (TeamIdentifier / ApplicationIdentifierPrefix), read through
// the App Store Connect API on 2026-12-16. Only webcredentials is
// declared: no applinks, because universal-link routing was not asked for.

export const IRIS_IOS_APP_ID = 'DFDZG3VAF2.chat.askiris.app'

export const AASA_PATHS = [
  '/.well-known/apple-app-site-association',
  '/apple-app-site-association',
] as const

export const AASA_BODY = JSON.stringify({
  webcredentials: { apps: [IRIS_IOS_APP_ID] },
})

/**
 * Returns the AASA JSON response for the two well-known paths on GET or
 * HEAD, or null for any other request so routing continues as before.
 * 200, application/json, no redirect, no auth.
 */
export function appleAppSiteAssociation(request: Request, pathname: string): Response | null {
  if (!(AASA_PATHS as readonly string[]).includes(pathname)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  return new Response(request.method === 'HEAD' ? null : AASA_BODY, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
