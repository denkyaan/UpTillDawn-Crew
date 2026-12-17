/** Accept a complete, bounded route estimate from either app runtime.
 * Zero distance must be explicit, not inferred from a missing provider field. */
export function parseDriverRouteEstimate(properties:unknown){
 if(!properties||typeof properties!=='object')return null
 const {time,distance}=properties as {time?:unknown;distance?:unknown}
 if(typeof time!=='number'||!Number.isFinite(time)||time<0||time>1440*60||
    typeof distance!=='number'||!Number.isFinite(distance)||distance<0||distance>2000*1000)return null
 return {minutes:Math.max(1,Math.ceil(time/60)),kilometers:Math.round(distance/10)/100}
}
