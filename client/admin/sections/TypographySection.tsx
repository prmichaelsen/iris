/**
 * TypographySection — gallery section at #gallery-typography.
 * Lists every T1 CSS rule that resolves to sans-serif, with a serif
 * comparison side by side.  Hard-coded font stacks (token drift)
 * are listed separately at the bottom.
 */

type SansRow = {
  cls: string
  file: string
  role: string
  sample: string
  font?: string   // if not var(--font-sans), show actual value
}

const SANS_USAGES: SansRow[] = [
  // --- Banner / Alert ---
  { cls: 'legal-draft-banner', file: 'styles.css:2657', role: 'banner', sample: 'DRAFT – for review only' },
  { cls: 'quest-notice-inline', file: 'styles.css:2824', role: 'alert / notice', sample: 'Complete 3 lessons today' },

  // --- Badge / Count ---
  { cls: 'more-menu-badge', file: 'styles.css:2802', role: 'count badge', sample: '3' },
  { cls: 'progress-badge', file: 'styles.css:3113', role: 'count badge', sample: '12' },
  { cls: 'quiz-xp-badge', file: 'styles.css:5031', role: 'count badge', sample: '+15 XP' },

  // --- Navigation / Tab ---
  { cls: 'more-menu-balance', file: 'styles.css:2814', role: 'balance label', sample: '€2.50' },
  { cls: 'progress-lang-pill', file: 'styles.css:2904', role: 'language filter pill', sample: 'German' },
  { cls: 'progress-tab', file: 'styles.css:2926', role: 'tab label', sample: 'Words' },
  { cls: 'progress-word-tab', file: 'styles.css:3138', role: 'sub-tab label', sample: 'Learning' },
  { cls: 'settings-tab', file: 'styles.css:5935', role: 'settings tab', sample: 'Iris' },

  // --- Section / Card Label ---
  { cls: 'progress-section-label', file: 'styles.css:2988', role: 'section heading', sample: 'Grammar' },
  { cls: 'progress-card-label', file: 'styles.css:3012', role: 'card label', sample: 'Nouns' },
  { cls: 'progress-card-sub', file: 'styles.css:3037', role: 'card subtitle', sample: '24 words' },
  { cls: 'progress-card-acc', file: 'styles.css:3044', role: 'card accessory', sample: '78%' },
  { cls: 'settings-section-label', file: 'styles.css:5955', role: 'section label', sample: 'Voice' },

  // --- Stat / Metric ---
  { cls: 'progress-stat-label', file: 'styles.css:3079', role: 'stat label', sample: 'Streak' },
  { cls: 'progress-stat-sub', file: 'styles.css:3100', role: 'stat sub-label', sample: 'days' },
  { cls: 'progress-word-gloss', file: 'styles.css:3174', role: 'word gloss (English)', sample: 'the house' },
  { cls: 'progress-word-pct', file: 'styles.css:3187', role: 'mastery percentage', sample: '82%' },
  { cls: 'progress-quiz-when', file: 'styles.css:3242', role: 'quiz timestamp', sample: '3 days ago' },
  { cls: 'progress-quiz-score', file: 'styles.css:3249', role: 'quiz score', sample: '9 / 10' },
  { cls: 'progress-region-state', file: 'styles.css:3291', role: 'region state label', sample: 'Unlocked' },
  { cls: 'progress-aq-rel', file: 'styles.css:3312', role: 'acquisition relation', sample: 'Cognate' },

  // --- Letters page ---
  { cls: 'letters-avatar', file: 'styles.css:3408', role: 'avatar initials', sample: 'AK' },
  { cls: 'letters-row-place', file: 'styles.css:3442', role: 'location label', sample: 'Berlin' },
  { cls: 'letters-row-preview', file: 'styles.css:3448', role: 'preview text', sample: 'Hallo! Wie geht es dir?' },
  { cls: 'letters-sender-place', file: 'styles.css:3494', role: 'sender location', sample: 'Munich' },
  { cls: 'letters-sent-date', file: 'styles.css:3500', role: 'date stamp', sample: 'Dec 9' },

  // --- Script / Romanization ---
  { cls: 'text-romanization', file: 'styles.css:3597', role: 'romanized text', sample: 'Guten Tag' },
  { cls: 'script-pref-sub', file: 'styles.css:3632', role: 'script pref subtitle', sample: 'Latin script shown' },
  { cls: 'script-pref-example-roman', file: 'styles.css:3675', role: 'roman example', sample: 'Guten Morgen' },
  { cls: 'script-pref-label', file: 'styles.css:3681', role: 'script label', sample: 'Show romanization' },
  { cls: 'script-pref-dismiss', file: 'styles.css:3692', role: 'dismiss button text', sample: 'Got it' },

  // --- Quiz elements ---
  { cls: 'tr-dir', file: 'styles.css:4745', role: 'translation direction label', sample: 'Translate to German' },
  { cls: 'tr-also-label', file: 'styles.css:4786', role: '"also correct" label', sample: 'Also correct:' },
  { cls: 'quiz-xp-gain', file: 'styles.css:5016', role: 'XP gain amount', sample: '+25 XP' },
  { cls: 'quiz-xp-line', file: 'styles.css:5066', role: 'XP breakdown line', sample: 'Correct answers' },
  { cls: 'quiz-xp-lvl-row', file: 'styles.css:5080', role: 'level row label', sample: 'Level 3 → 4' },
  { cls: 'quiz-lu-label', file: 'styles.css:5118', role: 'look-up label', sample: 'Word lookup' },
  { cls: 'quiz-lu-hint', file: 'styles.css:5139', role: 'look-up hint text', sample: 'Tap a word to look it up' },

  // --- Settings ---
  { cls: 'settings-speed-side', file: 'styles.css:5972', role: 'speed side label', sample: 'Slow' },
  { cls: 'settings-speed-seg', file: 'styles.css:5995', role: 'speed segment', sample: '1×' },
  { cls: 'settings-sample-text', file: 'styles.css:6026', role: 'sample text preview', sample: 'Guten Morgen!' },
  { cls: 'mic-gate-error', file: 'styles.css:5899', role: 'error text', sample: 'Microphone access denied' },

  // --- Bottom sheet ---
  { cls: 'bs-body', file: 'styles.css:6078', role: 'sheet body copy', sample: 'Are you sure you want to remove this memory?', font: 'var(--font-sans, system-ui, sans-serif)' },
  { cls: 'bs-btn-primary', file: 'styles.css:6093', role: 'sheet primary button', sample: 'Confirm', font: 'var(--font-sans, system-ui, sans-serif)' },
  { cls: 'bs-btn-secondary', file: 'styles.css:6118', role: 'sheet secondary button', sample: 'Cancel', font: 'var(--font-sans, system-ui, sans-serif)' },

  // --- Buttons ---
  { cls: 'letters-show-english-btn', file: 'styles.css:3517', role: 'button text', sample: 'Show English' },
  { cls: 'letters-send-btn', file: 'styles.css:3565', role: 'button text', sample: 'Send reply' },
  { cls: 'quiz-xp-details-btn', file: 'styles.css:5045', role: 'button text', sample: 'View details' },
]

