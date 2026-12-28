import { useEffect, useState } from 'react'
import HomePage from './HomePage'
import { InlineSpinner } from './InlineSpinner'
import type { FeatureBundle } from './barge-in'

export type AuthUser = {
  id: string
  email: string
  targetLang?: { code: string; name: string; english: string } | null
  /** False until the sign-up email link is followed; welcome credits wait on it. */
  emailVerified?: boolean
  features?: FeatureBundle
}

type AuthMeResponse = {
  user: Omit<AuthUser, 'features'> | null
  features?: FeatureBundle
}

interface Props {
  children: (user: AuthUser, signOut: () => Promise<void>) => React.ReactNode
}

export default function AuthGate({ children }: Props) {
  const [user, setUser] = useState<AuthUser | null | 'loading'>('loading')

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then((r) => r.json())
      .then((d: AuthMeResponse) =>
        setUser(d.user ? { ...d.user, features: d.features ?? {} } : null),
      )
      .catch(() => setUser(null))
  }, [])

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
    setUser(null)
  }

  if (user === 'loading') {
    return (
      <main className="auth-loading" aria-label="Loading">
        <InlineSpinner size={32} />
      </main>
    )
  }

  if (!user) {
    return <HomePage />
  }

  return <>{children(user, signOut)}</>
}
