import { describe, it, expect } from 'vitest'
import { fillBlankTool } from '../../worker/tools/fill-blank'

describe('fill_blank tool descriptor', () => {
  const description = fillBlankTool.tool.description

  it('does not describe itself as a grammar exercise', () => {
    expect(description.toLowerCase()).not.toContain('grammar exercise')
  })

  it('does not say to use it for grammar practice', () => {
    // Guard: "Use when the user wants to practice grammar" is the old text.
    // The regex looks for "use when" closely followed by "grammar" (≤30 chars gap).
    expect(description).not.toMatch(/use when.{0,30}grammar/i)
  })

  it('says it is for vocabulary practice', () => {
    expect(description.toLowerCase()).toContain('vocabular')
  })

  it('explicitly directs grammar requests elsewhere', () => {
    // Description should warn Iris off grammar with this tool
    expect(description.toLowerCase()).toMatch(/not.*(use|for).*grammar|grammar.*not/i)
  })
})
