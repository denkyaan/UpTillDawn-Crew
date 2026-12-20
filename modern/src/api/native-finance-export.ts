// Extracted 1:1 from app/api/administration/finance/export/route.ts.
// This is the ORIGINAL bounded export and exact-cent settlement logic,
// without Next.js or a proxy to the legacy Worker. It is strictly read-only.
// No DB service-role keys, process-global cache or unbounded pagination.
import type {SupabaseClient} from "@supabase/supabase-js"
import {canOpenPortal,type PortalAssignment} from "../../../lib/portal-access.ts"
import {financeCsv,financialAging,financialCsvAmount} from "../../../lib/administration/finance-report.ts"
import {reconcileFinanceInvoice,financialAmountCents,invalidFinanceSettlementIssue} from "../../../lib/administration/finance-reconciliation.ts"
import type {VerifiedIdentity} from "../shared/identity.ts"

/** Reject invalid database money instead of silently rounding fractional cents. */
function safeFinancialCents(value:unknown):number|null{
 try{return financialAmountCents(value)}catch{return null}
}
export async function nativeFinanceExportResponse(
 db:SupabaseClient,
 identity:VerifiedIdentity,
 signal?:AbortSignal
):Promise<Response>{
 const read=<T>(query:PromiseLike<T>&{retry(enabled:boolean):{abortSignal(signal:AbortSignal):PromiseLike<T>}})=>{
  signal?.throwIfAborted()
  return signal?query.retry(false).abortSignal(signal):query
 }
 if((!identity.approved||identity.account_blocked)&&!identity.is_owner)
  return Response.json({error:"Forbidden"},{status:403})
 if(!identity.is_owner&&identity.role!=="admin"){
  // Portal delegation remains DB-signed/RLS scoped, not user-editable JWT metadata.
  const {data,error}=await read(db.rpc("upt_my_portal_assignments"))
  signal?.throwIfAborted()
  if(error||!canOpenPortal("administration",(data??[]) as PortalAssignment[],{
   approved:identity.approved,blocked:identity.account_blocked
  }))return Response.json({error:"Forbidden"},{status:403})
 }
 const documents: {id:string;kind:string;document_number:string|null;status:string;currency:string;gross_amount:number|null;due_date:string|null;issue_date:string|null;original_invoice_id:string|null}[]=[]
 const payments: {id:string;document_id:string;amount:number}[]=[]
 const seenDocumentIds=new Set<string>()
 const seenPaymentIds=new Set<string>()
 let previousDocumentId=''
 let previousPaymentId=''
 let documentTotal:number|null=null
 let paymentTotal:number|null=null
 for(let offset=0;offset<10000;offset+=500){
  const {data,error,count}=await read(db.from('admin_financial_documents').select('id,kind,document_number,status,currency,gross_amount,due_date,issue_date,original_invoice_id',{count:'exact'}).order('id').range(offset,offset+499))
  signal?.throwIfAborted()
  if(error||!Array.isArray(data))return Response.json({error:'Financial documents unavailable'},{status:503})
  if(count===null||!Number.isSafeInteger(count))return Response.json({error:'Document count unavailable'},{status:503})
  if(documentTotal!==null&&documentTotal!==count)return Response.json({error:'Document count changed during export'},{status:409})
  documentTotal=count
  for(const doc of data){
   if(typeof doc?.id!=='string'||!doc.id.trim())return Response.json({error:'Financial documents unavailable'},{status:503})
   if(seenDocumentIds.has(doc.id)||doc.id<=previousDocumentId)return Response.json({error:'Document pagination changed during export'},{status:409})
   seenDocumentIds.add(doc.id)
   previousDocumentId=doc.id
   documents.push(doc)
  }
  if(data.length<500)break
 }
 if(documentTotal!==null&&documentTotal>10000)return Response.json({error:'Export exceeds 10000 documents; narrow the dataset before exporting'},{status:413})
 if(documentTotal===null||documents.length!==documentTotal)return Response.json({error:'Incomplete document export'},{status:503})
 for(let offset=0;offset<50000;offset+=500){
  const {data,error,count}=await read(db.from('admin_financial_payments').select('id,document_id,amount',{count:'exact'}).order('document_id').order('id').range(offset,offset+499))
  signal?.throwIfAborted()
  if(error||!Array.isArray(data))return Response.json({error:'Payments unavailable'},{status:503})
  if(count===null||!Number.isSafeInteger(count))return Response.json({error:'Payment count unavailable'},{status:503})
  if(paymentTotal!==null&&paymentTotal!==count)return Response.json({error:'Payment count changed during export'},{status:409})
  paymentTotal=count
  for(const payment of data){
   if(typeof payment?.id!=='string'||!payment.id.trim()||typeof payment.document_id!=='string'||!payment.document_id.trim())
    return Response.json({error:'Payments unavailable'},{status:503})
   const key=payment.document_id+'|'+payment.id
   if(seenPaymentIds.has(payment.id)||key<=previousPaymentId)return Response.json({error:'Payment pagination changed during export'},{status:409})
   seenPaymentIds.add(payment.id)
   previousPaymentId=key
   payments.push(payment)
  }
  if(data.length<500)break
 }
 if(paymentTotal!==null&&paymentTotal>50000)return Response.json({error:'Export exceeds 50000 payments; narrow the dataset before exporting'},{status:413})
 if(paymentTotal===null||payments.length!==paymentTotal)return Response.json({error:'Incomplete payment export'},{status:503})
 const byDocument=new Map<string,number>()
 const documentById=new Map(documents.map(doc=>[doc.id,doc] as const))
 for(const payment of payments){
  if(!documentById.has(payment.document_id))return Response.json({error:'Payment references a missing document'},{status:409})
  const paymentCents=safeFinancialCents(payment.amount)
  if(paymentCents===null)return Response.json({error:'Invalid payment amount in export'},{status:422})
  const nextPaid=(byDocument.get(payment.document_id)??0)+paymentCents
  if(!Number.isSafeInteger(nextPaid))return Response.json({error:'Payment total overflow'},{status:422})
  byDocument.set(payment.document_id,nextPaid)
 }
 const creditsByInvoice=new Map<string,number>()
 for(const doc of documents){
  if(doc.kind!=='credit_note'||!['approved','issued','paid'].includes(doc.status))continue
  if(!doc.original_invoice_id||!documentById.has(doc.original_invoice_id))return Response.json({error:'Credit note references a missing invoice'},{status:409})
  const original=documentById.get(doc.original_invoice_id)
  if(!original||!['sales_invoice','purchase_invoice'].includes(original.kind)||original.currency!==doc.currency)return Response.json({error:'Credit note has an invalid original invoice'},{status:422})
  const creditCents=safeFinancialCents(doc.gross_amount)
  if(creditCents===null)return Response.json({error:'Invalid credit note amount'},{status:422})
  const nextCredit=(creditsByInvoice.get(doc.original_invoice_id)??0)+creditCents
  if(!Number.isSafeInteger(nextCredit))return Response.json({error:'Credit note total overflow'},{status:422})
  creditsByInvoice.set(doc.original_invoice_id,nextCredit)
 }
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
 const rows:unknown[][]=[['Document ID','Number','Type','Status','Issue date','Due date','Currency','Gross amount','Paid amount','Approved credit notes','Outstanding after credits','Overpayment after credits','Aging','Reconciliation issues']]
 for(const doc of documents){
  const grossCents=safeFinancialCents(doc.gross_amount)
  if(grossCents===null)return Response.json({error:'Invalid financial amount in export'},{status:422})
  const invoice=doc.kind==='sales_invoice'||doc.kind==='purchase_invoice'
  const paidCents=byDocument.get(doc.id)??0,creditCents=invoice?(creditsByInvoice.get(doc.id)??0):0
  // Each subtotal can fit in a safe integer while their combination does not.
  // Never start a CSV download when any invoice cannot be reconciled exactly.
  if(invoice&&!Number.isSafeInteger(paidCents+creditCents))return Response.json({error:'Financial settlement total overflow'},{status:422})
  const reconciliation=invoice?reconcileFinanceInvoice(grossCents,paidCents,creditCents,doc.status):null
  const outstanding=reconciliation?reconciliation.outstandingCents:0
  const overpayment=reconciliation?reconciliation.overpaymentCents:0
  const statusIssue=invalidFinanceSettlementIssue(doc.status)
  const needsReview=statusIssue!==null&&reconciliation?.issues.includes(statusIssue)
  rows.push([doc.id,doc.document_number,doc.kind,doc.status,doc.issue_date,doc.due_date,doc.currency,financialCsvAmount(grossCents),financialCsvAmount(paidCents),financialCsvAmount(creditCents),financialCsvAmount(outstanding),financialCsvAmount(overpayment),doc.kind==='sales_invoice'||doc.kind==='purchase_invoice'?(needsReview?'needs_review':outstanding>0?financialAging(doc.due_date,today):'settled'):'not_applicable',reconciliation?.issues.join('; ')??''])
 }
 return new Response(financeCsv(rows),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="administration-finance.csv"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
}
