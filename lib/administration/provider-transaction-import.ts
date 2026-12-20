import {withRequestDeadline} from '../request-deadline.ts'
import {readProviderMappingRows} from './provider-event-mapping.ts'
import {readProviderCsvUpload} from './provider-upload-form.ts'
import {CsvSyntaxError,normalizeSalesCsvTimestamp,parseCsv} from './ticket-import.ts'
import type {ExternalPayment} from './sales-channel-reconciliation.ts'

export type ProviderTransaction=Omit<ExternalPayment,'provider'> & {occurredAt:string}
export type ProviderTransactionBatch={
 rows:ProviderTransaction[]; errors:{line:number;message:string}[];
 paidCents:number;refundedCents:number;pendingCount:number
}
const externalId=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/
const expectedHeader=['transaction_id','external_event_id','category','sale_reference','status','amount','currency','occurred_at']
const maxTransactionRows=500
const maxTransactionAmountCents=99_999_999_999
const money=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/

export function validateProviderTransactionCsv(
 csv:string,eventId:string,externalEventId:string,maxRows=500,provider:'eventix'|'sumup'|'eventpay'='eventix'
):ProviderTransactionBatch{
 const empty=():ProviderTransactionBatch=>({rows:[],errors:[],paidCents:0,refundedCents:0,pendingCount:0})
 const result=empty()
 if(typeof csv!=='string'||new TextEncoder().encode(csv).byteLength>1_000_000)
  return {...result,errors:[{line:1,message:'File exceeds 1 MB'}]}
 if(!['eventix','sumup','eventpay'].includes(provider))return {...result,errors:[{line:1,message:'Invalid provider'}]}
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(eventId)||!externalId.test(externalEventId))
  return {...result,errors:[{line:1,message:'Invalid event mapping'}]}
 if(!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>maxTransactionRows)
  return {...result,errors:[{line:1,message:'Invalid row limit'}]}
 let records:string[][]
 const recordLines:number[]=[]
 try{records=parseCsv(csv,{maxRows:maxRows+1,maxColumns:32,onRecordLine:line=>recordLines.push(line)})}
 catch(error){
  const message=(error as Error).message
  return {...result,errors:[{line:error instanceof CsvSyntaxError?error.line:1,message:message==='Too many rows'?'Too many transactions':message}]}
 }
 const header=records[0]
 if(header?.length!==expectedHeader.length||expectedHeader.some((column,i)=>header[i].trim().toLowerCase()!==column))
  return {...result,errors:[{line:1,message:'Invalid transaction header'}]}
 if(records.length<2)return {...result,errors:[{line:1,message:'No transactions'}]}
 const seen=new Set<string>()
 for(let i=1;i<records.length;i++){
  const line=recordLines[i]
  if(records[i].length!==8){result.errors.push({line,message:'Incorrect column count'});continue}
  const [transactionId,external,category,reference,status,rawAmount,currency,rawDate]=records[i].map(value=>value.trim())
  const key=status+':'+transactionId
  if(!externalId.test(transactionId)||seen.has(key)){result.errors.push({line,message:'Invalid or duplicate transaction identifier'});continue}
  if(external!==externalEventId){result.errors.push({line,message:'External event mismatch'});continue}
  if(!(provider==='eventpay'?['bar','merch','topups'].includes(category):['tickets','merch','tokens'].includes(category))
    ||!['paid','pending','refunded'].includes(status)||currency!=='EUR'){
   result.errors.push({line,message:'Invalid category, status or currency'});continue
  }
  if(reference!==''&&!externalId.test(reference)){result.errors.push({line,message:'Invalid sale reference'});continue}
  if(!money.test(rawAmount)){
   result.errors.push({line,message:'Invalid EUR amount'});continue
  }
  const [whole,fraction='']=rawAmount.split('.')
  const amountCents=Number(whole)*100+Number(fraction.padEnd(2,'0'))
  if(!Number.isSafeInteger(amountCents)||amountCents<=0||amountCents>maxTransactionAmountCents){
   result.errors.push({line,message:'Invalid amount bounds'});continue
  }
  const occurredAt=normalizeSalesCsvTimestamp(rawDate)
  if(!occurredAt){result.errors.push({line,message:'Invalid timestamp'});continue}
  seen.add(key)
  // At most 500 validated rows × 99,999,999,999 cents; totals stay exact JS integers.
  if(status==='paid')result.paidCents+=amountCents
  if(status==='refunded')result.refundedCents+=amountCents
  if(status==='pending')result.pendingCount++
  result.rows.push({
   transactionId,eventId,category:category as ProviderTransaction['category'],
   saleReference:reference||null,status:status as ProviderTransaction['status'],
   amountCents,currency:'EUR',occurredAt
  })
 }
 if(result.errors.length)return {...empty(),errors:result.errors}
 return result
}

