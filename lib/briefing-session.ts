import {withRequestDeadline} from './request-deadline.ts'

type BriefingSession = {
 id: string
 approved: boolean
 account_blocked: boolean
 effective_role: string | null
}

export function canImportBriefing(actorId: string, rows: readonly BriefingSession[] | null): boolean {
 const actor=rows?.find(row=>row.id===actorId)
 return actor?.approved===true&&actor.account_blocked===false&&
  (actor.effective_role==='admin'||actor.effective_role==='responsible_lead')
}

type SessionRead = {data:readonly BriefingSession[]|null;error:unknown}
type SessionQuery = PromiseLike<SessionRead>&{abortSignal?:(signal:AbortSignal)=>PromiseLike<SessionRead>}
export const briefingAccessUnavailable='Toegang kon niet worden gecontroleerd.'

/** Confirm the signed actor before reading or forwarding the user's document. */
export async function readBriefingAccess(actorId:string,query:()=>SessionQuery,signal:AbortSignal){
 try{
  const result=await withRequestDeadline(5_000,requestSignal=>{
   const read=query()
   return read.abortSignal?.(requestSignal)??read
  },signal)
  if(result.error)return 'unavailable'
  return canImportBriefing(actorId,result.data)?'allowed':'denied'
 }catch{return 'unavailable'}
}
