import type {RoleRuleRole,RoleUiRule} from './role-ui'

const conditions=new Set(['always','assigned_event','assigned_workplace_role','event_active','shift_active','never'])

/** A partial or contradictory refresh must not retire confirmed navigation. */
export function readRoleUiRuleSnapshot(value:unknown,role:RoleRuleRole):RoleUiRule[]|null{
 if(!Array.isArray(value))return null
 const features=new Set<string>()
 const rows:RoleUiRule[]=[]
 for(const raw of value){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
  const {role:rowRole,feature_key,label,group_key,enabled,visible,condition_key,sort_order}=raw as Record<string,unknown>
  if(rowRole!==role||typeof feature_key!=='string'||!feature_key.trim()||features.has(feature_key)||
     typeof label!=='string'||typeof group_key!=='string'||typeof enabled!=='boolean'||typeof visible!=='boolean'||
     typeof condition_key!=='string'||!conditions.has(condition_key)||typeof sort_order!=='number'||!Number.isSafeInteger(sort_order))return null
  features.add(feature_key)
  // The shell uses navigation fields only; editor settings stay server-side.
  rows.push({role,feature_key,label,group_key,enabled,visible,condition_key:condition_key as RoleUiRule['condition_key'],sort_order})
 }
 return rows
}