type DriftRow = {
  cls: string
  file: string
  stack: string
  role: string
  kind: 'hard-coded-sans' | 'hard-coded-serif'
}

const DRIFT_STACKS: DriftRow[] = [
  // Hard-coded sans (should use var(--font-sans))
  { cls: '.tr-dir',         file: 'styles.css:4650', stack: "system-ui, -apple-system, sans-serif", role: 'translation direction', kind: 'hard-coded-sans' },
  { cls: '.tr-also-label',  file: 'styles.css:4692', stack: "system-ui, -apple-system, sans-serif", role: '"also correct" label', kind: 'hard-coded-sans' },
  // Hard-coded serif (should use var(--font-serif))
  { cls: '.bs-title',                file: 'styles.css:6069',         stack: "Georgia, 'Iowan Old Style', Palatino, serif", role: 'sheet title',          kind: 'hard-coded-serif' },
  { cls: '.memories-title',          file: 'IrisMyMemories.css:51',   stack: "Georgia, 'Iowan Old Style', Palatino, serif", role: 'memories page title',  kind: 'hard-coded-serif' },
  { cls: '.memories-sub',            file: 'IrisMyMemories.css:69',   stack: "Georgia, 'Iowan Old Style', Palatino, serif", role: 'memories subtitle',    kind: 'hard-coded-serif' },
  { cls: '.memories-row-text strong',file: 'IrisMyMemories.css:243',  stack: "Georgia, 'Iowan Old Style', Palatino, serif", role: 'memory row text',      kind: 'hard-coded-serif' },
  { cls: '.memories-empty p',        file: 'IrisMyMemories.css:295',  stack: "Georgia, 'Iowan Old Style', Palatino, serif", role: 'empty state text',     kind: 'hard-coded-serif' },
]

