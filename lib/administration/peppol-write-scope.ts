import {invoiceStatuses} from './invoice-status.ts'
import {withRequestDeadline} from '../request-deadline.ts'

type InvoiceStatus=(typeof invoiceStatuses)[number]
const validStatus=(value:unknown):value is InvoiceStatus=>
 typeof value==='string'&&(invoiceStatuses as readonly string[]).includes(value)

/** Confirm the exact document and status before editing its Peppol fields. */
export async function peppolWriteStatus(documentId:string,
 load:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,parent?:AbortSignal,
):Promise<InvoiceStatus|null>{
 try{
  const result=await withRequestDeadline(3500,load,parent)
  const row=result.data as {id?:unknown;status?:unknown}|null
  return result.error===null&&typeof row?.id==='string'&&row.id.toLowerCase()===documentId&&validStatus(row.status)
   ?row.status:null
 }catch{return null}
}
