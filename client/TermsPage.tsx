/**
 * Terms of Service page — iris
 *
 * Served at /terms. No auth required (linked from sign-up form).
 * Marked DRAFT until originator approves and removes the banner.
 */

import { useState, useEffect } from 'react'
import type { FeatureBundle } from './barge-in'
import { isPronunciationCheckEnabled } from './barge-in'

export default function TermsPage() {
  const [features, setFeatures] = useState<FeatureBundle | null>(null)
  useEffect(() => {
    fetch('/api/features/public')
      .then((r) => r.json() as Promise<{ features?: FeatureBundle }>)
      .then((d) => setFeatures(d.features ?? {}))
      .catch(() => setFeatures({}))
  }, [])
  return (
    <main className="legal-page">
      <div className="legal-content">
        <header className="legal-header">
          <a href="/" className="legal-back">← Iris</a>
          <h1>Terms of Service</h1>
          <p className="legal-date">Last updated: December 28, 2026</p>
        </header>

        <section>
          <h2>1. What iris is</h2>
          <p>
            Iris is a bilingual voice-chat language tutoring service operated
            by patryc LLC ("<strong>we</strong>," "<strong>us</strong>,"
            or "<strong>our</strong>"). You speak with an AI tutor in your
            target language; Iris speaks back and grades your progress over
            time.
          </p>
          <p>
            The service is available at <strong>askiris.chat</strong> and any
            related subdomains or mobile wrappers we operate.
          </p>
        </section>

        <section>
          <h2>2. Eligibility</h2>
          <p>
            You must be at least <strong>18 years old</strong> to use Iris.
            This requirement comes from our voice-AI provider, ElevenLabs,
            whose terms prohibit use by minors. By creating an account you
            confirm that you meet this age requirement.
          </p>
          <p>
            If you are using Iris on behalf of a business or organization, you
            represent that you have authority to bind that entity to these
            terms.
          </p>
        </section>

        <section>
          <h2>3. Your account</h2>
          <p>
            You register with an email address and password. You are
            responsible for keeping your credentials confidential and for all
            activity that occurs under your account. Tell us immediately at{' '}
            <a href="mailto:support@askiris.chat">support@askiris.chat</a> if you
            believe your account has been compromised.
          </p>
          <p>
            We may suspend or terminate accounts that violate these terms,
            engage in abusive behavior, or are used in ways that harm other
            users or our infrastructure.
          </p>
        </section>

        <section>
          <h2>4. Acceptable use</h2>
          <p>You agree not to:</p>
          <ul>
            <li>use Iris to generate harmful, harassing, or illegal content;</li>
            <li>attempt to circumvent credit limits, billing, or authentication;</li>
            <li>reverse-engineer, scrape, or automate interactions with the
              service beyond normal personal use;</li>
            <li>impersonate another person or entity;</li>
            <li>use the service if applicable law prohibits it.</li>
          </ul>
        </section>

        <section>
          <h2>5. Credits and payments</h2>
          <p>
            Iris uses a prepaid credit system. You purchase credits in advance;
            each AI conversation turn costs a small number of credits based on
            the AI processing performed. New accounts receive a one-time
            welcome grant of 1,000 credits once the email address is
            confirmed (approximately 9 Iris voice
            minutes at typical usage, roughly 30 minutes of real
            conversation time).
          </p>
          <p>
            Card payments are processed by <strong>Stripe</strong>, and
            purchases made through the App Store by <strong>Apple</strong>. We
            do not store your payment card details. Credits have no cash value and are not
            transferable.
          </p>
          <p>
            <strong>Which credits are used first:</strong> We use your free
            credits (the welcome grant and any promotional credits) before
            credits you bought. Credits you bought are used in the order you
            bought them, oldest first.
          </p>
          <p>
            <strong>Credit expiry and refunds:</strong> Credits do not expire.
            Welcome and promotional credits are non-refundable. Purchased credits
            that remain unused 12 months after purchase are refunded to the
            original payment method. If the original payment method can no longer
            be refunded (e.g., the card is closed), we will work with you to
            arrange an alternative refund method. To request a refund of eligible
            unused credits, email{' '}
            <a href="mailto:support@askiris.chat">support@askiris.chat</a>.
            Credits bought through the App Store are the exception: Apple handles
            those purchases and their refunds, so request a refund from Apple at{' '}
            <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>.
          </p>
          <p>
            Prices are displayed in US dollars and may change with reasonable
            notice. If we change prices for credits you have already purchased,
            those purchased credits are unaffected.
          </p>
        </section>

        <section>
          <h2>6. AI-generated content</h2>
          <p>
            Iris's conversational responses are generated by Claude, an AI
            model made by Anthropic. AI output can be incorrect, inconsistent,
            or inappropriate. Do not rely on Iris for professional language
            certification, medical advice, legal advice, or any other
            high-stakes decision.
          </p>
          <p>
            Your conversations with Iris are stored on our servers to provide
            conversation history and improve your experience. See our{' '}
            <a href="/privacy">Privacy Policy</a> for details on how this data
            is handled.
          </p>
        </section>

        <section>
          <h2>7. Intellectual property</h2>
          <p>
            Iris, its logo, and the underlying software are owned by us or our
            licensors. These terms do not grant you any ownership rights in the
            service.
          </p>
          <p>
            You retain ownership of any content you create (your spoken input,
            written messages). By using the service you grant us a limited
            license to process that content to provide the service, including
            transmitting it to our AI and voice providers.
          </p>
        </section>

        <section>
          <h2>8. Third-party services</h2>
          <p>
            Iris relies on the following third-party services to operate:
          </p>
          <ul>
            <li>
              <strong>ElevenLabs</strong> (speech-to-text and
              text-to-speech). Your voice audio is sent to ElevenLabs to turn
              speech into text and text into speech. We have opted out of
              ElevenLabs using our data to train or improve its models.
            </li>
            <li>
              <strong>Anthropic</strong> — AI language model (Claude).
              Your chat transcripts are transmitted to Anthropic. Anthropic
              does not use API data to train models by default.
            </li>
            <li>
              <strong>Stripe</strong> — payment processing. Subject to
              Stripe's own privacy policy and terms.
            </li>
            <li>
              <strong>Cloudflare</strong> — hosting and network
              infrastructure. All traffic passes through Cloudflare's
              servers.
            </li>
            <li>
              <strong>Mandrill (Mailchimp)</strong> — email delivery.
              Your email address is shared with Mandrill to send
              account-related messages such as password resets.
            </li>
            {isPronunciationCheckEnabled(features ?? undefined) && (
              <li>
                <strong>Microsoft Azure Cognitive Services</strong> —
                pronunciation assessment. When pronunciation feedback is
                enabled on your account, your spoken audio is sent to
                Microsoft Azure for phoneme-level scoring. Azure does not
                retain this data beyond the duration of the API call.
              </li>
            )}
          </ul>
        </section>

        <section>
          <h2>9. Disclaimer of warranties</h2>
          <p>
            Iris is provided <strong>"as is"</strong> without warranties of
            any kind, express or implied. We do not warrant that the service
            will be uninterrupted, error-free, or that any AI output will be
            accurate. To the maximum extent permitted by law, we disclaim all
            implied warranties including merchantability and fitness for a
            particular purpose.
          </p>
        </section>

        <section>
          <h2>10. Limitation of liability</h2>
          <p>
            To the fullest extent permitted by applicable law, our total
            liability to you for any claim arising from these terms or your
            use of Iris will not exceed the amount you paid us in the 12
            months preceding the claim. We will not be liable for indirect,
            incidental, consequential, or punitive damages.
          </p>
        </section>

        <section>
          <h2>11. Termination</h2>
          <p>
            You may stop using Iris at any time. To delete your account and
            associated data, use Delete account in Settings, or email{' '}
            <a href="mailto:support@askiris.chat">support@askiris.chat</a> and we
            will delete it within 30 days. Note that some data
            may be retained for legal or fraud-prevention purposes as permitted
            by law.
          </p>
          <p>
            We may terminate or suspend access to Iris at any time for any
            reason. Unused credits at time of termination due to our breach are
            refundable on request.
          </p>
        </section>

        <section>
          <h2>12. Changes</h2>
          <p>
            We may update these terms from time to time. We will notify you of
            material changes by email or by displaying a notice in the app.
            Continued use after the effective date constitutes acceptance. If
            you do not agree to updated terms, stop using Iris and request
            account deletion.
          </p>
        </section>

        <section>
          <h2>13. Governing law</h2>
          <p>
            These terms are governed by the laws of the State of Arizona,
            United States, without regard to conflict-of-law principles.
            Disputes will be resolved in the state or federal courts located in
            Maricopa County, Arizona, and you consent to personal jurisdiction
            there.
          </p>
        </section>

        <section>
          <h2>14. Contact</h2>
          <p>
            Questions about these terms:{' '}
            <a href="mailto:support@askiris.chat">support@askiris.chat</a>
          </p>
        </section>

        <section>
          <h2>15. Third-party data credits</h2>
          <p>
            Inflection data used in the word study feature is sourced from
            Wiktionary contributors, via kaikki.org, and is licensed under the{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">
              Creative Commons Attribution-ShareAlike 4.0 International License (CC BY-SA 4.0)
            </a>.{' '}
            Original data: <a href="https://kaikki.org/dewiktionary/rawdata.html" target="_blank" rel="noopener noreferrer">
              kaikki.org/dewiktionary/rawdata.html
            </a>
          </p>
          <p>
            Example sentences used in exercises are sourced from{' '}
            <a href="https://tatoeba.org" target="_blank" rel="noopener noreferrer">
              Tatoeba
            </a>{' '}
            and are licensed under the{' '}
            <a href="https://creativecommons.org/licenses/by/2.0/fr/" target="_blank" rel="noopener noreferrer">
              Creative Commons Attribution 2.0 France License (CC BY 2.0 FR)
            </a>.{' '}
            Individual sentences may be CC0 where so indicated by their contributor.
          </p>
        </section>

        <footer className="legal-footer">
          <a href="/privacy">Privacy Policy</a>
          {' · '}
          <a href="/">Back to Iris</a>
        </footer>
      </div>
    </main>
  )
}
