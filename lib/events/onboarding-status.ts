export const onboardingStepKeys=['briefing','safety','map','workplace','responsible','inventory'] as const
const finalStep='confirmed'
const knownSteps=new Set<string>([...onboardingStepKeys,finalStep])

// These are the current, effective steps from the signed status function, not
// historic acknowledgements. Incomplete or contradictory proof is not progress.
export function parseRequiredOnboardingStatus(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const data=value as Record<string,unknown>
 if(data.required!==true||typeof data.ready!=='boolean'||typeof data.briefingsCurrent!=='boolean'||
    !Array.isArray(data.completed)||data.requiredCount!==knownSteps.size||
    data.completedCount!==data.completed.length)return null
 const completed=new Set<string>()
 for(const step of data.completed){
  if(typeof step!=='string'||!knownSteps.has(step)||completed.has(step))return null
  completed.add(step)
 }
 if(!data.briefingsCurrent&&completed.has('briefing'))return null
 if(data.ready!==completed.has(finalStep))return null
 if(data.ready&&(!data.briefingsCurrent||!onboardingStepKeys.every(step=>completed.has(step))))return null
 completed.delete(finalStep)
 return {completed,ready:data.ready,briefingsCurrent:data.briefingsCurrent}
}
