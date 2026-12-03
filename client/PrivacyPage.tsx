/**
 * Privacy Policy page — iris
 *
 * Served at /privacy. No auth required (linked from sign-up form).
 * Marked DRAFT until originator approves and removes the banner.
 */

export default function PrivacyPage() {
  return (
    <main className="legal-page">
      <div className="legal-content">
        <header className="legal-header">
          <a href="/" className="legal-back">← Iris</a>
          <h1>Privacy Policy</h1>
          <p className="legal-date">Last updated: December 3, 2026</p>
        </header>

        <section>
          <h2>1. Who we are</h2>
          <p>
            Iris is operated by patryc LLC
            ("<strong>we</strong>," "<strong>us</strong>," or
            "<strong>our</strong>"). This policy explains what personal data we
            collect when you use the Iris language tutoring service at{' '}
            <strong>askiris.site</strong>, how we use it, who we share it with,
            and your rights.
          </p>
        </section>

        <section>
          <h2>2. What we collect</h2>

          <h3>Account data</h3>
          <p>
            When you create an account: your email address and a salted hash
            of your password. We never store your password in readable form.
          </p>

          <h3>Conversation data</h3>
          <p>
            Text transcripts of your conversations with Iris are stored in our
            database to provide conversation history and continuity between
            sessions. <strong>Voice audio is not stored.</strong> Audio you
            record is transmitted directly to ElevenLabs for speech-to-text
            processing and is not retained by us after transcription.
            Similarly, text sent to ElevenLabs for speech synthesis is not
            retained as audio on our side.
          </p>

          <h3>Learning progress</h3>
          <p>
            Vocabulary progress, quiz results, quest completions, and similar
            learning data are stored to track your progress over time.
          </p>

          <h3>Billing data</h3>
          <p>
            We store your credit balance, credit purchase history, and usage
            records (how many credits each conversation turn consumed). We also
            store a Stripe customer ID that links your account to your payment
            profile at Stripe. We do <strong>not</strong> store payment card
            numbers; those are handled entirely by Stripe.
          </p>

          <h3>Pen pal letters</h3>
          <p>
            If you use the pen pal feature, the AI-generated German letters and
            your replies are stored in our database.
          </p>

          <h3>Technical data</h3>
          <p>
            Standard web server and Cloudflare logs may include your IP
            address, browser/device type, and pages visited, used for
            security, debugging, and performance monitoring. We do not build
            behavioral profiles from this data.
          </p>
        </section>

        <section>
          <h2>3. How we use your data</h2>
          <ul>
            <li>To provide the Iris tutoring service and your conversation history.</li>
            <li>To process payments and manage your credit balance.</li>
            <li>To send account-related transactional emails (confirmations,
              receipts, security notices).</li>
            <li>To monitor for abuse, fraud, and security threats.</li>
            <li>To improve the service, including fixing bugs and understanding
              usage patterns.</li>
          </ul>
          <p>
            We do not sell your personal data. We do not use your data for
            behavioral advertising.
          </p>
        </section>

        <section>
          <h2>4. Third-party processors</h2>
          <p>
            We share data with the following services to operate Iris. Each is
            a data processor acting on our behalf, except where noted.
          </p>

          <table className="legal-table">
            <thead>
              <tr>
                <th>Service</th>
                <th>What we share</th>
                <th>Their policy</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>ElevenLabs</td>
                <td>Voice audio (STT), response text (TTS)</td>
                <td><a href="https://elevenlabs.io/privacy" target="_blank" rel="noopener">elevenlabs.io/privacy</a></td>
                <td>Trains on API audio by default (verified against <a href="https://elevenlabs.io/privacy" target="_blank" rel="noopener">elevenlabs.io/privacy</a> and <a href="https://elevenlabs.io/docs/help-center/legal/is-my-data-used-to-improve-eleven-labs-ai-models" target="_blank" rel="noopener">ElevenLabs data-use help page</a>, 2026-12-03). Account holders can opt out in ElevenLabs account settings (profile → Terms and Privacy → Data use → "Improve the models for everyone"). The opt-out is forward-looking only.</td>
              </tr>
              <tr>
                <td>Anthropic</td>
                <td>Chat transcript text</td>
                <td><a href="https://www.anthropic.com/legal/privacy" target="_blank" rel="noopener">anthropic.com/legal/privacy</a></td>
                <td>Does not train on API customer data by default.</td>
              </tr>
              <tr>
                <td>Stripe</td>
                <td>Payment info, email, Stripe customer ID</td>
                <td><a href="https://stripe.com/privacy" target="_blank" rel="noopener">stripe.com/privacy</a></td>
                <td>Independent data controller for payment data.</td>
              </tr>
              <tr>
                <td>Cloudflare</td>
                <td>All traffic (IP, headers, content)</td>
                <td><a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener">cloudflare.com/privacypolicy</a></td>
                <td>Data stored in US and EU data centers.</td>
              </tr>
              <tr>
                <td>Mandrill (Mailchimp)</td>
                <td>Email address, transactional email content</td>
                <td><a href="https://mailchimp.com/legal/privacy/" target="_blank" rel="noopener">mailchimp.com/legal/privacy</a></td>
                <td>DPA auto-incorporated. Used for transactional email only.</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h2>5. Data retention</h2>
          <p>
            We retain your account data, conversation history, learning
            progress, and billing records for as long as your account is
            active. We do not currently have an in-app account deletion
            feature. To request deletion of your data, email us at{' '}
            <a href="mailto:hello@askiris.site">hello@askiris.site</a>; we
            will process requests within 30 days.
          </p>
          <p>
            Some data — such as billing records needed for accounting purposes
            — may be retained after deletion as permitted by applicable law,
            typically for up to 7 years.
          </p>
          <p>
            Voice audio is not retained by us at all; it is processed
            transiently and discarded.
          </p>
        </section>

        <section>
          <h2>6. Your rights</h2>
          <p>
            Depending on where you live, you may have rights to access, correct,
            or delete the personal data we hold about you, or to object to
            certain uses. To exercise these rights, email{' '}
            <a href="mailto:hello@askiris.site">hello@askiris.site</a>. We
            will respond within 30 days.
          </p>
          <p>
            For California residents: you have the right to know what personal
            data we collect, to delete it (subject to exceptions), and not to
            be discriminated against for exercising these rights. We do not
            sell personal data.
          </p>
          <p>
            For EEA/UK residents: our lawful basis for processing is
            performance of a contract (account and service operation),
            legitimate interests (security, abuse prevention), and legal
            obligations (billing records). You may lodge a complaint with your
            local data protection authority.
          </p>
        </section>

        <section>
          <h2>7. Cookies and local storage</h2>
          <p>
            Iris sets a session cookie to keep you signed in. We do not use
            advertising cookies or third-party tracking cookies. No cookie
            consent banner is required because we use only strictly necessary
            session cookies.
          </p>
        </section>

        <section>
          <h2>8. Children's privacy</h2>
          <p>
            Iris is not directed at children under 18. We do not knowingly
            collect data from minors. If you believe a minor has created an
            account, contact us at{' '}
            <a href="mailto:hello@askiris.site">hello@askiris.site</a> and we
            will delete the account.
          </p>
        </section>

        <section>
          <h2>9. Changes to this policy</h2>
          <p>
            We may update this policy from time to time. We will notify you of
            material changes by email or in-app notice. The "last updated" date
            at the top reflects the most recent revision. Continued use of Iris
            after the effective date constitutes acceptance.
          </p>
        </section>

        <section>
          <h2>10. Contact</h2>
          <p>
            Questions, data requests, or concerns:{' '}
            <a href="mailto:hello@askiris.site">hello@askiris.site</a>
          </p>
        </section>

        <footer className="legal-footer">
          <a href="/terms">Terms of Service</a>
          {' · '}
          <a href="/">Back to Iris</a>
        </footer>
      </div>
    </main>
  )
}
