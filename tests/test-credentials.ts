/**
 * Test credentials come from the environment, never from the repo (it is public).
 *
 *   reflect secret exec IRIS_SESSION_COOKIE=iris.e2e_session_cookie -- npx playwright test ...
 *   reflect secret exec IRIS_UAT_PASSWORD=iris.uat_password -- npx playwright test -c <uat config>
 *
 * A missing variable makes the sign-in fail; it never falls back to a shared value.
 */
import { randomUUID } from 'crypto'

/** Session cookie of the shared E2E account. Empty when IRIS_SESSION_COOKIE is unset. */
export const SESSION_COOKIE = process.env.IRIS_SESSION_COOKIE ?? ''

/** Password of the persistent UAT accounts. Random (so sign-in fails) when unset. */
export const UAT_PASSWORD = process.env.IRIS_UAT_PASSWORD ?? `unset-${randomUUID()}`

/** Password for an account created by one test run and never signed into again. */
export function throwawayPassword(): string {
  return `Tp-${randomUUID()}`
}

/** Lets API sign-in and sign-up from our own scripts skip the bot check. */
export const AUTOMATION_HEADERS: Record<string, string> = process.env.IRIS_AUTOMATION_SECRET
  ? { 'X-Iris-Automation': process.env.IRIS_AUTOMATION_SECRET }
  : {}
