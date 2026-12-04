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
