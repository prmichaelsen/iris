/**
 * Live check of the reset page on askiris.chat. Needs a reset link that was
 * just emailed (IRIS_RESET_LINK) and the password to set (IRIS_NEW_PASSWORD).
 * Screenshots the page at four screen sizes, sets the password, then opens the
 * same link again and expects the "does not work" screen.
 */
import { test, expect, chromium } from '@playwright/test'
import path from 'path'

const LINK = process.env.IRIS_RESET_LINK ?? ''
const PASSWORD = process.env.IRIS_NEW_PASSWORD ?? ''
const OUT = path.join(import.meta.dirname, 'screenshots/password-reset')
const SIZES = { phone: [390, 844], desktop: [1440, 900], portrait: [1080, 1920], ultrawide: [3440, 1440] } as const

test('the emailed link sets a new password, once', async () => {
  test.skip(!LINK || !PASSWORD, 'IRIS_RESET_LINK and IRIS_NEW_PASSWORD are not set')
  test.setTimeout(90_000)
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  const shoot = async (name: string) => {
    for (const [size, [width, height]] of Object.entries(SIZES)) {
      await page.setViewportSize({ width, height })
      await page.screenshot({ path: path.join(OUT, `${name}-${size}.png`) })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }

  await page.goto(LINK)
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await shoot('form')
  await page.fill('#rp-pw', PASSWORD)
  await page.fill('#rp-pw2', `${PASSWORD}x`)
  await page.getByRole('button', { name: 'Set new password' }).click()
  await expect(page.getByText('The two passwords do not match.')).toBeVisible()
  await page.fill('#rp-pw2', PASSWORD)
  await page.getByRole('button', { name: 'Set new password' }).click()
  await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible()
  await shoot('done')

  await page.goto(LINK)
  await page.fill('#rp-pw', PASSWORD)
  await page.fill('#rp-pw2', PASSWORD)
  await page.getByRole('button', { name: 'Set new password' }).click()
  await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible()
  await shoot('bad-link')
  await page.getByRole('link', { name: 'Send a new link' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
  await browser.close()
})
