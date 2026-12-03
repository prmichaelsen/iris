import { useEffect, useState } from 'react'
import HomePage from './HomePage'

export type AuthUser = {
  id: string
  email: string
  targetLang?: { code: string; name: string; english: string } | null
}

interface Props {
  children: (user: AuthUser, signOut: () => Promise<void>) => React.ReactNode
}

export default function AuthGate({ children }: Props) {
  const [user, setUser] = useState<AuthUser | null | 'loading'>('loading')

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then((r) => r.json())
      .then((d: { user: AuthUser | null }) => setUser(d.user))
      .catch(() => setUser(null))
  }, [])

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
    setUser(null)
  }

  if (user === 'loading') {
    return (
      <main className="auth-loading">
        <p>…</p>
      </main>
    )
  }

  if (!user) {
    return <HomePage />
  }

  return <>{children(user, signOut)}</>
}
