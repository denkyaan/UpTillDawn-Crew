import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeBankStatementRegister,nativeProviderSettlementRegister} from '../src/api/native-bank-settlement-registers.ts'
const invoice='00000000-0000-4000-8000-000000000001',payment='00000000-0000-4000-8000-000000000002'
function signedDb(paidOn,bookedOn){
 const tables={
  admin_bank_statement_transactions:bookedOn===undefined?[]:[{id:payment,booked_on:bookedOn,direction:'credit',amount_cents:1230,currency:'EUR',transaction_id:'fixture-booked',posted_payment_id:null,ignored_at:null,payment_reference:''}],
  admin_financial_documents:[{id:invoice,document_number:'INV-1',kind:'sales_invoice',status:'issued',currency:'EUR'}],
  admin_financial_payments:[{id:payment,document_id:invoice,amount:'12.30',paid_on:paidOn,bank_reference:'TRANSFER-1'}],
  admin_provider_bank_settlements:[],
  admin_provider_transactions:[],
  admin_provider_bank_settlement_items:[],
  admin_financial_payment_balances:[{document_id:invoice,outstanding_amount:'20.00'}]
 }
 return {from(name){const data=tables[name];assert.ok(data);const q={retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},select:()=>q,eq:()=>q,is:()=>q,in:()=>q,order:()=>q,range:()=>q,limit:()=>q,then:(resolve,reject)=>Promise.resolve({data,count:data.length,error:null}).then(resolve,reject)};return q},rpc(name){assert.equal(name,'upt_is_admin');return {retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve({data:true,error:null})}}}}
}
test('valid Postgres date retains existing ledger candidates; malformed date fails closed',async()=>{
 const ok=await nativeBankStatementRegister(signedDb('2026-11-27'))
 assert.equal(ok.status,200)
 const data=await ok.json()
 assert.equal(data.existingPayments[0].paidOn,'2026-11-27')
 assert.equal(data.existingPayments[0].amountCents,1230)
 for(const date of ['2026-02-29','2026-04-31','2026-11-27T00:00:00Z','invalid'])assert.equal((await nativeBankStatementRegister(signedDb(date))).status,503)
})

test('bank and payout registers compare only real date-only ledger values',async()=>{
 for(const register of [nativeBankStatementRegister,nativeProviderSettlementRegister]){
  const bodyKey=register===nativeBankStatementRegister?'statements':'bankStatements'
  const leap=await register(signedDb('2028-02-29','2028-02-29'))
  assert.equal(leap.status,200)
  assert.equal((await leap.json())[bodyKey][0].booked_on,'2028-02-29')
  for(const date of ['2027-02-29','2028-04-31','2028-02-29T00:00:00Z']){
   const result=await register(signedDb('2028-02-29',date))
   assert.equal(result.status,503)
   assert.equal((await result.json())[bodyKey],undefined)
  }
 }
})