function SansRow({ row }: { row: SansRow }) {
  return (
    <tr className="typo-row">
      <td className="typo-cell-sample">
        <span className={row.cls}>{row.sample}</span>
      </td>
      <td className="typo-cell-serif">
        <span style={{ fontFamily: 'var(--font-serif)', display: 'inline-block' }}>{row.sample}</span>
      </td>
      <td className="typo-cell-selector">
        <span className="gallery-item-label">.{row.cls}</span>
        <br />
        <span className="gallery-item-source">{row.file}</span>
      </td>
      <td className="typo-cell-role">{row.role}</td>
    </tr>
  )
}

export default function TypographySection() {
  return (
    <section className="gallery-section" id="gallery-typography">
      <h2 className="gallery-section-heading">Typography — Sans-serif usages</h2>
      <p style={{ fontSize: '0.8rem', color: 'var(--muted)', marginBottom: '1rem' }}>
        {SANS_USAGES.length} rules resolved to <code>--font-sans</code>. Sans column uses the
        live class; Serif column is the same text in <code>var(--font-serif)</code> for comparison.
      </p>

      <div style={{ overflowX: 'auto' }}>
        <table className="typo-table">
          <thead>
            <tr>
              <th className="typo-th">Sans (live)</th>
              <th className="typo-th">Serif (comparison)</th>
              <th className="typo-th">Selector · file:line</th>
              <th className="typo-th">Role</th>
            </tr>
          </thead>
          <tbody>
            {SANS_USAGES.map((row) => (
              <SansRow key={row.cls} row={row} />
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="gallery-section-heading" style={{ marginTop: '2.5rem' }}>
        Hard-coded font stacks (token drift)
      </h2>
      <p style={{ fontSize: '0.8rem', color: 'var(--muted)', marginBottom: '1rem' }}>
        These rules set a literal font stack instead of using the token. They are drift, not
        intentional choices. 2 hard-coded sans; 5 hard-coded serif.
      </p>

      <div style={{ overflowX: 'auto' }}>
        <table className="typo-table">
          <thead>
            <tr>
              <th className="typo-th">Selector</th>
              <th className="typo-th">File:line</th>
              <th className="typo-th">Hard-coded stack</th>
              <th className="typo-th">Kind</th>
              <th className="typo-th">Role</th>
            </tr>
          </thead>
          <tbody>
            {DRIFT_STACKS.map((row) => (
              <tr key={row.cls + row.file} className="typo-row">
                <td className="typo-cell-selector">
                  <span className="gallery-item-label">{row.cls}</span>
                </td>
                <td className="typo-cell-selector">
                  <span className="gallery-item-source">{row.file}</span>
                </td>
                <td className="typo-cell-selector">
                  <code style={{ fontSize: '0.7rem' }}>{row.stack}</code>
                </td>
                <td className="typo-cell-role">
                  <span style={{ color: row.kind === 'hard-coded-sans' ? 'var(--accent)' : 'var(--muted)' }}>
                    {row.kind === 'hard-coded-sans' ? 'sans drift' : 'serif drift'}
                  </span>
                </td>
                <td className="typo-cell-role">{row.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
