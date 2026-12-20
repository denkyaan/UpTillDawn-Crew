import {hasUnambiguousFinanceDraft} from './finance-draft-form.ts'
import {isFinanceCalendarDate} from './finance-draft-links.ts'
import {peppolVatCategories} from './peppol.ts'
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

const text=(form:FormData,name:string)=>String(form.get(name)??'').trim()
const routing=['admin_finance_workspace','document_id'] as const
const controlCharacter=/[\u0000-\u001f]/

export function peppolReferenceFields(form:FormData){
 if(!hasUnambiguousFinanceDraft(form,[...routing,'buyer_reference','order_reference','delivery_date','delivery_country']))return null
 const buyer=text(form,'buyer_reference'),order=text(form,'order_reference')
 const date=text(form,'delivery_date'),country=text(form,'delivery_country').toUpperCase()
 if(buyer.length>200||order.length>200||controlCharacter.test(buyer+order)||
    date&&!isFinanceCalendarDate(date)||country&&!/^[A-Z]{2}$/.test(country))return null
 return {buyer_reference:buyer||null,order_reference:order||null,delivery_date:date||null,delivery_country:country||null}
}

export function peppolLineFields(form:FormData){
 if(!hasUnambiguousFinanceDraft(form,[...routing,'line_id','unit_code','vat_category','vat_exemption_reason']))return null
 const unit=text(form,'unit_code')||'C62',category=text(form,'vat_category'),reason=text(form,'vat_exemption_reason')
 if(!/^[A-Z0-9]{1,3}$/.test(unit)||category&&!(peppolVatCategories as readonly string[]).includes(category)||
    reason.length>500||controlCharacter.test(reason))return null
 return {unit_code:unit,vat_category:category||null,vat_exemption_reason:reason||null}
}
