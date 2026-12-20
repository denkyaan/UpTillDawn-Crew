import {createHash} from 'node:crypto'
import {withRequestDeadline} from '../request-deadline.ts'

type Row={line:string;item:string;quantity:number}
export type BulkReceiptState={ok:boolean;count:number;code:null|'invalid'|'rejected'|'denied'|'unknown'|'not_found'}
type Result={data:unknown;error:unknown}
type Read=PromiseLike<Result>&{retry?:(enabled:false)=>Read;abortSignal?:(signal:AbortSignal)=>PromiseLike<Result>}
export function singleInventoryProofRead(query:Read,signal:AbortSignal){
 const once=query.retry?.(false)??query
 return once.abortSignal?.(signal)??once
}
const state=(code:BulkReceiptState['code'],count=0):BulkReceiptState=>({ok:code===null,count,code})
const id=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function inventoryBatchRowRequest(request:string,line:string,item:string){
 // Match the existing PostgreSQL UUID text and deterministic per-line request.
 const digest=createHash('md5').update([request,line,item].map(part=>part.toLowerCase()).join(':')).digest('hex')
 return digest.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5')
}
export function batchWriteOutcome(data:unknown,error:unknown,expected:number):BulkReceiptState{
 if(error===null&&Number.isSafeInteger(data)&&data===expected&&expected>0&&expected<=50)return state(null,expected)
 const code=error&&typeof error==='object'&&'code' in error?error.code:''
 if(code==='42501')return state('denied')
 // Recognized PostgreSQL validation/conflict errors did abort this transaction.
 // Gateway, timeout, malformed-body and unknown errors are not rollback proof.
 if(typeof code==='string'&&(/^(22|23)[0-9A-Z]{3}$/.test(code)||code==='P0001'||code==='40001'))return state('rejected')
 return state('unknown')
}

/** A missing acknowledgement does not prove a rolled-back stock booking.
 * Make one cancellable attempt; only the separate read-only proof can confirm it afterward. */
export async function confirmInventoryBatchPost(expected:number,write:()=>Read,signal?:AbortSignal):Promise<BulkReceiptState>{
 try{
  const {data,error}=await withRequestDeadline(6000,attempt=>singleInventoryProofRead(write(),attempt),signal)
  return batchWriteOutcome(data,error,expected)
 }catch{return state('unknown')}
}

export async function inspectInventoryBatch(
 request:string,document:string,rows:readonly Row[],actor:string,
 readLines:(ids:string[],document:string,signal:AbortSignal)=>PromiseLike<Result>,
 readReceipts:(ids:string[],actor:string,signal:AbortSignal)=>PromiseLike<Result>,
 signal?:AbortSignal,
):Promise<BulkReceiptState>{
 if(!id.test(request)||!id.test(document)||!id.test(actor)||rows.length<1||rows.length>50)return state('unknown')
 const ids=rows.map(row=>row.line.toLowerCase())
 if(new Set(ids).size!==rows.length)return state('unknown')
 const expected=new Map(rows.map(row=>[inventoryBatchRowRequest(request,row.line,row.item),row]))
 try{
  const [lines,receipts]=await withRequestDeadline(6000,connection=>Promise.all([
   readLines(ids,document,connection),readReceipts([...expected.keys()],actor,connection),
  ]),signal)
  if(lines.error!==null||receipts.error!==null||!Array.isArray(lines.data)||!Array.isArray(receipts.data))return state('unknown')
  const seen=new Set<string>()
  for(const row of lines.data){
   if(!row||row.document_id!==document.toLowerCase()||!ids.includes(row.id)||seen.has(row.id))return state('unknown')
   seen.add(row.id)
  }
  if(seen.size!==rows.length)return state('unknown')
  if(!receipts.data.length)return state('not_found')
  seen.clear()
  for(const receipt of receipts.data){
   const row=receipt&&expected.get(receipt.request_id)
   if(!row||seen.has(receipt.request_id)||receipt.line_id!==row.line.toLowerCase()||
     receipt.item_id!==row.item.toLowerCase()||receipt.quantity!==row.quantity||
     receipt.received_by!==actor.toLowerCase())return state('unknown')
   seen.add(receipt.request_id)
  }
  return seen.size===rows.length?state(null,rows.length):state('unknown')
 }catch{return state('unknown')}
}
