import {isFinanceCalendarDate} from './finance-draft-links.ts'
import {financialAmountCents} from './finance-reconciliation.ts'
import {validReminderRecipient} from './payment-reminder-draft.ts'
import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

type PaymentRow={amount:unknown;paid_on:unknown;bank_reference:unknown}
type ReminderSummary={reminder_number:unknown;status:unknown;recipient_email:unknown;subject:unknown;created_at:unknown}
type ReminderRow=ReminderSummary&{revision:unknown;body:unknown}

/** An unusable history row is not a confirmed payment or a safe basis for more writes. */
export function confirmedFinancePaymentHistory(row:PaymentRow):boolean{
 if(!isFinanceCalendarDate(row.paid_on)||(row.bank_reference!==null&&typeof row.bank_reference!=='string'))return false
 try{return financialAmountCents(row.amount)>0}catch{return false}
}

export function confirmedFinanceReminderSummary(row:ReminderSummary):boolean{
 return typeof row.reminder_number==='number'&&Number.isSafeInteger(row.reminder_number)&&row.reminder_number>=1&&row.reminder_number<=9&&
  (row.status==='draft'||row.status==='approved'||row.status==='cancelled')&&
  typeof row.recipient_email==='string'&&validReminderRecipient(row.recipient_email)&&
  typeof row.subject==='string'&&row.subject.trim().length>0&&row.subject.length<=200&&
  postgresJsonTimestamp(row.created_at)!==null
}

export function confirmedFinanceReminderHistory(row:ReminderRow):boolean{
 return confirmedFinanceReminderSummary(row)&&
  typeof row.revision==='number'&&Number.isSafeInteger(row.revision)&&row.revision>=1&&
  typeof row.body==='string'&&row.body.trim().length>0&&row.body.length<=10000
}
