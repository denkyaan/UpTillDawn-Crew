import {confirmPaymentReminder,nextPaymentReminderNumber,reminderUnconfirmed} from '../lib/administration/payment-reminder-draft.ts'
import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {eligiblePaymentReminder,paymentReminderDraft,validReminderRecipient} from "../lib/administration/payment-reminder-draft.ts"

const today="2026-12-03"
const invoice={kind:"sales_invoice",status:"approved",due_date:"2026-12-02"}
test("only overdue unpaid customer invoices offer the reminder draft",()=>{
 assert.equal(eligiblePaymentReminder(invoice,today,0.01),true)
 assert.equal(eligiblePaymentReminder({...invoice,status:"issued"},today,1),true)
 for(const change of [{kind:"purchase_invoice"},{kind:"credit_note"},{status:"draft"},{status:"paid"},{due_date:today},{due_date:null}]){
  assert.equal(eligiblePaymentReminder({...invoice,...change},today,1),false)
 }
 for(const balance of [0,-1,0.001,NaN]) assert.equal(eligiblePaymentReminder(invoice,today,balance),false)
})
test("draft suggestions use only a valid linked customer address without inventing one",()=>{
 for(const locale of ["nl","fr","en","de"]){
  const valid=paymentReminderDraft(locale,"INV-1",{kind:"customer",email:" customer@example.test "})
  assert.equal(valid.recipient,"customer@example.test")
  assert.match(valid.subject,/INV-1/)
  assert.ok(valid.body.length>30)
  assert.equal(paymentReminderDraft(locale,null,{kind:"supplier",email:"supplier@example.test"}).recipient,"")
  assert.equal(paymentReminderDraft(locale,null,{kind:"both",email:"wrong @"}).recipient,"")
  assert.equal(paymentReminderDraft(locale,null,undefined).recipient,"")
 }
 assert.equal(validReminderRecipient("a@example.test\nBcc:a@b.test"),false)
})
test("the canonical shared finance page keeps submission explicit",()=>{
 const finance=readFileSync(new URL("../app/(app)/portals/administration/finance/page.tsx",import.meta.url),"utf8")
 assert.match(finance,/eligiblePaymentReminder\(d,today,outstandingFor\(d\.id\)\)/)
 assert.match(finance,/form action=\{createPaymentReminder\}/)
 assert.match(finance,/name="recipient_email" defaultValue=\{draft.recipient\}/)
 assert.match(finance,/status:'draft'/)
})


test('only an authoritative prior sequence allows drafting the next reminder',()=>{
 assert.equal(nextPaymentReminderNumber([]),1)
 assert.equal(nextPaymentReminderNumber([{reminder_number:8}]),9)
 assert.equal(nextPaymentReminderNumber([{reminder_number:9}]),undefined,'only the verified cap is intentional')
 for(const rows of [null,{},[null],[{}],[{reminder_number:0}],[{reminder_number:'3'}],[{reminder_number:2.5}],[{reminder_number:10}],[{reminder_number:3},{reminder_number:2}]])
  assert.equal(nextPaymentReminderNumber(rows),null,'incomplete history is not proof of reaching the cap')
 assert.deepEqual(Object.keys(reminderUnconfirmed),['nl','fr','en','de'])
 assert.equal(new Set(Object.values(reminderUnconfirmed)).size,4)
})

test('reminder deadline reports uncertainty once, even if a later exact receipt arrives',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let runs=0,finish
 const pending=confirmPaymentReminder('fixture-row',true,()=>{
  runs++
  return new Promise(ok=>{finish=ok})
 })
 await Promise.resolve()
 assert.equal(runs,1)
 t.mock.timers.tick(8000)
 assert.equal(await pending,'unconfirmed')
 finish({data:[{id:'fixture-row'}],error:null})
 await Promise.resolve()
 assert.equal(runs,1)
})

test('reminder number lookup distinguishes a stalled or failed read from a verified history',async()=>{
 const {readNextPaymentReminder}=await import('../lib/administration/payment-reminder-draft.ts')
 let calls=0, signal
 const stalled=await readNextPaymentReminder(transport=>{
  calls++
  signal=transport
  return new Promise(()=>{})
 },undefined,6)
 assert.equal(stalled,null)
 assert.equal(calls,1)
 assert.equal(signal.aborted,true)
 assert.equal(await readNextPaymentReminder(async()=>({data:[],error:{code:'fixture_read_failed'}})),null)
 assert.equal(await readNextPaymentReminder(async()=>({data:[],error:null})),1)
 assert.equal(await readNextPaymentReminder(async()=>({data:[{reminder_number:4}],error:null})),5)
 assert.equal(await readNextPaymentReminder(async()=>({data:[{reminder_number:9}],error:null})),undefined)
 assert.equal(await readNextPaymentReminder(async()=>({data:[{reminder_number:10}],error:null})),null)
 assert.equal(await readNextPaymentReminder(async()=>({data:[{}],error:null})),null)
})
