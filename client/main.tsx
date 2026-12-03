import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import AuthGate from './AuthGate'
import TermsPage from './TermsPage'
import PrivacyPage from './PrivacyPage'
import './styles.css'

function Root() {
  const path = window.location.pathname
  if (path === '/terms') return <TermsPage />
  if (path === '/privacy') return <PrivacyPage />
  return (
    <AuthGate>{(user, signOut) => <App user={user} signOut={signOut} />}</AuthGate>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
