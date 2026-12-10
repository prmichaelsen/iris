/**
 * OgRenderPage — standalone card render surface for Cloudflare Browser Rendering.
 *
 * Route: /og-render/<variant>/<key>
 *   variant: 1a   — site default card
 *   key:     default
 *
 * Rendered at 1200×630 by puppeteer (og-handler.ts). No auth, no API calls.
 * Inline styles only — does not depend on the main app CSS.
 */

// Card dimensions must match og-handler.ts CARD_W / CARD_H.
const CARD_W = 1200
const CARD_H = 630

// ─── Brand tokens ─────────────────────────────────────────────────────────────
// Mirrored from client/styles.css :root — keep in sync when tokens change.
const TOKEN = {
  bg: '#1a1816',
  fg: '#f0ebe1',
  muted: '#999',
  accent: '#c75d3a',
  border: '#3a352f',
  fontSerif: "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, serif",
  fontSans: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
} as const

// ─── SVG mic icon ─────────────────────────────────────────────────────────────
// Hand-rolled SVG — no emoji, no unicode symbols (per CLAUDE.md rule).
function MicIcon({ size = 48, color = TOKEN.accent }: { size?: number; color?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="22" />
      <line x1="8" y1="22" x2="16" y2="22" />
    </svg>
  )
}

// ─── Default card (variant 1a) ─────────────────────────────────────────────────
function DefaultCard() {
  return (
    <div
      style={{
        width: CARD_W,
        height: CARD_H,
        background: TOKEN.bg,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px 80px 56px',
        fontFamily: TOKEN.fontSans,
        WebkitFontSmoothing: 'antialiased',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Background accent glow — subtle warm circle top-right */}
      <div
        style={{
          position: 'absolute',
          top: -120,
          right: -120,
          width: 480,
          height: 480,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${TOKEN.accent}22 0%, transparent 70%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Top row: logo + mic icon */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* Iris wordmark */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {/* Brand dot */}
          <div
            style={{
              width: 14,
              height: 14,
              borderRadius: '50%',
              background: TOKEN.accent,
              marginTop: 4,
            }}
          />
          <span
            style={{
              fontFamily: TOKEN.fontSerif,
              fontSize: 52,
              fontWeight: 400,
              color: TOKEN.fg,
              letterSpacing: '-0.02em',
              lineHeight: 1,
            }}
          >
            Iris
          </span>
        </div>

        {/* Mic icon — decorative, top-right */}
        <div style={{ opacity: 0.6 }}>
          <MicIcon size={52} color={TOKEN.fg} />
        </div>
      </div>

      {/* Center body: headline + subline */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div
          style={{
            fontFamily: TOKEN.fontSerif,
            fontSize: 72,
            fontWeight: 400,
            color: TOKEN.fg,
            lineHeight: 1.1,
            letterSpacing: '-0.02em',
          }}
        >
          Learn German
          <br />
          <span style={{ color: TOKEN.accent }}>by speaking.</span>
        </div>
        <div
          style={{
            fontFamily: TOKEN.fontSans,
            fontSize: 28,
            color: TOKEN.muted,
            lineHeight: 1.5,
            maxWidth: 680,
          }}
        >
          AI voice chat that listens, responds, and teaches.
          <br />
          Free to try. No app needed.
        </div>
      </div>

      {/* Bottom row: domain */}
      <div
        style={{
          fontFamily: TOKEN.fontSans,
          fontSize: 22,
          color: TOKEN.muted,
          letterSpacing: '0.03em',
        }}
      >
        askiris.site
      </div>
    </div>
  )
}

// ─── Router ───────────────────────────────────────────────────────────────────

function parseOgRenderPath(pathname: string): { variant: string; key: string } | null {
  const m = pathname.match(/^\/og-render\/(1a)\/([^/?]+)/)
  if (!m) return null
  return { variant: m[1], key: m[2] }
}

export default function OgRenderPage() {
  const params = parseOgRenderPath(window.location.pathname)
  if (!params) {
    return (
      <div style={{ color: '#f00', padding: 24, fontFamily: 'monospace' }}>
        Unknown OG render path: {window.location.pathname}
      </div>
    )
  }

  // variant 1a — site default
  if (params.variant === '1a') {
    return <DefaultCard />
  }

  return (
    <div style={{ color: '#f00', padding: 24, fontFamily: 'monospace' }}>
      Unknown variant: {params.variant}
    </div>
  )
}
