export type ObservedAutomationRule={
 automation_key:string
 label:string
 description:string
 enabled:boolean
 last_run_at?:string|null
}

/** A complete list may be empty; malformed or contradictory rows are not a confirmed status. */
export function confirmedGodAutomationRules(value:unknown):value is ObservedAutomationRule[]{
 if(!Array.isArray(value))return false
 const keys=new Set<string>()
 return value.every(candidate=>{
  if(!candidate||typeof candidate!=='object'||Array.isArray(candidate))return false
  const row=candidate as Record<string,unknown>
  if(typeof row.automation_key!=='string'||!/^[a-z0-9_-]{1,120}$/.test(row.automation_key)||keys.has(row.automation_key)||
     typeof row.label!=='string'||typeof row.description!=='string'||typeof row.enabled!=='boolean')return false
  if(row.last_run_at!==undefined&&row.last_run_at!==null&&typeof row.last_run_at!=='string')return false
  keys.add(row.automation_key)
  return true
 })
}
