// Native source-exact READ-only bank and provider settlement registers.
// Preserve SQL/RLS, amounts and responses while reading complete bounded pages
// from app/api/administration/{bank-statements,provider-settlements}/route.ts.
// Worker must verify the original signed session AND upt_can_manage_administration.
import {readCompleteRowPages} from "../../../lib/complete-row-pages.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import type {SupabaseClient} from "@supabase/supabase-js"
import {financialAmountCents} from "../../../lib/administration/finance-reconciliation.ts"
import {isBankLedgerDate} from "../../../lib/administration/bank-statement-import.ts"
import {postgresJsonTimestamp} from "../../../lib/postgres-json-timestamp.ts"
import {parseCents} from "../../../lib/administration/provider-bank-settlement.ts"
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})
type ReadPage<T>={data:T[]|null;error:unknown;count:number|null}
type BoundQuery<T>={retry(enabled:boolean):{abortSignal(signal:AbortSignal):PromiseLike<T>}}
function registerReaders(parent:AbortSignal){
 // Once one required read fails, no sibling can produce a usable register.
 const incomplete=new AbortController()
 const signal=AbortSignal.any([parent,incomplete.signal])
 const stop=()=>{incomplete.abort();return null}
 // Budget for the whole GET, not one budget per table. Leave headroom for
 // session/role checks on the existing Main Worker.
 let remaining=38
 function read<T>(run:()=>BoundQuery<T>){
  signal.throwIfAborted()
  if(remaining--<=0)throw Error('Bank register read budget exceeded')
  return run().retry(false).abortSignal(signal)
 }
 function pages<T>(fetch:(from:number,to:number)=>BoundQuery<ReadPage<T>>,identity:(row:T)=>unknown){
  return readCompleteRowPages((from,to)=>read(()=>fetch(from,to)),identity,undefined,signal)
 }
 return {read,pages,stop}
}
export async function nativeBankStatementRegister(db:SupabaseClient,parent?:AbortSignal){
 try{return await withRequestDeadline(8_000,signal=>readBankStatementRegister(db,signal),parent)}
 catch{return response({error:'statement_or_invoice_data_unavailable'},503)}
}
async function approvalAvailable(pending:PromiseLike<{data:unknown;error:unknown}>):Promise<boolean>{
 const result=await pending
 if(result?.error||typeof result?.data!=='boolean')throw Error('Approval permission unavailable')
 return result.data
}
async function readBankStatementRegister(db:SupabaseClient,signal:AbortSignal){
 const {read,pages,stop}=registerReaders(signal)
 const all=await Promise.all([
  pages((from,to)=>db.from('admin_bank_statement_transactions')
   .select('id,transaction_id,booked_on,direction,amount_cents,currency,payment_reference,description,linked_document_id,posted_payment_id,ignored_at,ignored_reason',{count:'exact'})
   .order('booked_on',{ascending:false}).order('id',{ascending:false}).range(from,to),row=>row.id),
  pages((from,to)=>db.from('admin_financial_documents')
   .select('id,document_number,kind,status,currency',{count:'exact'})
   .in('kind',['sales_invoice','purchase_invoice']).in('status',['approved','issued','paid'])
   .order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,to),row=>row.id),
  pages((from,to)=>db.from('admin_financial_payments')
   .select('id,document_id,amount,paid_on,bank_reference',{count:'exact'})
   .order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,to),row=>row.id),
  pages((from,to)=>db.from('admin_provider_bank_settlements').select('bank_statement_id',{count:'exact'})
   .order('bank_statement_id').range(from,to),row=>row.bank_statement_id),
  approvalAvailable(read(()=>db.rpc('upt_is_admin')))
 ]).catch(stop)
 if(!all)return response({error:'statement_or_invoice_data_unavailable'},503)
 const [statements,documents,payments,providerSettlements,permission]=all
 const ids=documents.map(document=>document.id)
 if(ids.some(id=>!uuid.test(id)))return response({error:'invalid_bank_reconciliation_data'},503)
 const balances:{document_id:string;outstanding_amount:unknown}[]=[]
 try{
  for(let offset=0;offset<ids.length;offset+=100){
   const batch=ids.slice(offset,offset+100)
   const result=await read(()=>db.from('admin_financial_payment_balances')
    .select('document_id,outstanding_amount',{count:'exact'}).in('document_id',batch).limit(batch.length))
   if(result.error||result.data===null||result.count!==batch.length||result.data.length!==batch.length||
      result.data.some(item=>!batch.includes(item.document_id)))throw Error('Incomplete balances')
   balances.push(...result.data)
  }
 }catch{return response({error:'invoice_balance_data_unavailable'},503)}
 const byId=new Map<string,number>()
 try{
  for(const item of balances){
   if(typeof item.document_id!=='string'||!uuid.test(item.document_id)||byId.has(item.document_id))throw Error('Duplicate balance')
   byId.set(item.document_id,financialAmountCents(item.outstanding_amount))
  }
  const openInvoices=new Set(documents.filter(row=>row.status==='approved'||row.status==='issued').map(row=>row.id))
  const outputDocuments=documents.map(document=>{
   if(typeof document.id!=='string'||!uuid.test(document.id)||document.currency!=='EUR'
      ||!['approved','issued','paid'].includes(document.status)
      ||!['sales_invoice','purchase_invoice'].includes(document.kind))throw Error('Invalid invoice')
   const outstandingCents=byId.get(document.id)
   if(outstandingCents===undefined)throw Error('Missing balance')
   return {
    id:document.id,number:document.document_number??document.id,
    kind:document.kind,outstandingCents
   }
  }).filter(document=>document.outstandingCents>0&&openInvoices.has(document.id))
  const settledBankIds=new Set(providerSettlements.map(row=>row.bank_statement_id))
  const outputStatements=statements.map(statement=>{
   const raw=statement.amount_cents
   if((typeof raw!=='number'&&typeof raw!=='string')||!/^[1-9][0-9]{0,10}$/.test(String(raw))
    ||!Number.isSafeInteger(Number(raw))||Number(raw)>99_999_999_999
    ||typeof statement.id!=='string'||!uuid.test(statement.id)
    ||!['credit','debit'].includes(statement.direction)||statement.currency!=='EUR'
    ||typeof statement.transaction_id!=='string'||!isBankLedgerDate(statement.booked_on))
    throw Error('Invalid bank record')
   return {...statement,amount_cents:Number(raw),provider_settled:settledBankIds.has(statement.id)}
  })
  const eligibleDocuments=new Map(documents.map(document=>[document.id,document]))
  const existingPayments=payments.flatMap(payment=>{
   const document=eligibleDocuments.get(payment.document_id)
   if(!document||typeof payment.bank_reference!=='string'||!payment.bank_reference.trim()||
      payment.bank_reference.startsWith('BANKSTMT:'))return []
   if(typeof payment.id!=='string'||!uuid.test(payment.id)||
      !isBankLedgerDate(payment.paid_on))
    throw Error('Invalid existing payment')
   return [{id:payment.id,documentId:payment.document_id,
    documentNumber:document.document_number??document.id,
    amountCents:financialAmountCents(payment.amount),paidOn:payment.paid_on,
    bankReference:payment.bank_reference,kind:document.kind}]
  })
  return response({statements:outputStatements,invoices:outputDocuments,existingPayments,
   canApprove:permission})
 }catch{return response({error:'invalid_bank_reconciliation_data'},503)}
}
/** Store claimed bank transactions; never mark an invoice paid without a separate Admin decision. */
export async function nativeProviderSettlementRegister(db:SupabaseClient,parent?:AbortSignal){
 try{return await withRequestDeadline(8_000,signal=>readProviderSettlementRegister(db,signal),parent)}
 catch{return reply({error:'settlement_register_incomplete'},503)}
}
async function readProviderSettlementRegister(db:SupabaseClient,signal:AbortSignal){
 const {read,pages,stop}=registerReaders(signal)
 const all=await Promise.all([
  pages((from,to)=>db.from('admin_bank_statement_transactions')
   .select('id,booked_on,transaction_id,amount_cents,payment_reference,direction,currency,posted_payment_id,ignored_at',{count:'exact'})
   .eq('direction','credit').is('posted_payment_id',null).is('ignored_at',null)
   .order('booked_on',{ascending:false}).order('id',{ascending:false}).range(from,to),row=>row.id),
  pages((from,to)=>db.from('admin_provider_transactions')
   .select('id,event_id,provider,transaction_id,status,amount_cents,currency',{count:'exact'})
   .in('provider',['eventix','sumup']).in('status',['paid','refunded'])
   .order('occurred_at',{ascending:false}).order('id',{ascending:false}).range(from,to),row=>row.id),
  pages((from,to)=>db.from('admin_provider_bank_settlements')
   .select('id,bank_statement_id,provider,event_id,gross_cents,fee_cents,payout_cents,note,approved_at',{count:'exact'})
   .order('approved_at',{ascending:false}).order('id',{ascending:false}).range(from,to),row=>row.id),
  pages((from,to)=>db.from('admin_provider_bank_settlement_items')
   .select('provider_transaction_id',{count:'exact'}).order('provider_transaction_id').range(from,to),row=>row.provider_transaction_id),
  approvalAvailable(read(()=>db.rpc('upt_is_admin')))
 ]).catch(stop)
 if(!all)return reply({error:'settlement_register_incomplete'},503)
 const [banks,provider,settlements,links,permission]=all
 try{
  const settledBanks=new Set<string>()
  for(const row of settlements){
   const gross=parseCents(row.gross_cents),fee=parseCents(row.fee_cents),payout=parseCents(row.payout_cents)
   if(!uuid.test(row.id)||!uuid.test(row.bank_statement_id)||!uuid.test(row.event_id)||
      !['eventix','sumup'].includes(row.provider)||postgresJsonTimestamp(row.approved_at)===null||
      gross===null||fee===null||payout===null||payout===0||gross-fee!==payout||
      settledBanks.has(row.bank_statement_id.toLowerCase()))throw Error('Invalid settlement history')
   settledBanks.add(row.bank_statement_id.toLowerCase())
  }
  const settledTransactions=new Set<string>()
  for(const row of links){
   if(!uuid.test(row.provider_transaction_id))throw Error('Invalid settled transaction')
   const id=row.provider_transaction_id.toLowerCase()
   if(settledTransactions.has(id))throw Error('Duplicate settled transaction')
   settledTransactions.add(id)
  }
  const bankStatements=banks.filter(row=>!settledBanks.has(row.id.toLowerCase())).map(row=>{
   const amount=parseCents(row.amount_cents)
   if(amount===null||amount===0||!uuid.test(row.id)||row.currency!=='EUR'||!isBankLedgerDate(row.booked_on)||
      row.direction!=='credit'||row.posted_payment_id!==null||row.ignored_at!==null||
      typeof row.transaction_id!=='string'||!row.transaction_id.trim()||
      typeof row.payment_reference!=='string')throw Error('Invalid bank row')
   return {id:row.id,booked_on:row.booked_on,transaction_id:row.transaction_id,
    amount_cents:amount,payment_reference:row.payment_reference}
  })
  const transactions=provider.filter(row=>!settledTransactions.has(row.id.toLowerCase())).map(row=>{
   const amount=parseCents(row.amount_cents)
   if(amount===null||amount===0||!uuid.test(row.id)||!uuid.test(row.event_id)||row.currency!=='EUR'||
      !['eventix','sumup'].includes(row.provider)||!['paid','refunded'].includes(row.status)||
      typeof row.transaction_id!=='string'||!row.transaction_id.trim())throw Error('Invalid provider row')
   return {id:row.id,event_id:row.event_id,provider:row.provider,
    transaction_id:row.transaction_id,status:row.status,amount_cents:amount}
  })
  return reply({bankStatements,transactions,settlements,canApprove:permission})
 }catch{return reply({error:'invalid_settlement_register'},503)}
}
