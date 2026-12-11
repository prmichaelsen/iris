/**
 * Tests that FEATURE_GATED_TOOLS drives getTools correctly and that
 * every gated tool is actually excluded/included as expected.
 *
 * This test fails when a new tool is added to FEATURE_GATED_TOOLS
 * but getTools does not gate it (or when the mapping is malformed).
 */
import { describe, it, expect } from 'vitest'
import { FEATURE_GATED_TOOLS, getTools } from '../../worker/tools/index'

const mockLang = { code: 'deu', name: 'Deutsch', english: 'German' }

describe('FEATURE_GATED_TOOLS', () => {
  it('every entry has a non-empty tool name and feature key', () => {
    for (const [tool, feat] of Object.entries(FEATURE_GATED_TOOLS)) {
      expect(tool.length, `tool name "${tool}" must be non-empty`).toBeGreaterThan(0)
      expect(feat.length, `feature key for "${tool}" must be non-empty`).toBeGreaterThan(0)
    }
  })

  it('gated tools are excluded when their feature is not in enabledFeatures', () => {
    const tools = getTools(mockLang, new Set())
    const toolNames = tools.map((t) => t.name)
    for (const toolName of Object.keys(FEATURE_GATED_TOOLS)) {
      expect(
        toolNames.includes(toolName),
        `${toolName} must be absent when no features enabled`,
      ).toBe(false)
    }
  })

  it('gated tools are included when their feature IS in enabledFeatures', () => {
    const allFeatures = new Set(Object.values(FEATURE_GATED_TOOLS))
    const tools = getTools(mockLang, allFeatures)
    const toolNames = tools.map((t) => t.name)
    for (const toolName of Object.keys(FEATURE_GATED_TOOLS)) {
      expect(
        toolNames.includes(toolName),
        `${toolName} must be present when its feature is enabled`,
      ).toBe(true)
    }
  })

  it('enabling one gated feature does not unlock a different gated tool', () => {
    const entries = Object.entries(FEATURE_GATED_TOOLS)
    if (entries.length < 2) return // only meaningful with 2+ gated tools
    for (const [toolName, featureKey] of entries) {
      // Enable only the OTHER features, not this tool's feature.
      const otherFeatures = new Set(
        entries
          .filter(([, f]) => f !== featureKey)
          .map(([, f]) => f),
      )
      const tools = getTools(mockLang, otherFeatures)
      const toolNames = tools.map((t) => t.name)
      expect(
        toolNames.includes(toolName),
        `${toolName} must be absent when only other features are enabled`,
      ).toBe(false)
    }
  })
})
