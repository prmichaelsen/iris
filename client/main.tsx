import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import IrisApp from './IrisApp'
import AuthGate from './AuthGate'
import TermsPage from './TermsPage'
import PrivacyPage from './PrivacyPage'
import SignUpPage from './SignUpPage'
import SignInPage from './SignInPage'
import OgRenderPage from './OgRenderPage'
import './styles.css'

// Lazy-load the admin gallery so it adds nothing to the main bundle.
// No link from any menu; access is session-gated server-side.
const ComponentGallery = lazy(() => import('./admin/ComponentGallery'))

function Root() {
  const path = window.location.pathname
  // OG render surface — screenshotted by the Worker's og-handler.ts via
  // Cloudflare Browser Rendering. No auth, no API calls, pure card render.
  if (path.startsWith('/og-render/')) return <OgRenderPage />
  if (path === '/terms') return <TermsPage />
  if (path === '/privacy') return <PrivacyPage />
  if (path === '/sign-up') return <SignUpPage />
  if (path === '/sign-in') return <SignInPage />
  if (path === '/admin/components') {
    return (
      <Suspense fallback={null}>
        <ComponentGallery />
      </Suspense>
    )
  }
  return (
    <AuthGate>{(user, signOut) => <IrisApp user={user} signOut={signOut} />}</AuthGate>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
