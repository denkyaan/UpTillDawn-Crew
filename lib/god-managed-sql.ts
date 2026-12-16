import {withRequestDeadline} from './request-deadline.ts'

/** An allow-listed local metadata check, not an arbitrary SQL execution path. */
export const GOD_SQL_CHECKS=['connection','schema','migrations'] as const
export type GodSqlCheck=typeof GOD_SQL_CHECKS[number]
export const GOD_SQL_RELATIONS=[
 'admin_financial_documents','events','incidents','inventory_items','portal_role_assignments','work_sessions',
] as const

export function godSqlDiagnosticRequest(search:URLSearchParams,local:'main'|'production'){
 if(!search.has('diagnostic'))return {kind:'status'} as const
 const [check]=search.getAll('diagnostic'),[environment]=search.getAll('environment')
 if(search.size!==2||search.getAll('diagnostic').length!==1||
    search.getAll('environment').length!==1||!GOD_SQL_CHECKS.some(value=>value===check))
  return {kind:'invalid'} as const
 if(environment!==local)return {kind:'other-environment'} as const
 return {kind:'diagnostic',check:check as GodSqlCheck} as const
}

const isRow=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

export function godSqlDiagnosticResult(value:unknown,check:GodSqlCheck){
 if(!isRow(value)||value.mode!=='managed-diagnostics'||value.readOnly!==true)return null
 if(check==='connection')return value.ok===true?{ok:true}:null
 if(check==='schema'){
  if(!Array.isArray(value.relations)||value.relations.length!==GOD_SQL_RELATIONS.length)return null
  const rest=new Set<string>(GOD_SQL_RELATIONS)
  const relations=[]
  for(const entry of value.relations as unknown[]){
   if(!isRow(entry)||typeof entry.name!=='string'||typeof entry.exists!=='boolean'||!rest.delete(entry.name))return null
   relations.push({name:entry.name,exists:entry.exists})
  }
  return rest.size===0?{relations}:null
 }
 if(!Array.isArray(value.versions)||value.versions.length>20)return null
 let previous:string|undefined
 const versions=[]
 for(const version of value.versions as unknown[]){
  if(typeof version!=='string'||!/^\d{14}$/.test(version)||(previous!==undefined&&version>=previous))return null
  versions.push(version)
  previous=version
 }
 return {versions}
}

/** A failed metadata read must be distinguishable from an absent connection. */
export async function godSqlMetadataRead(
 read:(signal:AbortSignal)=>PromiseLike<{data?:unknown;error?:unknown}>,
 parent?:AbortSignal,timeout=4500,
){
 try{
  const result=await withRequestDeadline(timeout,read,parent)
  if(result?.error===null&&Object.hasOwn(result,'data'))return {confirmed:true,data:result.data} as const
 }catch{/* Interrupted metadata reads have no confirmed result. */}
 return {confirmed:false} as const
}

export function godSqlConnectionState(value:unknown){
 if(value===null||value==='')return 'not-connected'
 if(typeof value==='string'&&/^[!-~]{20,500}$/.test(value))return 'connected'
 return 'unknown'
}


export const GOD_SQL_CREDENTIAL_UNCONFIRMED='sql_credential_unconfirmed'

export function confirmedGodSqlCredentialReply(value:unknown,environment:'main'|'production'){
 return isRow(value)&&value.ok===true&&value.environment===environment
}

/** The fixed, read-only probe selects exactly one named database row. */
export function confirmedGodSqlCredentialProbe(value:unknown){
 if(!Array.isArray(value)||value.length!==1)return false
 const row:unknown=value[0]
 return isRow(row)&&typeof row.database==='string'&&row.database.trim().length>0&&row.database.length<=128
}
