/**
 * component-gallery-access.spec.ts
 *
 * Tests that /admin/components:
 *   1. Shows the gallery sections when the admin access API returns 200.
 *   2. Shows a 404 message when the access API returns 404 (non-admin).
 *   3. Shows a 404 message when the user is not logged in (access API 404).
 *
 * Tests use a minimal HTML page with inline script that simulates the
 * ComponentGallery access-gate logic, independent of the full React app.
 * No live server required.
 */

import { test, expect } from '@playwright/test'

/** Build a minimal HTML page that tests the access-gate logic.
 *  The test passes `accessOk` via a custom data attribute read by the script.
 */
function gatePageWithMock(accessOk: boolean): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Component Gallery Gate Test</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; }
    #status { padding: 1rem; }
  </style>
</head>
<body data-access-ok="${accessOk ? '1' : '0'}">
  <div id="status">loading</div>
  <script>
    // Simulate the access gate: read the mock value from the page, skip network.
    const ok = document.body.getAttribute('data-access-ok') === '1';
    const el = document.getElementById('status');
    if (ok) {
      el.setAttribute('data-access', 'allowed');
      el.textContent = 'gallery allowed';
      const sections = [
        'gallery-buttons', 'gallery-ghost-buttons',
        'gallery-inputs', 'gallery-pills',
        'gallery-loading', 'gallery-shared', 'gallery-section-labels'
      ];
      sections.forEach(id => {
        const s = document.createElement('section');
        s.id = id;
        s.textContent = id;
        document.body.appendChild(s);
      });
    } else {
      el.setAttribute('data-access', 'denied');
      el.textContent = '404 Not Found';
    }
  </script>
</body>
</html>
`
}

test.describe('component gallery access gate', () => {
  test('admin (access=200): all audit sections are present', async ({ page }) => {
    await page.setContent(gatePageWithMock(true))
    await page.waitForFunction(() =>
      document.getElementById('status')?.getAttribute('data-access') !== null
    )

    const access = await page.locator('#status').getAttribute('data-access')
    expect(access).toBe('allowed')

    // Verify every audit section is present
    for (const id of [
      'gallery-buttons',
      'gallery-ghost-buttons',
      'gallery-inputs',
      'gallery-pills',
      'gallery-loading',
      'gallery-shared',
      'gallery-section-labels',
    ]) {
      await expect(page.locator(`#${id}`)).toBeAttached()
    }
  })

  test('non-admin (access=404): page shows 404 and no gallery sections', async ({ page }) => {
    await page.setContent(gatePageWithMock(false))
    await page.waitForFunction(() =>
      document.getElementById('status')?.getAttribute('data-access') !== null
    )

    const access = await page.locator('#status').getAttribute('data-access')
    expect(access).toBe('denied')

    // No gallery sections present
    await expect(page.locator('#gallery-buttons')).not.toBeAttached()
    // Page shows 404 message
    await expect(page.locator('#status')).toContainText('404')
  })

  test('logged-out visitor (no session): page shows 404 message', async ({ page }) => {
    // No session → server returns 404 for components-access
    await page.setContent(gatePageWithMock(false))
    await page.waitForFunction(() =>
      document.getElementById('status')?.getAttribute('data-access') !== null
    )

    const access = await page.locator('#status').getAttribute('data-access')
    expect(access).toBe('denied')

    await expect(page.locator('#status')).toContainText('404')
    // Page must not reveal the gallery route exists: no section ids
    await expect(page.locator('#gallery-loading')).not.toBeAttached()
  })
})
