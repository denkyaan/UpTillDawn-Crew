import {financeDueDate,financePaymentTerms,isFinanceCalendarDate,readFinanceDraftLinks} from "../../../lib/administration/finance-draft-links.ts"
import {confirmFinanceDraftAttempt,financeDraftAttemptField,validFinanceDraftAttempt} from '../../../lib/administration/finance-draft-attempt.ts'
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {financePaymentReceipt,confirmFinancePayment,financePaymentReceiptFields} from "../../../lib/administration/finance-payment-receipt.ts"
import {confirmFinanceWrite,readFinanceStatus} from "../../../lib/administration/finance-contact-write.ts"
import {creditNoteDraftCurrency} from "../../../lib/administration/credit-note-source.ts"
import {confirmFinancialAttachment,inspectFinancialAttachmentDuplicate} from "../../../lib/administration/financial-attachment-confirmation.ts"
import {financeWorkspacePath,wantsAdminFinance} from "../../../lib/administration/finance-workspace.ts"
import {parseInvoiceLineForm} from "../../../lib/administration/invoice-line-form.ts"
// Source-exact finance actions — draft documents, counterparties, invoice lines,
// settlement, reminder approvals, and signed storage attachments. The QA public
// worker retains writes=false until explicit acceptance of every action.
import {financialAmountCents,financialPaymentCents,totalFinancialCents,reconcileFinanceInvoice} from "../../../lib/administration/finance-reconciliation.ts"
import {confirmPaymentReminder,eligiblePaymentReminder,readNextPaymentReminder,overdueCustomerInvoice,validReminderRecipient} from "../../../lib/administration/payment-reminder-draft.ts"
import {safeUploadName,validateUploadSecurity} from "../../../lib/upload-security.ts"
import type {NativeAdminActionDb} from "./native-admin-actions.ts"
import {parseBoundedMegaRequest,hasAdminRole,uuid,redirect,failure,done,type MegaDb,type AuthContext} from "./native-mega-helpers.ts"

const source="app/(app)/portals/administration/finance/page.tsx#"
export const finalFinanceActionIds=[
 source+"createCounterparty",source+"updateCounterparty",source+"createDraft",
 source+"addInvoiceLine",source+"updateInvoiceLine",source+"removeInvoiceLine",
 source+"updateDraftCounterparty",source+"updateDraftNotes",
 source+"updateDraftDocumentNumber",source+"updateInvoiceDates",
 source+"createPaymentReminder",source+"editPaymentReminderDraft",
 source+"updatePaymentReminder",source+"recordFinancialPayment",
 source+"updateFinancialStatus",source+"uploadFinancialAttachment"
] as const
export type FinalFinanceActionId=typeof finalFinanceActionIds[number]
const known=new Set<string>(finalFinanceActionIds)
export const finalFinanceActionAllowed=(id:string|null):id is FinalFinanceActionId=>
 typeof id==="string"&&known.has(id)
