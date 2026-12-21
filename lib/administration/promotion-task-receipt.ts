import {confirmTaskAssignmentRemoval,TaskRemovalUnconfirmed} from '../crew/task-assignment-confirmation.ts'
import {withRequestDeadline} from '../request-deadline.ts'

type Receipt={data:unknown;error:unknown}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// These task RPCs return a UUID, unlike the independent void removal RPC.
export async function promotionTaskWriteFeedback(attempt:()=>Operation,expected?:string,withVersion=false,parent?:AbortSignal){
 try{
  const result=await withRequestDeadline(8000,signal=>signedOnce(attempt(),signal),parent)
  if(result?.error!==null){
   const error=result?.error
   if(!error)return 'unconfirmed'
   const code=typeof error==='object'&&'code' in error?error.code:undefined
   if(code==='40001')return withVersion?'conflict':'save'
   if(typeof code==='string'&&['P0001','22023','22P02','23502','23503','23505','23514','42501'].includes(code))
    return 'save'
   // A transport error delivered as a reply still cannot establish rollback.
   return 'unconfirmed'
  }
  const {data}=result
  return typeof data==='string'&&uuid.test(data)&&(!expected||data.toLowerCase()===expected.toLowerCase())?undefined:'unconfirmed'
 }catch{return 'unconfirmed'}
}
type Operation=PromiseLike<Receipt>&{
 retry?:(enabled:false)=>Operation
 abortSignal?:(signal:AbortSignal)=>PromiseLike<Receipt>
}
function signedOnce(query:Operation,signal:AbortSignal){
 const operation=query.retry?.(false)??query
 return operation.abortSignal?.(signal)??operation
}

/** The signed lookup must confirm the selected, non-event promotion assignment.
 * A lost read/write reply never authorizes a replay or a success banner. */
export async function promotionTaskRemovalFeedback(
 id:string,read:()=>Operation,remove:()=>Operation,parent?:AbortSignal,
){
 let lookup:Receipt
 try{lookup=await withRequestDeadline(5000,signal=>signedOnce(read(),signal),parent)}
 catch{return 'unconfirmed'}
 if(!lookup||lookup.error!==null)return 'unconfirmed'
 if(lookup.data===null)return 'invalid'
 const selected=lookup.data as {id?:unknown;tasks?:{promotion_only?:unknown;event_id?:unknown}|null}
 if(!selected||typeof selected.id!=='string'||selected.id.toLowerCase()!==id.toLowerCase()||
    selected.tasks?.promotion_only!==true||selected.tasks.event_id!==null)return 'invalid'
 try{
  return await confirmTaskAssignmentRemoval(signal=>signedOnce(remove(),signal),8000,parent)?undefined:'save'
 }catch(error){if(error instanceof TaskRemovalUnconfirmed)return 'unconfirmed';throw error}
}
