export type AutomationTrigger =
  | 'shift-starting'
  | 'shift-started'
  | 'shift-ended'
  | 'break-started'
  | 'task-overdue'
  | 'briefing-updated'
  | 'incident-created'
  | 'occupancy-changed'
  | 'event-phase-changed'
  | 'runtime-check'
  | 'platform-check'
  | 'data-check'
  | 'account-pending'
  | 'event-starting'
  | 'event-ended'

export type AutomationAction =
  | 'notify-user'
  | 'notify-responsible'
  | 'notify-admin'
  | 'create-task'
  | 'create-alert'
  | 'reset-briefing-confirmation'
  | 'escalate-incident'

export type AutomationAudience='admin'|'responsible'|'staff'|'affected'|'all'
export type AutomationChannel='in_app'|'push'|'email'

export interface AutomationRule {
  automationKey:string
  label:string
  description:string
  enabled:boolean
  trigger:AutomationTrigger|string
  action:AutomationAction|string
  delayMinutes:number
  reminderMinutes?:number|null
  escalationMinutes?:number|null
  audience:AutomationAudience|string
  channels:AutomationChannel[]|string[]
  autoAction:boolean
  auditEnabled:boolean
  cooldownMinutes:number
  maxRetries:number
  settings:Record<string,unknown>
  lastRunAt?:string|null
  eventId?:string|null
  workplaceId?:string|null
}

// Keep the God Mode proposal within the stored delay_minutes constraint.
export const maxAutomationDelayMinutes=43_200
export function parseAutomationDelayMinutes(value:string):number|null{
  if(!/^[0-9]{1,5}$/.test(value))return null
  const minutes=Number(value)
  return minutes<=maxAutomationDelayMinutes?minutes:null
}
