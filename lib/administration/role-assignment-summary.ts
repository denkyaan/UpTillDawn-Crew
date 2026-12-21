import {postgresJsonTimestamp} from "../postgres-json-timestamp.ts"

type Read<T>={data:T[]|null;error:unknown}|null
type Assignment={id:string;user_id:string;approved:boolean;revoked_at:string|null}
type Profile={id:string;full_name:string|null}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export function readAdministrationAssignmentSample<T extends Assignment>(read:Read<T>){
 if(read?.error!==null||!Array.isArray(read.data)||read.data.length>50)return null
 const seen=new Set<string>()
 for(const row of read.data){
  if(!row||typeof row.id!=="string"||!uuid.test(row.id)||typeof row.user_id!=="string"||!uuid.test(row.user_id)||
   typeof row.approved!=="boolean"||(row.revoked_at!==null&&!postgresJsonTimestamp(row.revoked_at)))return null
  const key=row.id.toLowerCase()
  if(seen.has(key))return null
  seen.add(key)
 }
 return read.data
}

/** Names are supplemental, not evidence that a role is assigned. */
export function administrationAssignmentNames(names:Read<Profile>,requested:readonly string[]){
 const result=new Map<string,string>()
 if(names?.error!==null||!Array.isArray(names.data))return result
 const expected=new Set(requested)
 const seen=new Set<string>()
 for(const row of names.data){
  if(!row||!expected.has(row.id))continue
  if(seen.has(row.id))result.delete(row.id)
  else if(typeof row.full_name==="string"&&row.full_name.trim())result.set(row.id,row.full_name)
  seen.add(row.id)
 }
 return result
}
