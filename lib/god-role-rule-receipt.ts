import type { RoleUiRule,RoleRuleRole } from "./role-ui.ts"
const conditionKeys=new Set(["always","assigned_event","assigned_workplace_role","event_active","shift_active","never"])

export function readGodRoleRules(data:unknown,role:RoleRuleRole):RoleUiRule[]|null{
 if(!Array.isArray(data))return null
 const keys=new Set<string>()
 for(const row of data){
  if(!row||typeof row!=="object"||Array.isArray(row)||row.role!==role||
   typeof row.feature_key!=="string"||row.feature_key.length===0||keys.has(row.feature_key)||
   typeof row.label!=="string"||typeof row.group_key!=="string"||
   typeof row.visible!=="boolean"||typeof row.enabled!=="boolean"||
   !conditionKeys.has(row.condition_key)||!Number.isSafeInteger(row.sort_order))return null
  keys.add(row.feature_key)
 }
 return data
}

export const GOD_ROLE_SAVE_UNCONFIRMED="Opslaan kon niet worden bevestigd. Vernieuw de status voordat je opnieuw opslaat."
export function normalizeGodRoleRules(rows:RoleUiRule[],role:RoleRuleRole):RoleUiRule[]|null{
 if(!readGodRoleRules(rows,role))return null
 return rows.map((row,index)=>({...row,sort_order:(index+1)*10}))
}

function sameJson(left:unknown,right:unknown):boolean{
 if(left===right)return true
 if(Array.isArray(left)||Array.isArray(right))return Array.isArray(left)&&Array.isArray(right)&&
  left.length===right.length&&left.every((entry,index)=>sameJson(entry,right[index]))
 if(left===null||right===null||typeof left!=="object"||typeof right!=="object")return false
 const a=left as Record<string,unknown>,b=right as Record<string,unknown>
 const keys=Object.keys(a)
 return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&sameJson(a[key],b[key]))
}

export function findConfirmedGodRoleRules(data:unknown,role:RoleRuleRole,expected:RoleUiRule[]):RoleUiRule[]|null{
 const rows=readGodRoleRules(data,role)
 if(!rows)return null
 const lookup=new Map(rows.map(row=>[row.feature_key,row]))
 const confirmed:RoleUiRule[]=[]
 for(const desired of expected){
  const actual=lookup.get(desired.feature_key)
  if(!actual||actual.label!==desired.label||actual.group_key!==desired.group_key||
   actual.visible!==desired.visible||actual.enabled!==desired.enabled||
   actual.condition_key!==desired.condition_key||actual.sort_order!==desired.sort_order||
   (desired.settings!==undefined&&!sameJson(actual.settings,desired.settings)))return null
  confirmed.push(actual)
 }
 return confirmed
}
