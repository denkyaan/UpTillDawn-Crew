import type {SupabaseClient} from '@supabase/supabase-js'
import type {StoredProviderTransaction} from './provider-transaction-report.ts'

const limit=5000
const pageSize=500

/**
 * The signed PostgREST API can cap individual responses below our report
 * ceiling. Check the visible count on every bounded page and reject partial
 * or drifting results rather than producing a misleading finance export.
 * Provider transactions are append-only for signed users.
 */
export async function readProviderTransactionSnapshot(db:SupabaseClient):Promise<StoredProviderTransaction[]|null>{
 const rows:StoredProviderTransaction[]=[]
 const ids=new Set<string>()
 let expected:number|null=null
 try{
  for(let offset=0;offset<limit;offset+=pageSize){
   const {data,error,count}=await db.from('admin_provider_transactions')
    .select('id,event_id,provider,transaction_id,category,sale_reference,status,amount_cents,currency,occurred_at',{count:'exact'})
    .order('occurred_at',{ascending:false}).order('id',{ascending:false})
    .range(offset,offset+pageSize-1)
   if(error||!data||count===null||!Number.isSafeInteger(count)||count<0||count>limit)return null
   if(expected===null)expected=count
   if(count!==expected||data.length!==Math.min(pageSize,expected-offset))return null
   for(const row of data){
    if(typeof row.id!=='string'||ids.has(row.id))return null
    ids.add(row.id)
    rows.push(row as StoredProviderTransaction)
   }
   if(rows.length===expected)return rows
  }
 }catch{return null}
 return null
}
