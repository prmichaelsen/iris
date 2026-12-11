/** Shared types for the admin weblab dashboard. */

export interface Treatment {
  key: string
  allocation_bp: number
}

export interface Override {
  email: string
  treatment: string
  granted_at: string
}

export interface AuditEntry {
  at: string
  by: string
  field: string
  old: string | null
  new: string | null
}

export interface Weblab {
  key: string
  description: string
  state: string
  ramp_bp: number
  kill_switch: boolean
  default_treatment: string | null
  rollout_next_step_at: string | null
  override_count: number
  treatments: Treatment[]
  overrides?: Override[]
  audit?: AuditEntry[]
}

export const RAMP_STEPS = [0, 100, 500, 1000, 2500, 5000, 6250, 7500, 8750, 10000]

export const STATE_LABELS: Record<string, string> = {
  off: 'Off',
  experiment: 'Experiment',
  experiment_hold: 'Holding',
  launch: 'Launching',
  full: 'Full',
  paused: 'Paused',
  killed: 'Killed',
}

export const EXP_STEPS = [100, 500, 1000, 2500, 5000]
export const LAUNCH_STEPS = [5000, 6250, 7500, 8750, 10000]
export const SPLIT_COLORS = [
  'var(--muted)', 'var(--accent)', '#7f9a6a', '#d1a24a', '#8a7fb0',
]

export function pct(bp: number): string {
  const v = bp / 100
  return (v % 1 ? v.toFixed(1) : String(v)) + '%'
}

export function shortTreatment(t: string): string {
  return t === 'control' ? 'C' : t
}

export function effectiveState(w: Weblab): string {
  return w.kill_switch ? 'killed' : w.state
}

export function nextStepNote(w: Weblab): string {
  if (w.kill_switch) return ''
  if (w.state === 'experiment') {
    const n = EXP_STEPS.find((x) => x > w.ramp_bp)
    return n ? `Next auto step: ${pct(n)} in 24 h.` : 'Holds at 50% for evaluation next.'
  }
  if (w.state === 'launch') {
    const m = LAUNCH_STEPS.find((x) => x > w.ramp_bp)
    return m ? `Next auto step: ${pct(m)} in 48 h.` : ''
  }
  if (w.state === 'paused') return 'Auto-ramp is paused.'
  if (w.state === 'experiment_hold') return 'Holding for evaluation. Launch to keep ramping.'
  return ''
}

export type RolloutAction = 'start' | 'pause' | 'resume' | 'launch' | 'kill' | 'restore' | 'ramp'

export interface ActionDef {
  id: RolloutAction
  label: string
  affectsUsers: boolean
}

export function availableActions(w: Weblab): ActionDef[] {
  const actions: ActionDef[] = []
  if (w.kill_switch) {
    actions.push({ id: 'restore', label: 'Restore', affectsUsers: true })
  } else {
    if (w.state === 'off') actions.push({ id: 'start', label: 'Start experiment', affectsUsers: true })
    if (w.state === 'experiment' || w.state === 'launch') actions.push({ id: 'pause', label: 'Pause auto-ramp', affectsUsers: false })
    if (w.state === 'paused') actions.push({ id: 'resume', label: 'Resume', affectsUsers: false })
    if (w.state === 'experiment_hold') actions.push({ id: 'launch', label: 'Launch', affectsUsers: true })
    actions.push({ id: 'kill', label: 'Kill', affectsUsers: true })
  }
  return actions
}

export function confirmMessage(w: Weblab, action: RolloutAction, rampBp?: number): string {
  switch (action) {
    case 'start': return `Start ${w.key} at 1% of users? It ramps automatically: 1, 5, 10, 25, 50%.`
    case 'pause': return `Pause auto-ramp for ${w.key}? Users stay at ${pct(w.ramp_bp)}.`
    case 'resume': return `Resume auto-ramp for ${w.key} from ${pct(w.ramp_bp)}?`
    case 'launch': return `Launch ${w.key}? It ramps 50, 62.5, 75, 87.5, 100%.`
    case 'kill': return `Kill ${w.key}? Everyone, including overrides, loses the feature immediately.`
    case 'restore': return `Restore ${w.key} to ${STATE_LABELS[w.state]} at ${pct(w.ramp_bp)}?`
    case 'ramp': return `Set ${w.key} to ${pct(rampBp ?? 0)} of users? This changes what real users see.`
    default: return ''
  }
}
