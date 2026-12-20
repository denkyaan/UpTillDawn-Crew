// Source-identical document and line loading originally owned by
// lib/administration/peppol-server.ts. No Next/server-only runtime.
import type {SupabaseClient} from '@supabase/supabase-js'
import {completePeppolRows,confirmedPeppolCustomer,confirmedPeppolPartyFields,peppolRowLimit,preparePeppol,type PeppolParty,type PeppolDocument,type PeppolLine} from '../../../lib/administration/peppol.ts'

export const billingFields=['name','street_address','postal_code','city','country_code','enterprise_number','vat_number','tax_registration','peppol_endpoint','iban'] as const
export function billingParty(row:Record<string,unknown>|null):PeppolParty{
 return Object.fromEntries(billingFields.map(key=>[key,String(row?.[key]??'')])) as PeppolParty
}
export async function loadPeppolPreparation(db:SupabaseClient,id:string,signal:AbortSignal){
 signal.throwIfAborted()
 const {data:doc,error}=await db.from('admin_financial_documents').select('id,kind,status,document_number,issue_date,due_date,currency,net_amount,tax_amount,gross_amount,buyer_reference,order_reference,delivery_date,delivery_country,notes,counterparty_id,original_invoice_id').eq('id',id).retry(false).abortSignal(signal).maybeSingle()
 signal.throwIfAborted()
 if(error!==null)return {error:'unavailable' as const}
 if(!doc)return {error:'not_found' as const}
 if(typeof doc.id!=='string'||doc.id.toLowerCase()!==id.toLowerCase())return {error:'unavailable' as const}
 const [profile,customer,lineResult,original,payments]=await Promise.all([
  db.from('admin_billing_profile').select('*').eq('singleton',true).retry(false).abortSignal(signal).maybeSingle(),
  doc.counterparty_id?db.from('admin_counterparties').select('*').eq('id',doc.counterparty_id).retry(false).abortSignal(signal).maybeSingle():Promise.resolve({data:null,error:null}),
  db.from('admin_financial_lines').select('id,description,quantity,unit_price,vat_rate,unit_code,vat_category,vat_exemption_reason',{count:'exact'}).eq('document_id',id).order('created_at').order('id').limit(peppolRowLimit).retry(false).abortSignal(signal),
  doc.original_invoice_id?db.from('admin_financial_documents').select('id,kind,status,document_number,issue_date,currency,counterparty_id').eq('id',doc.original_invoice_id).retry(false).abortSignal(signal).maybeSingle():Promise.resolve({data:null,error:null}),
  db.from('admin_financial_payments').select('id,amount',{count:'exact'}).eq('document_id',id).order('id').limit(peppolRowLimit).retry(false).abortSignal(signal),
 ])
 signal.throwIfAborted()
 if(profile.error!==null||customer.error!==null||original.error!==null||!completePeppolRows(lineResult)||!completePeppolRows(payments)||
  !confirmedPeppolPartyFields(profile.data,billingFields)||!confirmedPeppolPartyFields(customer.data,billingFields)||
  !confirmedPeppolCustomer(customer.data,doc.counterparty_id)||
  original.data!==null&&original.data?.id!==doc.original_invoice_id)return {error:'unavailable' as const}
 const prepared=preparePeppol({document:doc as PeppolDocument,seller:billingParty(profile.data),buyer:billingParty(customer.data),lines:lineResult.data as PeppolLine[],payments:payments.data.map(row=>row.amount),original:original.data,counterparty_id:doc.counterparty_id,profileApproved:Boolean(profile.data?.approved_by&&profile.data?.approved_at)})
 return {error:null,document:{id:doc.id,number:doc.document_number,kind:doc.kind,status:doc.status},...prepared}
}

