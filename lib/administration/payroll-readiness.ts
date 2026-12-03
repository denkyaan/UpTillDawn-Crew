export const PAYROLL_EXPORT_LIMIT=10_000

export const PAYROLL_READINESS_STATES=['ready','no_approved','no_sessions','correction_required','too_large'] as const
export type PayrollReadinessState=(typeof PAYROLL_READINESS_STATES)[number]
export type PayrollReadiness={
 state:PayrollReadinessState
 approved:number
 submitted:number
 rejected:number
 sessions:number
}

const isCount=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0

/** Fail closed: only a complete, internally consistent event summary enables CSV. */
export function parsePayrollReadiness(value:unknown):PayrollReadiness|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const {state,approved,submitted,rejected,sessions}=value as Record<string,unknown>
 if(typeof state!=='string'||!PAYROLL_READINESS_STATES.some(known=>known===state)||
  !isCount(approved)||!isCount(submitted)||!isCount(rejected)||!isCount(sessions))return null
 if(state==='no_approved'?approved!==0:approved===0)return null
 if(state==='ready'?(sessions===0||sessions>PAYROLL_EXPORT_LIMIT):sessions!==0)return null
 return {state:state as PayrollReadinessState,approved,submitted,rejected,sessions}
}
