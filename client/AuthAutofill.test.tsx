// @vitest-environment jsdom
// <!-- @scry.entry
// id: code.iris-auth-autofill-test~0a6e7c44
// kind: code
// status: active
// weight: 0.4
// tags: ["topic:password-autofill", "password-autofill", "topic:auth", "auth", "test", "iris"]
// summary: >
//   Regression test for password-manager hints on Iris sign-in and sign-up:
//   the account field is type=email with autoComplete=username, passwords are
//   current-password / new-password. Also: autocomplete username, iOS
//   password AutoFill, iCloud Keychain, SignInPage, SignUpPage.
// rationale: Keeps the account-field hint that iOS AutoFill pairs with the password.
// applies: editing SignInPage or SignUpPage, changing auth form fields
// seeded_questions:
//   - "What autocomplete does the Iris sign-in email field use?"
//   - "iris autocomplete username test"
// @scry.entry.end -->
import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import SignInPage from './SignInPage'
import SignUpPage from './SignUpPage'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('auth autofill hints', () => {
  it('sign-in: email field is username, password is current-password', () => {
    const { container } = render(<SignInPage />)
    const email = container.querySelector('#si-email') as HTMLInputElement
    expect(email.type).toBe('email')
    expect(email.getAttribute('autocomplete')).toBe('username')
    const pw = container.querySelector('input[type="password"]') as HTMLInputElement
    expect(pw.getAttribute('autocomplete')).toBe('current-password')
  })

  it('sign-up: email field is username, password is new-password', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    const { container } = render(<SignUpPage />)
    const email = container.querySelector('#su-email') as HTMLInputElement
    expect(email.type).toBe('email')
    expect(email.getAttribute('autocomplete')).toBe('username')
    const pw = container.querySelector('input[type="password"]') as HTMLInputElement
    expect(pw.getAttribute('autocomplete')).toBe('new-password')
  })
})
