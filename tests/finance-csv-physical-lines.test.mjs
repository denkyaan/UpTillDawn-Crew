import test from 'node:test'
import assert from 'node:assert/strict'
import {validateTicketSalesCsv} from '../lib/administration/ticket-import.ts'
import {validateProviderTransactionCsv} from '../lib/administration/provider-transaction-import.ts'
import {validateInvoiceLinesCsv} from '../lib/administration/invoice-line-csv.ts'
import {validateBankStatementCsv} from '../lib/administration/bank-statement-import.ts'

const event='8d4a3eb1-45c2-48c6-b2cb-d4c17e8e974e'
const fixtures=[
 ['tickets','external_id,event_id,quantity,gross_amount,currency,sold_at',
  ['TICKET-1',event,'2','40.00','EUR','2026-12-20T13:00:00Z'],csv=>validateTicketSalesCsv(csv,event)],
 ['eventpay','transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at',
  ['TERMINAL-1','FIXTURE','bar','SALE-1','paid','8.00','EUR','2026-12-20T13:00:00Z'],
  csv=>validateProviderTransactionCsv(csv,event,'FIXTURE',500,'eventpay')],
 ['supplier invoice','description,quantity,unit_price,vat_rate',
  ['Example supplier item','1','60.00','21'],validateInvoiceLinesCsv],
 ['bank statement','transaction_id,booked_on,direction,amount,currency,payment_reference,description',
  ['BANK-1','2026-12-20','credit','60.00','EUR','Sale reference','Example bank transfer'],validateBankStatementCsv],
]
for(const [kind,header,values,validate] of fixtures)test(kind+' reports the exact broken quote line and rejects the whole CSV',()=>{
 const valid=values.join(',')
 for(const [nl,expected,bad] of [
  ['\r\n',4,'bad"quote'],
  ['\n',5,'"line\nsecond"x'],
  ['\r',4,'"unclosed'],
 ]){
  const input=[header,valid,'',[bad,...values.slice(1)].join(',')].join(nl)
  const result=validate(input)
  assert.deepEqual(result.rows,[])
  assert.deepEqual(result.errors.map(error=>error.line),[expected],input)
  for(const [key,value] of Object.entries(result))if(key!=='rows'&&key!=='errors')assert.equal(value,0,key)
 }
 assert.deepEqual(validate([header,valid].join('\r\n')).errors,[])
})
for(const [kind,header,values,validate] of fixtures.slice(2))test(kind+' counts blank physical lines and requires real separate header cells',()=>{
 const emptyField=['',...values.slice(1)]
 const first=['"first\nsecond"',...values.slice(1)]
 const two=validate([header,'',first.join(','),'',emptyField.join(',')].join('\n'))
 assert.deepEqual(two.rows,[])
 assert.deepEqual(two.errors.map(error=>error.line),[3,6])
 const headerCell=validate(['"'+header+'"',values.join(',')].join('\n'))
 assert.deepEqual(headerCell.rows,[])
 assert.equal(headerCell.errors[0]?.line,1)
 const canonical=validate([header.split(',').map(col=>'"'+col+'"').join(','),values.join(',')].join('\n'))
 assert.equal(canonical.rows.length,1)
 assert.deepEqual(canonical.errors,[])
})
