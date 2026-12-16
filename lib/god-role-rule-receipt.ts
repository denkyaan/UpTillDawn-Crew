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
