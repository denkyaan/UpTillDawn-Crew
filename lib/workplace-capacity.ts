export interface WorkplaceCapacity {
  workplaceId: string
  minimumStaff: number
  targetStaff: number
  maximumStaff?: number | null
}

export type StaffingState = 'understaffed' | 'target' | 'overstaffed'

export function workplaceStaffingState(capacity: WorkplaceCapacity, assignedStaff: number): StaffingState {
  if (!workplaceCapacityIsValid(capacity) || !Number.isSafeInteger(assignedStaff) || assignedStaff < 0) return 'understaffed'
  if (assignedStaff < capacity.minimumStaff) return 'understaffed'
  if (capacity.maximumStaff != null && assignedStaff > Math.max(capacity.minimumStaff, capacity.maximumStaff)) return 'overstaffed'
  return 'target'
}

export function staffNeededForTarget(capacity: WorkplaceCapacity, assignedStaff: number): number {
  if (!workplaceCapacityIsValid(capacity) || !Number.isSafeInteger(assignedStaff) || assignedStaff < 0) return 0
  return Math.max(0, capacity.targetStaff - assignedStaff)
}

export function workplaceCapacityIsValid(capacity: WorkplaceCapacity): boolean {
  return Boolean(capacity.workplaceId?.trim()) &&
    Number.isSafeInteger(capacity.minimumStaff) && capacity.minimumStaff >= 0 &&
    Number.isSafeInteger(capacity.targetStaff) && capacity.targetStaff >= capacity.minimumStaff &&
    (capacity.maximumStaff == null || (Number.isSafeInteger(capacity.maximumStaff) && capacity.maximumStaff >= capacity.targetStaff))
}

// PostgreSQL's expected capacity rejection is safe to translate. Never pass
// arbitrary database messages, details or identifiers through to the screen.
export function workplaceCapacityError(error:{code?:unknown;message?:unknown}|null|undefined){
 if(error?.code!=='P0001')return null
 const notice='Maximumbezetting van deze werkplek wordt overschreden.'
 return error.message===notice||error.message==='Maximumbezetting wordt door de ruil overschreden.'?notice:null
}
