import {postgresJsonTimestamp} from './postgres-json-timestamp.ts'

type InboxRow={
 id:string;title:string;body:string|null;kind:string;link:string|null;read_at:string|null;created_at:string
}
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value))
const text=(value:unknown):value is string|null=>value===null||typeof value==='string'
const timestamp=(value:unknown):value is string=>postgresJsonTimestamp(value)!==null
const nullableDate=(value:unknown):value is string|null=>value===null||timestamp(value)

/** Only a valid bounded page is evidence that the inbox is empty. */
export function confirmedNotificationInboxPage(payload:unknown,pageSize:number,view:'all'|'unread'='all'){
 if(!Array.isArray(payload)||payload.length>pageSize+1)return null
 const rows:InboxRow[]=[]
 const seen=new Set<string>()
 for(const value of payload){
  if(!record(value))return null
  const {id,title,body,kind,link,read_at,created_at}=value
  if(typeof id!=='string'||!uuid.test(id)||typeof title!=='string'||typeof kind!=='string'||
     !text(body)||!text(link)||!nullableDate(read_at)||!timestamp(created_at)||
     (view==='unread'&&read_at!==null))return null
  const identity=id.toLowerCase()
  if(seen.has(identity))return null
  seen.add(identity)
  rows.push({id,title,body,kind,link,read_at,created_at})
 }
 return {rows:rows.slice(0,pageSize),hasNext:rows.length>pageSize}
}

/** An explicit null means no row; an invalid row cannot expose bulk actions. */
export function confirmedNotificationInboxSample(payload:unknown){
 if(payload===null)return {hasRow:false as const}
 if(!record(payload)||!nullableDate(payload.read_at))return null
 return {hasRow:true as const,readAt:payload.read_at}
}
