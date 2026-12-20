'use server'

import {revalidatePath} from 'next/cache'
import {administrationAccess} from '@/lib/administration/access'

import {inventoryPurchaseBatchFields} from '@/lib/administration/inventory-purchase-input'
import {confirmInventoryBatchPost,inspectInventoryBatch,singleInventoryProofRead,type BulkReceiptState} from '@/lib/administration/inventory-batch-outcome'

export type {BulkReceiptState} from '@/lib/administration/inventory-batch-outcome'
const invalid:BulkReceiptState={ok:false,count:0,code:'invalid'}

export async function receiveAdminInventoryBatch(
 _previous:BulkReceiptState,
 form:FormData,
):Promise<BulkReceiptState>{
 const access=await administrationAccess()
 if(!access.ok || (!access.user.realIsAdmin && !access.user.isOwner))
  return {ok:false,count:0,code:'denied'}

 let fields:ReturnType<typeof inventoryPurchaseBatchFields>
 try{fields=inventoryPurchaseBatchFields(form)}catch{return invalid}
 const {request,document,rows,check}=fields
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