const str=(fd:FormData,key:string)=>String(fd.get(key)??"").trim()
const chk=(r:{error?:unknown})=>{if(r.error)throw Error("Finance database rejected operation")}
const decimal=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/
const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/
const isDate=(value:string)=>!value||isFinanceCalendarDate(value)
async function verifiedFinanceAdmin(db:MegaDb,a:AuthContext,signal:AbortSignal){
 if(!hasAdminRole(a))return false
 const {data:allowed,error}=await requestQueryOnce(db.rpc("upt_is_admin",{uid:a.id}),signal)
 signal.throwIfAborted()
 return !error&&allowed===true
}
async function access(db:MegaDb,a:AuthContext,adminOnly:boolean,signal:AbortSignal){
 if((!a.approved||a.account_blocked)&&!a.is_owner)throw Error("Account disabled")
 signal.throwIfAborted()
 if(a.is_owner)return
 if(await verifiedFinanceAdmin(db,a,signal))return
 if(adminOnly)throw Error("Admin required")
 const {data,error}=await requestQueryOnce(db.rpc("upt_my_portal_assignments"),signal)
 signal.throwIfAborted()
 if(error||!Array.isArray(data)||!data.some((r:any)=>r.portal==="administration"&&
  ["administrative_staff","admin"].includes(r.role)&&r.approved===true&&r.revoked_at===null))
  throw Error("Administration access required")
}
async function settlement(db:MegaDb,id:string,parent?:AbortSignal){
 try{
  const [d,p,c]=await withRequestDeadline(6000,signal=>Promise.all([
   db.from("admin_financial_documents").select("id,kind,status,gross_amount").eq("id",id).retry(false).abortSignal(signal).maybeSingle(),
   db.from("admin_financial_payments").select("amount",{count:"exact"}).eq("document_id",id).limit(1000).retry(false).abortSignal(signal),
   db.from("admin_financial_documents").select("gross_amount",{count:"exact"})
    .eq("kind","credit_note").eq("original_invoice_id",id)
    .in("status",["approved","issued","paid"]).limit(1000).retry(false).abortSignal(signal)
  ]),parent)
  if(d.error!==null||d.data?.id!==id||p.error!==null||c.error!==null||
   !Array.isArray(p.data)||!Array.isArray(c.data)||p.count===null||c.count===null||p.count>1000||c.count>1000||
   p.data.length!==p.count||c.data.length!==c.count)return null
  const grossCents=financialAmountCents(d.data.gross_amount)
  const paidCents=totalFinancialCents(p.data.map((x:{amount:unknown})=>x.amount))
  const creditedCents=totalFinancialCents(c.data.map((x:{gross_amount:unknown})=>x.gross_amount))
  return {...d.data,grossCents,paidCents,creditedCents,
   ...reconcileFinanceInvoice(grossCents,paidCents,creditedCents,d.data.status)}
 }catch{return null}
}
async function outstanding(db:MegaDb,id:string,parent?:AbortSignal){
 const row=await settlement(db,id,parent)
 if(!row||row.kind!=="sales_invoice"||row.grossCents<=0||row.overpaymentCents!==0)
  return null
 return row.outstandingCents/100
}
function todayBelgium(){
 return new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Brussels",
  year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())
}
function line(fd:FormData){
 const values=parseInvoiceLineForm(fd)
 if(!values)throw Error("Invalid invoice line")
 return values
}
async function draft(db:MegaDb,doc:string,parent:AbortSignal,select="id,status"){
 const {data,error}=await withRequestDeadline(6000,signal=>db.from("admin_financial_documents")
  .select(select.startsWith("id,")?select:"id,"+select).eq("id",doc).retry(false).abortSignal(signal).maybeSingle(),parent)
 if(error||data?.id!==doc||data.status!=="draft")throw Error("Draft only")
 return data
}
async function party(db:MegaDb,id:string,kind:string,parent:AbortSignal){
 const {data,error}=await withRequestDeadline(6000,signal=>db.from("admin_counterparties")
  .select("id,kind,payment_terms_days").eq("id",id).retry(false).abortSignal(signal).maybeSingle(),parent)
 if(error||data?.id!==id||kind==="sales_invoice"&&!["customer","both"].includes(data.kind)||
  kind==="purchase_invoice"&&!["supplier","both"].includes(data.kind))
  throw Error("Counterparty not permitted")
 return data
}
function counterpartyFields(fd:FormData){
 const name=str(fd,"name"),kind=str(fd,"kind"),emailValue=str(fd,"email")
 const street=str(fd,"street_address"),postal=str(fd,"postal_code"),city=str(fd,"city")
 const country=str(fd,"country_code").toUpperCase()
 const iban=str(fd,"iban").replace(/\s+/g,"").toUpperCase()
 const bic=str(fd,"bic").replace(/\s+/g,"").toUpperCase()
 const terms=financePaymentTerms(fd)
 const vat=str(fd,"vat_number"),enterprise=str(fd,"enterprise_number"),peppol=str(fd,"peppol_endpoint")
 if(!name||name.length>200||!["customer","supplier","both"].includes(kind)||
  emailValue.length>320||emailValue&&!email.test(emailValue)||
  street.length>300||postal.length>32||city.length>120||
  country&&!/^[A-Z]{2}$/.test(country)||
  iban&&!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)||
  bic&&!/^[A-Z0-9]{8}(?:[A-Z0-9]{3})?$/.test(bic)||
  terms===undefined||
  vat.length>32||enterprise.length>32||peppol.length>200||
  /[\u0000-\u001f]/.test(peppol))throw Error("Invalid finance contact")
 return {
  name,kind,email:emailValue||null,street_address:street||null,
  postal_code:postal||null,city:city||null,country_code:country||null,
  iban:iban||null,bic:bic||null,payment_terms_days:terms,
  vat_number:vat||null,enterprise_number:enterprise||null,peppol_endpoint:peppol||null
 }
}
function revision(fd:FormData){
 const raw=str(fd,"expected_revision")
 if(!/^[1-9]\d{0,9}$/.test(raw)||Number(raw)>2147483647)throw Error("Invalid revision")
 return Number(raw)
}
async function remindable(db:MegaDb,id:string,parent:AbortSignal){
 const {data,error}=await withRequestDeadline(6000,signal=>db.from("admin_financial_documents")
  .select("id,kind,status,due_date,gross_amount").eq("id",id).retry(false).abortSignal(signal).maybeSingle(),parent)
 const today=todayBelgium()
 if(error!==null||data?.id!==id||!overdueCustomerInvoice(data,today))throw Error("Not overdue")
 const amount=await outstanding(db,id,parent)
 if(!eligiblePaymentReminder(data,today,amount??0))throw Error("No unpaid balance")
}
export async function finalFinanceResponse(
 req:Request,db:NativeAdminActionDb,selected:FinalFinanceActionId
):Promise<Response>{
 const name=selected.slice(source.length)
 const parsed=await parseBoundedMegaRequest(req,db,selected,0,name==="uploadFinancialAttachment"?22*1024*1024:64*1024)
 if(!parsed.ok)return parsed.response
 const {fd,actor,db:client}=parsed
 const adminTool=wantsAdminFinance(fd),location=financeWorkspacePath(adminTool)
 const save=()=>redirect(location)
 const error=()=>redirect(location+"?error=1")
 const conflict=()=>redirect(location+"?conflict=1")
 const draftWriteResult=(result:Awaited<ReturnType<typeof confirmFinanceWrite>>)=>
  result==="saved"?save():result==="rejected"?error():redirect(location+"?draftUnconfirmed=1")
 const reminderResult=(result:Awaited<ReturnType<typeof confirmPaymentReminder>>)=>
  result==="saved"?save():result==="conflict"?conflict():result==="rejected"?error():redirect(location+"?reminderUnconfirmed=1")
 // A signed but unauthorized session must never return an apparently
 // successful redirect; reject it before any finance data is accessed.
 try{
  if(adminTool&&((actor.effective_role??actor.role)!=="admin"||actor.account_blocked))throw Error("Admin workspace required")
  await withRequestDeadline(3500,signal=>access(client,actor,adminTool,signal),req.signal)
 }
 catch{return failure(422,"action_failed")}
 try{
  switch(name){
   case "createCounterparty":{
    const id=crypto.randomUUID(),fields=counterpartyFields(fd)
    const result=await confirmFinanceWrite(id,signal=>requestQueryOnce(client.from("admin_counterparties").insert({id,...fields}).select("id"),signal),undefined,req.signal)
    return result==="saved"?save():result==="rejected"?error():redirect(location+"?contactUnconfirmed=1")
   }
   case "updateCounterparty":{
    const id=uuid(fd.get("counterparty_id")),fields=counterpartyFields(fd)
    const result=await confirmFinanceWrite(id,signal=>requestQueryOnce(client.from("admin_counterparties").update(fields).eq("id",id).select("id"),signal),undefined,req.signal)
    return result==="saved"?save():result==="rejected"?error():redirect(location+"?contactUnconfirmed=1")
   }
   case "createDraft":{
    const attempt=fd.get(financeDraftAttemptField)
    const invalid=()=>attempt===null?error():done("rejected",false)
    if(attempt!==null&&!validFinanceDraftAttempt(attempt))return invalid()
    const kind=str(fd,"kind")
    if(!["sales_invoice","purchase_invoice","credit_note","expense","quote"].includes(kind))
     return invalid()
    const netRaw=str(fd,"net_amount"),taxRaw=str(fd,"tax_amount")
    const issue=str(fd,"issue_date"),dueRaw=str(fd,"due_date"),eventId=str(fd,"event_id")
    const partyId=str(fd,"counterparty_id"),original=str(fd,"original_invoice_id")
    if(!decimal.test(netRaw)||!decimal.test(taxRaw)||!isDate(issue)||!isDate(dueRaw)||
      dueRaw&&(!issue||dueRaw<issue))return invalid()
    const links=await readFinanceDraftLinks({kind,eventId,partyId,originalId:original},{
     event:(id,signal)=>client.from("events").select("id").eq("id",id).retry(false).abortSignal(signal).maybeSingle(),
     party:(id,signal)=>client.from("admin_counterparties").select("id,kind,payment_terms_days").eq("id",id).retry(false).abortSignal(signal).maybeSingle(),
     original:(id,signal)=>client.from("admin_financial_documents").select("id,kind,status,currency").eq("id",id).retry(false).abortSignal(signal).maybeSingle(),
    },req.signal)
    if(links.status==="invalid")return invalid()
    if(links.status!=="ready")return attempt===null?redirect(location+"?draftUnconfirmed=1"):done("unconfirmed",false)
    const due=links.terms!==null&&!dueRaw&&issue&&["sales_invoice","purchase_invoice"].includes(kind)?
     financeDueDate(issue,links.terms):dueRaw
    if(due===null)return invalid()
    const id=attempt??crypto.randomUUID()
    const payload={
     id,kind,document_number:str(fd,"document_number").slice(0,100)||null,
     net_amount:Number(netRaw),tax_amount:Number(taxRaw),event_id:eventId?uuid(eventId):null,
     notes:str(fd,"notes").slice(0,2000)||null,status:"draft",currency:creditNoteDraftCurrency,
     counterparty_id:partyId?uuid(partyId):null,issue_date:issue||null,due_date:due||null,
     original_invoice_id:kind==="credit_note"?uuid(original):null
    }
    if(attempt!==null){
     const result=await confirmFinanceDraftAttempt(payload,actor.id,
      signal=>client.from("admin_financial_documents").insert(payload).select("id").retry(false).abortSignal(signal),
      signal=>client.from("admin_financial_documents").select("id,created_by,kind,document_number,net_amount,tax_amount,event_id,notes,status,currency,counterparty_id,issue_date,due_date,original_invoice_id")
       .eq("id",id).eq("created_by",actor.id).retry(false).abortSignal(signal).maybeSingle(),req.signal)
     return done(result,false)
    }
    const result=await confirmFinanceWrite(id,signal=>requestQueryOnce(client.from("admin_financial_documents").insert(payload).select("id"),signal),undefined,req.signal)
    return result==="saved"?save():result==="rejected"?error():redirect(location+"?draftUnconfirmed=1")
   }
   case "addInvoiceLine":case "updateInvoiceLine":case "removeInvoiceLine":{
    const doc=uuid(fd.get("document_id"))
    await draft(client,doc,req.signal)
    req.signal.throwIfAborted()
    if(name==="addInvoiceLine"){
     const id=crypto.randomUUID(),fields=line(fd)
     return draftWriteResult(await confirmFinanceWrite(id,signal=>requestQueryOnce(client.from("admin_financial_lines").insert({id,document_id:doc,...fields}).select("id"),signal),undefined,req.signal))
    }
    const id=uuid(fd.get("line_id"))
    const fields=name==="updateInvoiceLine"?line(fd):null
    return draftWriteResult(await confirmFinanceWrite(id,signal=>requestQueryOnce((fields?
     client.from("admin_financial_lines").update(fields):client.from("admin_financial_lines").delete())
     .eq("id",id).eq("document_id",doc).select("id"),signal),undefined,req.signal))
   }
   case "updateDraftNotes":
   case "updateDraftDocumentNumber":{
    const doc=uuid(fd.get("document_id"))
    const raw=name==="updateDraftNotes"?str(fd,"notes"):str(fd,"document_number")
    const key=name==="updateDraftNotes"?"notes":"document_number"
    if(raw.length>(key==="notes"?2000:100))return error()
    return draftWriteResult(await confirmFinanceWrite(doc,signal=>client.from("admin_financial_documents")
     .update({[key]:raw||null}).eq("id",doc).eq("status","draft").select("id")
     .retry(false).abortSignal(signal),undefined,req.signal))
   }
   case "updateDraftCounterparty":{
    const doc=uuid(fd.get("document_id")),partyId=str(fd,"counterparty_id")
    const existing=await draft(client,doc,req.signal,"kind,status,issue_date")
    const useTerms=fd.get("use_payment_terms")==="on"
    if(useTerms&&(!partyId||!existing.issue_date||
      !["sales_invoice","purchase_invoice"].includes(existing.kind)))return error()
    if(useTerms&&!isFinanceCalendarDate(existing.issue_date))return error()
    const p=partyId?await party(client,uuid(partyId),existing.kind,req.signal):null
    if(useTerms&&!p)throw Error('Counterparty required for payment terms')
    const due=useTerms?financeDueDate(existing.issue_date,p!.payment_terms_days):undefined
    if(due===null)return error()
    req.signal.throwIfAborted()
    return draftWriteResult(await confirmFinanceWrite(doc,signal=>client.from("admin_financial_documents")
     .update({counterparty_id:partyId?uuid(partyId):null,...(useTerms?{due_date:due}:{} )})
     .eq("id",doc).eq("status","draft").select("id").retry(false).abortSignal(signal),undefined,req.signal))
   }
   case "updateInvoiceDates":{
    const doc=uuid(fd.get("document_id")),issue=str(fd,"issue_date")
    let due=str(fd,"due_date")
    if(!isDate(issue)||!isDate(due)||due&&(!issue||due<issue))return error()
    if(fd.get("use_payment_terms")==="on"){
     if(!issue)return error()
     const existing=await draft(client,doc,req.signal,"kind,counterparty_id,status")
     if(!["sales_invoice","purchase_invoice"].includes(existing.kind)||
       !existing.counterparty_id)return error()
     const p=await party(client,uuid(existing.counterparty_id),existing.kind,req.signal)
     const calculated=financeDueDate(issue,p.payment_terms_days)
     if(calculated===null)return error()
     due=calculated
    }
    req.signal.throwIfAborted()
    return draftWriteResult(await confirmFinanceWrite(doc,signal=>client.from("admin_financial_documents")
     .update({issue_date:issue||null,due_date:due||null})
     .eq("id",doc).eq("status","draft").select("id").retry(false).abortSignal(signal),undefined,req.signal))
   }
   case "createPaymentReminder":{
    const doc=uuid(fd.get("document_id")),recipient=str(fd,"recipient_email")
    const subject=str(fd,"subject"),body=str(fd,"body")
    if(!validReminderRecipient(recipient)||
      !subject||subject.length>200||!body||body.length>10000)return error()
    await remindable(client,doc,req.signal)
    const next=await readNextPaymentReminder(signal=>client.from("admin_payment_reminders")
     .select("reminder_number").eq("document_id",doc).order("reminder_number",{ascending:false}).limit(1)
     .retry(false).abortSignal(signal),req.signal)
    if(next===null)return redirect(location+"?reminderUnconfirmed=1")
    if(next===undefined)return error()
    const id=crypto.randomUUID()
    return reminderResult(await confirmPaymentReminder(id,false,signal=>client.from("admin_payment_reminders").insert({
     id,document_id:doc,reminder_number:next,recipient_email:recipient,
     subject,body,status:"draft"
    }).select("id").retry(false).abortSignal(signal),req.signal))
   }
   case "editPaymentReminderDraft":{
    const id=uuid(fd.get("reminder_id")),version=revision(fd)
    const recipient=str(fd,"recipient_email"),subject=str(fd,"subject"),body=str(fd,"body")
    if(recipient.length>320||!email.test(recipient)||!subject||subject.length>200||
      !body||body.length>10000)return error()
    return reminderResult(await confirmPaymentReminder(id,true,signal=>client.from("admin_payment_reminders")
     .update({recipient_email:recipient,subject,body})
     .eq("id",id).eq("status","draft").eq("revision",version).select("id").retry(false).abortSignal(signal),req.signal))
   }
   case "updatePaymentReminder":{
    await withRequestDeadline(3500,signal=>access(client,actor,true,signal),req.signal)
    const id=uuid(fd.get("reminder_id")),version=revision(fd),status=str(fd,"status")
    if(!["approved","cancelled"].includes(status))return error()
    if(status==="approved"){
     const {data:r,error:lookupError}=await withRequestDeadline(6000,signal=>client.from("admin_payment_reminders")
      .select("document_id").eq("id",id).eq("status","draft").retry(false).abortSignal(signal).maybeSingle(),req.signal)
     if(lookupError)return error()
     if(!r)return conflict()
     await remindable(client,uuid(r.document_id),req.signal)
    }
    const patch=status==="approved"?{
     status,approved_by:actor.id,approved_at:new Date().toISOString()
    }:{status}
    return reminderResult(await confirmPaymentReminder(id,true,signal=>client.from("admin_payment_reminders").update(patch)
     .eq("id",id).eq("status","draft").eq("revision",version).select("id").retry(false).abortSignal(signal),req.signal))
   }
   case "recordFinancialPayment":{
    const doc=uuid(fd.get("document_id")),payment=uuid(fd.get("payment_id"))
    const amountRaw=str(fd,"amount"),paidOn=str(fd,"paid_on"),reference=str(fd,"bank_reference")
    if(!isDate(paidOn)||!paidOn||reference.length>200)return error()
    const cents=financialPaymentCents(amountRaw),amount=cents/100
    const key={id:payment,documentId:doc,cents,paidOn,reference:reference||null}
    const unconfirmed=()=>redirect(location+"?paymentUnconfirmed=1")
    const read=(signal:AbortSignal)=>client.from("admin_financial_payments").select(financePaymentReceiptFields)
     .eq("id",payment).retry(false).abortSignal(signal).maybeSingle()
    const previous=await financePaymentReceipt(key,read,req.signal)
    if(previous==="saved")return save()
    if(previous==="conflict")return error()
    if(previous==="unconfirmed")return unconfirmed()
    const state=await settlement(client,doc,req.signal)
    if(!state||!["approved","issued","paid"].includes(state.status)||cents>state.outstandingCents){
     const replay=await financePaymentReceipt(key,read,req.signal)
     return replay==="saved"?save():replay==="unconfirmed"||!state&&replay==="missing"?unconfirmed():error()
    }
    const result=await confirmFinancePayment(key,signal=>client.from("admin_financial_payments").insert({
     id:payment,document_id:doc,amount,paid_on:paidOn,bank_reference:key.reference
    }).retry(false).abortSignal(signal),read,req.signal)
    return result==="saved"?save():result==="unconfirmed"?unconfirmed():error()
   }
   case "updateFinancialStatus":{
    const id=uuid(fd.get("document_id")),status=str(fd,"status")
    if(!(["review"].includes(status)||["approved","issued","paid","void"].includes(status)&&
      (actor.is_owner||await withRequestDeadline(3500,signal=>verifiedFinanceAdmin(client,actor,signal),req.signal))))return error()
    const current=await readFinanceStatus(id,signal=>client.from("admin_financial_documents")
     .select("id,status").eq("id",id).abortSignal(signal).maybeSingle(),req.signal)
    if(!current)return error()
    const transitions:Record<string,string[]>={draft:["review"],review:["approved"],
     approved:["issued","paid","void"],issued:["paid","void"]}
    if(!transitions[current]?.includes(status))return conflict()
    if(status==="paid"){
     const s=await settlement(client,id,req.signal)
     if(!s||s.grossCents<=0||s.outstandingCents!==0||s.overpaymentCents!==0)
      return error()
    }
    const patch:{status:string;approved_by?:string;approved_at?:string}={status}
    if(status==="approved"){patch.approved_by=actor.id;patch.approved_at=new Date().toISOString()}
    return draftWriteResult(await confirmFinanceWrite(id,signal=>client.from("admin_financial_documents")
     .update(patch).eq("id",id).eq("status",current).select("id,status").retry(false).abortSignal(signal),status,req.signal))
   }
   case "uploadFinancialAttachment":{
    const doc=uuid(fd.get("document_id")),file=fd.get("file")
    if(!(file instanceof File))return error()
    const {data:document,error:dError}=await withRequestDeadline(6000,signal=>client.from("admin_financial_documents")
     .select("id,status").eq("id",doc).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    if(dError!==null||document?.id!==doc||!["draft","review"].includes(document.status))return error()
    const validation=await validateUploadSecurity(file)
    if(!["application/pdf","image/jpeg","image/png","image/webp"].includes(validation.mime))
     return error()
    const bytes=new Uint8Array(await file.arrayBuffer())
    if(bytes.byteLength!==validation.size||!bytes.length||bytes.length>20*1024*1024)
     return error()
    const digest=await crypto.subtle.digest("SHA-256",bytes)
    const sha=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("")
    const preflight=await inspectFinancialAttachmentDuplicate(client,doc,sha,req.signal)
    if(preflight==='unconfirmed')return redirect(location+"?attachmentUnconfirmed=1")
    if(preflight==='duplicate')return redirect(location+"?duplicate=1")
    const path=actor.id+"/"+crypto.randomUUID()+"."+validation.extension
    const storage=client.storage.from("admin-financial-attachments")
    const uploaded=await withRequestDeadline(20_000,()=>storage.upload(path,bytes,{contentType:validation.mime,upsert:false}),req.signal).catch(()=>null)
    if(uploaded?.error===undefined||req.signal.aborted)return redirect(location+"?attachmentUnconfirmed=1")
    if(uploaded.error!==null)return error()
    const attachment={
     document_id:doc,storage_path:path,original_name:safeUploadName(file.name),
     mime_type:validation.mime,size_bytes:validation.size,uploaded_by:actor.id,
     sha256:sha
    }
    const outcome=await confirmFinancialAttachment(client,attachment,()=>client.from("admin_financial_attachments").insert(attachment))
    if(outcome==='duplicate'){
     try{await withRequestDeadline(3500,()=>storage.remove([path]),req.signal)}catch{/* The earlier document remains intact. */}
     return redirect(location+"?duplicate=1")
    }
    if(outcome==='unconfirmed')return redirect(location+"?attachmentUnconfirmed=1")
    return save()
   }
   default:return failure(404,"unknown_action")
  }
 }catch{return error()}
}
