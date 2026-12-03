export const AUTOMATION_HEALTH_WINDOW_MS=15*60_000
export function makerAutomationHealth(enabled:boolean,lastRunAt:unknown,observedAt:number){
 if(!enabled)return 'disabled'
 if(lastRunAt===null||lastRunAt===undefined)return 'unchecked'
 if(typeof lastRunAt!=='string'||!Number.isFinite(observedAt))return 'unavailable'
 const lastCheck=Date.parse(lastRunAt)
 if(!Number.isFinite(lastCheck)||lastCheck>observedAt)return 'unavailable'
 return observedAt-lastCheck>AUTOMATION_HEALTH_WINDOW_MS?'stale':'recent'
}
