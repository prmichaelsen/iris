import { lazy, Suspense } from 'react'
import type { AuthUser } from './AuthGate'

interface Props {
  user: AuthUser
  signOut: () => Promise<void>
}

const IrisAppV2 = lazy(() => import('./IrisAppV2'))

export default function IrisApp({ user, signOut }: Props) {
  return (
    <Suspense fallback={null}>
      <IrisAppV2 user={user} signOut={signOut} />
    </Suspense>
  )
}
