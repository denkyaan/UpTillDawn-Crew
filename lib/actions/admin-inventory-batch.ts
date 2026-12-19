'use server'

import {revalidatePath} from 'next/cache'
import {administrationAccess} from '@/lib/administration/access'

import {confirmInventoryBatchPost,inspectInventoryBatch,singleInventoryProofRead,type BulkReceiptState} from '@/lib/administration/inventory-batch-outcome'

export type {BulkReceiptState} from '@/lib/administration/inventory-batch-outcome'
const invalid:BulkReceiptState={ok:false,count:0,code:'invalid'}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export async function receiveAdminInventoryBatch(
 _previous:BulkReceiptState,
 form:FormData,
):Promise<BulkReceiptState>{
 const access=await administrationAccess()
 if(!access.ok || (!access.user.realIsAdmin && !access.user.isOwner))
  return {ok:false,count:0,code:'denied'}

 const request=String(form.get('request')??'')
 const document=String(form.get('document')??'')
 const raw=String(form.get('rows')??'')
 const confirmed=form.get('confirm')==='yes'
 const check=form.get('intent')==='check'
 if((!check&&!confirmed)||!uuid.test(request)||!uuid.test(document)||raw.length>16000)
  return invalid
 let rows:unknown
 try{rows=JSON.parse(raw)}catch{return invalid}
 if(!Array.isArray(rows)||rows.length<1||rows.length>50)return invalid
 const seen=new Set<string>()
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||
   typeof row.line!=='string'||typeof row.item!=='string'||
   !uuid.test(row.line)||!uuid.test(row.item)||
   !Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>100000||
   seen.has(row.line))return invalid
  seen.add(row.line)
 }
 if(check)return inspectInventoryBatch(request,document,rows,access.user.id,
  (ids,doc,signal)=>singleInventoryProofRead(access.db.from('admin_financial_lines').select('id,document_id').eq('document_id',doc).in('id',ids),signal),
  (ids,actor,signal)=>singleInventoryProofRead(access.db.from('admin_inventory_receipts').select('request_id,line_id,item_id,quantity,received_by').eq('received_by',actor).in('request_id',ids),signal))
 const result=await confirmInventoryBatchPost(rows.length,()=>access.db.rpc('upt_admin_receive_inventory_batch' as never,{
  p_request:request,p_document:document,p_rows:rows,
 } as never))
 // Refreshing cached screens is separate from the already confirmed booking.
 if(result.ok){
  try{revalidatePath('/portals/administration/modules/inventory')}
  catch{/* A cache error must not turn a confirmed receipt into a retry. */}
 }
 return result
}