type ImportDbResult={data:unknown;error:{code:string}|null}
type ImportLookup={
 eq(column:'id'|'enabled',value:string|boolean):ImportLookup
 retry?(enabled:false):ImportLookup
 abortSignal?(signal:AbortSignal):ImportLookup
 maybeSingle():PromiseLike<ImportDbResult>
}
type ImportWrite=PromiseLike<ImportDbResult>&{
 retry?(enabled:false):ImportWrite
 abortSignal?(signal:AbortSignal):PromiseLike<ImportDbResult>
}
// Shared source must typecheck with either runtime's dependency tree on its own.
export type ImportClient={
 from(table:'admin_provider_event_mappings'):{
  select(selection:'id,event_id,external_event_id,provider,enabled'):ImportLookup
 }
 rpc(name:'upt_import_admin_provider_transactions',args:{
  p_mapping:string
  p_rows:Omit<ProviderTransaction,'eventId'|'currency'>[]
 }):ImportWrite
}
type ImportDecision={status:number;body:unknown}
const rejected=(status:number,error:string):ImportDecision=>({status,body:{error}})

/** Shared signed import for both runtimes. Confirm the selected active mapping
 * before writing. A missing write receipt remains uncertain; do not replay. */
export async function confirmedProviderTransactionImport(db:ImportClient,request:Request):Promise<ImportDecision>{
 const upload=await readProviderCsvUpload(request)
 if(!upload.form)return rejected(upload.status,upload.error)
 const file=upload.form.get('file'),mappingId=String(upload.form.get('mappingId')??'').toLowerCase()
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(mappingId)||
  upload.form.getAll('mappingId').length!==1||upload.form.getAll('file').length!==1||
  !(file instanceof File)||!file.name.toLowerCase().endsWith('.csv')||file.size===0)
  return rejected(422,'invalid_import')
 if(file.size>1_000_000)return rejected(413,'file_too_large')
 let importing=false
 try{
  return await withRequestDeadline(8_000,async signal=>{
   const query=db.from('admin_provider_event_mappings').select('id,event_id,external_event_id,provider,enabled')
    .eq('id',mappingId).eq('enabled',true)
   const lookup=query.retry?.(false)??query
   const mappingReply=await (lookup.abortSignal?.(signal)??lookup).maybeSingle()
   signal.throwIfAborted()
   if(mappingReply?.error!==null)return rejected(503,'mapping_unavailable')
   const raw=mappingReply.data
   if(raw===null)return rejected(409,'mapping_inactive')
   const mapping=readProviderMappingRows([raw])?.[0]
   if(!mapping||mapping.id.toLowerCase()!==mappingId||!mapping.enabled)
    return rejected(503,'mapping_unavailable')
   const parsed=validateProviderTransactionCsv(await file.text(),mapping.event_id,mapping.external_event_id,500,mapping.provider)
   signal.throwIfAborted()
   if(parsed.errors.length)return {status:422,body:{error:'invalid_rows',errors:parsed.errors.slice(0,20)}}
   // SQL rechecks its locked mapping independently, including its enabled state.
   importing=true
   const operation=db.rpc('upt_import_admin_provider_transactions',{
    p_mapping:mappingId,
    p_rows:parsed.rows.map(({transactionId,category,saleReference,status,amountCents,occurredAt})=>
     ({transactionId,category,saleReference,status,amountCents,occurredAt})),
   })
   const once=operation.retry?.(false)??operation
   const importReply=await (once.abortSignal?.(signal)??once)
   signal.throwIfAborted()
   if(importReply?.error!==null){
    const error=importReply?.error
    if(!error||typeof error!=='object'||Array.isArray(error))return rejected(503,'unexpected_import_result')
    if(error.code==='23505')return rejected(409,'conflicting_transaction')
    if(error.code==='42501')return rejected(403,'mapping_inactive')
    if(error.code==='22023')return rejected(422,'import_rejected')
    // A gateway error or incomplete error envelope cannot prove rollback.
    return rejected(503,'unexpected_import_result')
   }
   const data=importReply.data
   const receipt=data&&typeof data==='object'&&!Array.isArray(data)?data as Record<string,unknown>:null
   const inserted=receipt?.inserted,skipped=receipt?.skipped
   if(typeof inserted!=='number'||typeof skipped!=='number'||!Number.isSafeInteger(inserted)||!Number.isSafeInteger(skipped)||
    inserted<0||skipped<0||inserted+skipped!==parsed.rows.length)return rejected(503,'unexpected_import_result')
   const {paidCents,refundedCents,pendingCount}=parsed
   return {status:200,body:{result:{inserted,skipped},preview:{paidCents,refundedCents,pendingCount}}}
  },request.signal)
 }catch{return rejected(503,importing?'unexpected_import_result':'mapping_unavailable')}
}
