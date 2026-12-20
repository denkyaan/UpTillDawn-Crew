import { confirmedWorkplaceSetup } from './workplace-setup.ts'
import {withRequestDeadline} from '../request-deadline.ts'

type CatalogReply={data:unknown;error:unknown;count?:number|null}
export type CatalogSyncResult='complete'|'incomplete'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const concurrency=3

/** A catalog write is already durable when this follow-up starts. Treat a
 * lost response as unconfirmed and never replay the write itself. */
export async function syncFutureWorkplaceCatalog(
 load:(signal:AbortSignal)=>PromiseLike<CatalogReply>,
 sync:(id:string,signal:AbortSignal)=>PromiseLike<CatalogReply>,
 budgetMs=7000,
 parent?:AbortSignal,
):Promise<CatalogSyncResult>{
 try{
  return await withRequestDeadline<CatalogSyncResult>(budgetMs,async signal=>{
   const reply=await load(signal)
   if(reply.error!==null||!Array.isArray(reply.data))return 'incomplete'
   let incomplete=reply.count!==reply.data.length
   const ids=new Set<string>()
   for(const row of reply.data){
    const id=row?.id
    if(typeof id!=='string'||!uuid.test(id)){incomplete=true;continue}
    const key=id.toLowerCase()
    if(ids.has(key))incomplete=true
    ids.add(key)
   }
   const scoped=[...ids]
   let offset=0
   await Promise.all(Array.from({length:Math.min(concurrency,scoped.length)},async()=>{
    while(!signal.aborted&&offset<scoped.length){
     const id=scoped[offset++]
     try{
      const result=await withRequestDeadline(2200,readSignal=>sync(id,readSignal),signal)
      if(!confirmedWorkplaceSetup(result))incomplete=true
     }catch{incomplete=true}
    }
   }))
   return signal.aborted||incomplete?'incomplete':'complete'
  },parent)
 }catch{return 'incomplete'}
}
