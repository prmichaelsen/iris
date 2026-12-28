import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import IrisApp from './IrisApp'
import AuthGate from './AuthGate'
import TermsPage from './TermsPage'
import PrivacyPage from './PrivacyPage'
import SignUpPage from './SignUpPage'
import SignInPage from './SignInPage'
import ResetPasswordPage from './ResetPasswordPage'
import DemoPage from './DemoPage'
import { AppErrorBoundary } from './ErrorBoundary'
import { installPreloadReloadGuard } from './preloadReloadGuard'
import './styles.css'

// Reload once when a lazy chunk preload fails (stale build after a deploy).
// Must run before createRoot so chunks loaded during render are covered.
installPreloadReloadGuard()

// Lazy-load admin shell so it adds nothing to the main bundle.
// No link from any user-facing menu; session-gated server-side.
const AdminShell = lazy(() => import('./admin/AdminShell'))

function Root() {
  const path = window.location.pathname
  if (path === '/terms') return <TermsPage />
  if (path === '/privacy') return <PrivacyPage />
  if (path === '/sign-up') return <SignUpPage />
  if (path === '/sign-in') return <SignInPage />
  if (path === '/reset-password') return <ResetPasswordPage />
  if (path === '/demo') return <DemoPage />
  if (path.startsWith('/admin/')) {
    return (
      <Suspense fallback={null}>
        <AdminShell />
      </Suspense>
    )
  }
  return (
    <AuthGate>{(user, signOut) => <IrisApp user={user} signOut={signOut} />}</AuthGate>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <Root />
    </AppErrorBoundary>
  </StrictMode>,
)
