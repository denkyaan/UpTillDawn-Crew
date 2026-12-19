import {postgresJsonTimestamp} from './postgres-json-timestamp.ts'

const readerUuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export type ChatReader={user_id:string;full_name:string;read_at:string}

/** Reject partial or inconsistent evidence rather than claiming fewer people read the message. */
export function confirmedChatReaders(data:unknown,error:unknown):ChatReader[]{
 if(error||!Array.isArray(data)||data.length>200)throw Error('READ_RECEIPTS_UNAVAILABLE')
 const seen=new Set<string>()
 return data.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('READ_RECEIPTS_UNAVAILABLE')
  const {user_id,full_name,read_at}=value as Record<string,unknown>
  if(typeof user_id!=='string'||!readerUuid.test(user_id)||typeof full_name!=='string'||
     typeof read_at!=='string'||!postgresJsonTimestamp(read_at))throw Error('READ_RECEIPTS_UNAVAILABLE')
  const key=user_id.toLowerCase()
  if(seen.has(key))throw Error('READ_RECEIPTS_UNAVAILABLE')
  seen.add(key)
  return {user_id,full_name,read_at}
 })
}
