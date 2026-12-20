// An omitted or cleared percentage is not an explicit decision to use 0%.
export function parseFeatureRolloutPercentage(form:FormData):number{
 const values=form.getAll('rollout_percentage')
 const raw=values[0]
 if(values.length!==1||typeof raw!=='string'||!/^\d+$/.test(raw.trim()))throw Error('Invalid rollout percentage')
 const percentage=Number(raw)
 if(percentage>100)throw Error('Invalid rollout percentage')
 return percentage
}
