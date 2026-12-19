import {withRequestDeadline} from './request-deadline.ts'

export const ADMINISTRATION_PERSONNEL_PATH='/portals/administration/personnel'

export function isAdministrationPersonnelAction(origin:FormDataEntryValue|null):boolean{
 return origin==='administration'
}

export function personnelActionReturn(
 origin:FormDataEntryValue|null,feedback:'approved'|'roles_saved',user?:string
):string{
 const office=isAdministrationPersonnelAction(origin)
 const query=new URLSearchParams(office?{view:'approvals',feedback}:{feedback})
 if(user){
  query.set('user',user)
  if(feedback==='approved')query.set('focus','approval')
 }
 return (office?ADMINISTRATION_PERSONNEL_PATH:'/personnel')+'?'+query
}

// These existing SQL mutations return void. A missing error field is not a receipt.
export function confirmedPersonnelAccountWrite(reply:unknown):boolean{
 return reply!==null&&typeof reply==='object'&&'error' in reply&&reply.error===null
}

export function nextPendingPersonnelId(reply:unknown,current:string):string|undefined{
 if(!confirmedPersonnelAccountWrite(reply)||!reply||typeof reply!=='object'||!('data' in reply))return
 const rows=Array.isArray(reply.data)?reply.data:[reply.data]
 for(const row of rows){
  if(!row||typeof row!=='object'||!('id' in row)||typeof row.id!=='string')continue
  if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.id)&&row.id.toLowerCase()!==current.toLowerCase())return row.id
 }
}

// A confirmed approval is independent of the optional next-person shortcut.
export async function nextPendingPersonnelWithinDeadline(
 read:(signal:AbortSignal)=>PromiseLike<unknown>,current:string,parent?:AbortSignal,
){
 try{return nextPendingPersonnelId(await withRequestDeadline(3000,read,parent),current)}
 catch{return undefined}
}
