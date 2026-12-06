import {pathToFileURL} from 'node:url'

const productionOrigin='https://eakoavcieossazqzplke.supabase.co'
const relations=[
 ['tasks',['id','event_id','promotion_only']],
 ['portal_role_assignments',['user_id','portal','approved']],
 ['admin_counterparties',['id','name','kind']],
 ['admin_financial_documents',['id','status','gross_amount','original_invoice_id','due_date','issue_date']],
 ['admin_financial_lines',['id','document_id','quantity','unit_price','vat_rate']],
 ['admin_payment_reminders',['id','document_id','status','revision']],
 ['admin_financial_payments',['id','document_id','amount','bank_reference']],
 ['admin_operational_obligations',['id','status','updated_at']],
 ['admin_inventory_receipts',['request_id','line_id','item_id','quantity']],
 ['admin_ticket_sales',['id','event_id','external_id','gross_cents','import_id']],
 ['admin_provider_event_mappings',['id','provider','event_id','external_event_id','enabled']],
 ['admin_provider_transactions',['id','provider','event_id','transaction_id','amount_cents','status']],
 ['admin_bank_statement_transactions',['id','transaction_id','booked_on','amount_cents','payment_reference']],
 ['admin_financial_line_imports',['id','document_id','source_sha256','row_count']],
 ['admin_provider_bank_settlements',['id','bank_statement_id','provider','gross_cents','payout_cents','approved_by']],
 ['admin_provider_bank_settlement_items',['settlement_id','provider_transaction_id','signed_cents']],
 ['upt_organization_leadership',['slot','user_id','assigned_by','managed_portal_grant']],
 ['upt_personnel_role_slots',['user_id','role_one','role_two','updated_at']],
]

function productionDatabase(url){
 const target=new URL(url)
 if(target.origin!==productionOrigin||target.pathname!=='/'||target.search||target.hash||target.username||target.password)throw Error('Production schema check requires the pinned production database')
 return target
}

/** Resolve columns without reading rows or requiring a privileged database key. */
export async function checkProductionSchema({url,key,fetcher=fetch}){
 const target=productionDatabase(url)
 if(!key)throw Error('Production publishable key is missing')
 const checks=[],failed=[]
 async function inspect([table,columns]){
  const endpoint=new URL('/rest/v1/'+table,target)
  endpoint.searchParams.set('select',columns.join(','))
  endpoint.searchParams.set('limit','0')
  try{
   const response=await fetcher(endpoint,{method:'GET',headers:{apikey:key},redirect:'error',signal:AbortSignal.timeout(15000)})
   const body=await response.json()
   if(response.status===200&&Array.isArray(body)&&body.length===0)return {table,status:200,access:'empty'}
   // PostgreSQL resolves selected columns before checking table privileges.
   // This specific error proves the relation/columns resolved, while keeping
   // private finance rows inaccessible to the anonymous deployment probe.
   if([401,403].includes(response.status)&&body?.code==='42501'&&String(body.message).replaceAll('"','')==='permission denied for table '+table)return {table,status:response.status,access:'denied'}
   return {table,status:response.status,error:'HTTP '+response.status+' ('+(body?.code??'unexpected response')+')'}
  }catch{return {table,error:'Request or response validation failed'}}
 }
 for(let offset=0;offset<relations.length;offset+=4){
  const batch=await Promise.all(relations.slice(offset,offset+4).map(inspect))
  for(const result of batch){checks.push(result);if(result.error)failed.push(result.table+': '+result.error)}
 }
 if(failed.length)throw Error('Production administration schema is not ready:\n'+failed.join('\n'))
 return checks
}

const signedAuthRpcs=[
 ['upt_current_profile',{}],
 ['upt_current_is_owner',{}],
 ['upt_current_effective_role',{}],
 // Not a legal role value: the probe is anonymous and must never request
 // an actual change, even if a future regression exposes the RPC.
 ['upt_set_admin_role_mode',{p_role:'__production_anonymous_probe__'}],
]

/** A matching PostgREST permission denial proves the signed-only RPC resolved.
 * A successful anonymous response or any unverified denial blocks publication.
 */
export async function checkProductionAuthRpcs({url,key,fetcher=fetch}){
 const target=productionDatabase(url)
 if(!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key??''))throw Error('Production RPC check requires a publishable key')
 const checks=await Promise.all(signedAuthRpcs.map(async ([name,args])=>{
  try{
   const response=await fetcher(new URL('/rest/v1/rpc/'+name,target),{
    method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify(args),
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
   })
   const status=response.status
   if(Number.isInteger(status)&&status>=100&&status<=599){
    if(status===401||status===403){
     const result=await response.json()
     if(result?.code==='42501'&&result.message==='permission denied for function '+name)
      return {name,status,access:'denied'}
    }
    return {name,status,error:'HTTP '+status+' did not confirm the expected function denial'}
   }
  }catch{/* never log provider response bodies, credentials or transport errors */}
  return {name,error:'Request or response validation failed'}
 }))
 const failures=checks.filter(check=>check.error)
 if(failures.length)throw Error('Production signed RPC checks failed: '+failures.map(({name,error})=>name+': '+error).join('; '))
 return checks
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const parameters={url:process.env.NEXT_PUBLIC_SUPABASE_URL,key:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}
  if(process.argv[2]==='--signed-rpcs'){
   const checks=await checkProductionAuthRpcs(parameters)
   for(const check of checks)console.log('PASS signed RPC:',check.name,'HTTP',check.status)
  }else{
   const checks=await checkProductionSchema(parameters)
   for(const check of checks)console.log('PASS schema:',check.table,'HTTP',check.status)
  }
 }catch(error){console.error(error.message);process.exitCode=1}
}
