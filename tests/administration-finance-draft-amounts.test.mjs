import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const source=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
const start=source.indexOf('async function createDraft(')
const action=source.slice(start,source.indexOf('\nasync function ',start+1))

test('draft creation validates amounts server-side before numeric conversion',()=>{
 assert.ok(action.includes("String(formData.get('net_amount')??'').trim()"))
 assert.ok(action.includes("String(formData.get('tax_amount')??'').trim()"))
 assert.ok(action.includes('if(!validAmount(netRaw)||!validAmount(taxRaw))return invalid()'))
 assert.ok(action.indexOf('if(!validAmount(netRaw)')<action.indexOf('const net=Number(netRaw)'))
})

test('financial draft amount format rejects empty, negative and over-precise values',()=>{
 const validAmount=value=>/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value)
 for(const value of ['0','0.00','12','12.5','12.50','999999999.99'])assert.equal(validAmount(value),true,value)
 for(const value of ['',' ','-1','1.234','1e3','Infinity','NaN','01','1000000000','1,50'])assert.equal(validAmount(value),false,value)
})

test('payment recording rejects fractional cents before reconciliation or database writes',()=>{
 const start=source.indexOf('async function recordFinancialPayment(')
 const end=source.indexOf('async function updateFinancialStatus(',start)
 assert.ok(start>=0&&end>start)
 const action=source.slice(start,end)
 assert.ok(action.includes("String(formData.get('amount')??'').trim()"))
 const parsed=action.indexOf('financialPaymentCents(amountRaw)')
 assert.ok(parsed>0&&parsed<action.indexOf('const amount=amountCents/100'))
 assert.ok(parsed<action.indexOf('financePaymentReceipt('))
 assert.ok(action.includes('amountCents>settlement.outstandingCents'))
})

test('financial attachment uploads require canonical UUIDs and editable document states',()=>{
 const start=source.indexOf('async function uploadFinancialAttachment(')
 const end=source.indexOf('\nexport const dynamic',start)
 assert.ok(start>=0&&end>start)
 const action=source.slice(start,end)
 assert.ok(action.includes("if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(documentId)"))
 assert.ok(action.includes("target.data?.id!==documentId"))
 assert.ok(action.includes("!['draft','review'].includes(target.data.status)"))
 assert.ok(action.includes("validateUploadSecurity(file)"))
 assert.ok(action.includes("upsert:false"))
})

test('finance cleans its new private object only after a definite duplicate rejection',()=>{
 const start=source.indexOf('async function uploadFinancialAttachment(')
 const end=source.indexOf('\nexport const dynamic',start)
 const action=source.slice(start,end)
 const duplicate=action.indexOf("if(outcome==='duplicate')")
 assert.ok(action.includes("const storage=supabase.storage.from('admin-financial-attachments')"))
 const cleanup=action.indexOf('withRequestDeadline(3500,()=>storage.remove([path]))')
 const unconfirmed=action.indexOf("if(outcome==='unconfirmed')")
 assert.ok(action.indexOf('confirmFinancialAttachment(')<duplicate)
 assert.ok(duplicate>=0&&cleanup>duplicate&&unconfirmed>cleanup)
 assert.equal((action.match(/\.remove\(\[path\]\)/g)||[]).length,1)
 assert.match(action,/if\(outcome==='unconfirmed'\)redirect\(location\+'\?attachmentUnconfirmed=1'\)/)
})

test('adding invoice lines validates the complete canonical document UUID',()=>{
 const start=source.indexOf('async function addInvoiceLine(')
 const end=source.indexOf('async function updateInvoiceLine(',start)
 assert.ok(start>=0&&end>start)
 const action=source.slice(start,end)
 assert.match(action,/const uuid=.*\{12\}\$\/i/)
 assert.match(action,/if\(!uuid\.test\(documentId\)/)
 assert.match(action,/readFinanceStatus\(documentId,signal=>requestQueryOnce\([\s\S]*?\.eq\('id',documentId\)[\s\S]*?,signal\)\)\s+if\(draft!=='draft'\)/)
})

test('invoice line create and update reject empty and over-precise numeric inputs',()=>{
 for(const [name,next] of [['addInvoiceLine','updateInvoiceLine'],['updateInvoiceLine','removeInvoiceLine']]){
  const start=source.indexOf('async function '+name+'(')
  const end=source.indexOf('async function '+next+'(',start+1)
  const action=source.slice(start,end)
  assert.match(action,/const line=parseInvoiceLineForm\(formData\)/)
  assert.match(action,/\|\|!line\)redirect/)
  assert.ok(action.indexOf('parseInvoiceLineForm')<action.indexOf(".from('admin_financial_lines')"))
 }
})

test('counterparty payment terms validate stored issue dates before arithmetic',()=>{
 const start=source.indexOf('async function updateDraftCounterparty(')
 const end=source.indexOf('async function updateDraftNotes(',start)
 assert.ok(start>=0&&end>start)
 const action=source.slice(start,end)
 assert.ok(action.includes('!isFinanceCalendarDate(document.issue_date)'))
 assert.ok(action.indexOf('!isFinanceCalendarDate(document.issue_date)')<action.indexOf('financeDueDate(document.issue_date,party.payment_terms_days)'))
 assert.ok(action.includes("if(calculatedDueDate===null)redirect(location+'?error=1')"))
})

test('payment reminders reuse exact-cent settlement and reject overpayment',()=>{
 const start=source.indexOf('async function reminderOutstanding(')
 const end=source.indexOf('function belgianToday()',start)
 assert.ok(start>=0&&end>start)
 const action=source.slice(start,end)
 assert.ok(action.includes('loadFinancialSettlement(supabase,documentId)'))
 assert.ok(action.includes("settlement.kind!=='sales_invoice'"))
 assert.ok(action.includes('settlement.overpaymentCents!==0'))
 assert.ok(action.includes('settlement.outstandingCents/100'))
 assert.ok(!action.includes('Math.round('))
})
