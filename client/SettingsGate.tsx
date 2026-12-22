/**
 * SettingsGate — gates one Settings section or control behind its own weblab.
 *
 * Wrap a section: <SettingsGate feature="iris-foo" features={features}>…</SettingsGate>.
 * The children render only when that feature is in treatment T1 for the user;
 * otherwise nothing renders and the rest of the page is untouched. With no
 * `feature`, the children always render (a section with no weblab).
 * To gate a new section: add its migration + FEATURE_KEYS_FOR_CLIENT entry,
 * then wrap it. No other section needs to change.
 */

import type { ReactNode } from 'react'
import { isFeatureOn, type FeatureBundle } from './barge-in'

export function SettingsGate({
  feature, features, children,
}: {
  feature?: string
  features?: FeatureBundle
  children: ReactNode
}) {
  if (feature && !isFeatureOn(features, feature)) return null
  return <>{children}</>
}
