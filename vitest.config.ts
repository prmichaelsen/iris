import { defineConfig } from 'vitest/config'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

// Hard-fail if jsdom + @testing-library/react are not installed.
// Previously this silently skipped client tests; a missing dep is a
// configuration error that must be surfaced, not silently swallowed.
let missingDep: string | null = null
try { require.resolve('jsdom') } catch { missingDep = 'jsdom' }
try { require.resolve('@testing-library/react') } catch {
  missingDep = missingDep ?? '@testing-library/react'
}
if (missingDep) {
  throw new Error(
    `vitest: required test dependency '${missingDep}' is not installed. ` +
    `Run: npm install -D jsdom @testing-library/react`,
  )
}

export default defineConfig({
  test: {
    include: [
      'tests/**/*.test.ts',
      'client/**/*.test.{ts,tsx}',
    ],
    testTimeout: 30000,
  },
})
