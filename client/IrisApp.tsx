/**
 * IrisApp — root gate for iris v1 / v2 architecture split.
 *
 * Gate logic (first match wins):
 *   1. URL param ?v2=1    — test-mode override; bypasses weblab lookup;
 *      used by the voice e2e harness to test v2 without opening the flag.
 *   2. iris-architecture-v2 weblab treatment === 'T1'
 *   3. Default: v1 (everyone until Phase 3 ramp begins).
 *
 * Both trees are React.lazy() wrapped — control users never download v2.
 */

import { lazy, Suspense } from 'react'
import type { AuthUser } from './AuthGate'
import type { FeatureBundle } from './barge-in'

interface Props {
  user: AuthUser
  signOut: () => Promise<void>
}

const IrisAppV1 = lazy(() => import('./IrisAppV1'))
const IrisAppV2 = lazy(() => import('./IrisAppV2'))

function shouldUseV2(features?: FeatureBundle): boolean {
  if (typeof window !== 'undefined') {
    if (new URLSearchParams(window.location.search).get('v2') === '1') return true
  }
  return features?.['iris-architecture-v2']?.treatment === 'T1'
}

export default function IrisApp({ user, signOut }: Props) {
  const v2 = shouldUseV2(user.features)
  return (
    <Suspense fallback={null}>
      {v2 ? (
        <IrisAppV2 user={user} signOut={signOut} />
      ) : (
        <IrisAppV1 user={user} signOut={signOut} />
      )}
    </Suspense>
  )
}
