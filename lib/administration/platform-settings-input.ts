// An omitted or cleared percentage is not an explicit decision to use 0%.
export function parseFeatureRolloutPercentage(raw:unknown):number{
 if(typeof raw!=='string'||!raw.trim())throw Error('Invalid rollout percentage')
 const percentage=Number(raw)
 if(!Number.isInteger(percentage)||percentage<0||percentage>100)throw Error('Invalid rollout percentage')
 return percentage
}
