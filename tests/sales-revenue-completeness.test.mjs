import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkedLegacySale,validLegacyRegister,MAX_REVENUE_TRANSACTIONS,revenueCoverageComplete,summarizeSalesRevenue} from '../lib/sales/revenue-summary.ts'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('registered sales are calculated over the entire selected scope, with refunds deducted exactly once',()=>{
  const rows=[
    {transaction_type:'sale',total_cents:1200,payment_method:'card',sale_category:'merch'},
    {transaction_type:'sale',total_cents:700,payment_method:'cash',sale_category:'token'},
    {transaction_type:'refund',total_cents:200,payment_method:'card',sale_category:'merch'},
  ]
  assert.deepEqual(summarizeSalesRevenue(rows),{event:1700,merch:1000,token:700,cash:700,card:1000,gross:1900,refundedCash:0,refundedCard:200})
  assert.equal(revenueCoverageComplete(rows.length,rows.length),true)
})

test('unknown counts, missing pages and oversized scopes are not presented as complete revenue',()=>{
  assert.equal(revenueCoverageComplete(null,1000),false)
  assert.equal(revenueCoverageComplete(1001,1000),false)
  assert.equal(revenueCoverageComplete(1001,1001),true)
  assert.equal(revenueCoverageComplete(MAX_REVENUE_TRANSACTIONS,MAX_REVENUE_TRANSACTIONS),true)
  assert.equal(revenueCoverageComplete(MAX_REVENUE_TRANSACTIONS+1,MAX_REVENUE_TRANSACTIONS+1),false)
  assert.equal(revenueCoverageComplete(-1,0),false)
  assert.throws(()=>summarizeSalesRevenue([{transaction_type:'sale',total_cents:1.5,payment_method:'cash',sale_category:'token'}]))
})

test('sales page scopes database reads before pagination and never displays incomplete totals',()=>{
  const page=read('components/sales/sales-report.tsx')
  assert.match(page,/\.eq\('event_id',selected\.id\)/)
  assert.match(page,/firstQuery\.eq\('workplace_id',selectedWorkplaceId\)/)
  assert.match(page,/pageQuery\.eq\('workplace_id',selectedWorkplaceId\)/)
  assert.match(page,/selectedWorkplaceId=workplaces\.find\(row=>row\.id===requestedWorkplace\)/)
  assert.match(page, /count:'exact'/)
  assert.match(page,/revenueCoverageComplete\(transactionCount,revenueRows\.length\)/)
  assert.match(page,/new Set\(transactions\.map\(row=>row\.id\)\)/)
  assert.match(page,/cents===null\|\|seenTransactionIds\.has\(row\.id\)/)
  assert.match(page,/revenueTotals\?money\(revenueTotals\.event\):'—'/)
  assert.doesNotMatch(page,/transactions=transactions\.filter\(transaction=>transaction\.workplace_id===params\.workplace\)/)
  assert.doesNotMatch(page,/money\(eventRevenue\)/)
})

test('invalid workplace stays scoped and outages cannot masquerade as an empty register',()=>{
 const page=read('components/sales/sales-report.tsx')
 assert.match(page,/workplaceUnavailable=workplaceRequested&&!workplaceLoadError&&!selectedWorkplaceId/)
 assert.ok(page.indexOf('if(!workplaceUnavailable&&!workplaceLoadError)')<page.indexOf("const firstQuery=s.from('sales_transactions')"))
 assert.match(page,/next\.count!==transactionCount/)
 assert.match(page,/\? \(revenueComplete&&<p[^>]*>\{sourceCopy\.empty\}/)
 assert.match(page,/aria-describedby=\{'sales-price-text-help-'\+workplace\.id\}/)
 assert.match(page,/aria-describedby=\{'sales-price-file-help-'\+workplace\.id\}/)
})

test('original sales reconcile exact quantity, unit cents and scope without turning missing money into zero',()=>{
 const row={id:'sale',event_id:'event',workplace_id:'desk',created_at:'2026-12-07T10:00:00Z',product_name:'Shirt',
  quantity:2,unit_price_cents:619,total_cents:'1238',transaction_type:'sale',sale_category:'merch',payment_method:'cash'}
 assert.equal(checkedLegacySale(row,'event','desk'),1238)
 assert.equal(checkedLegacySale({...row,unit_price_cents:0,total_cents:0},'event'),0)
 assert.equal(checkedLegacySale(row,'event','other'),null)
 for(const patch of [{total_cents:null},{total_cents:''},{total_cents:false},{total_cents:'1e3'},{total_cents:-1238},
  {total_cents:1237},{quantity:0},{unit_price_cents:619.5},{created_at:''},{sale_category:'unexpected'}]){
  assert.equal(checkedLegacySale({...row,...patch},'event'),null,JSON.stringify(patch))
 }
 const register={event_id:'event',workplace_id:'desk',opening_cash_cents:0}
 assert.equal(validLegacyRegister(register,'event'),true)
 for(const opening_cash_cents of [null,'0',-1,2.1])assert.equal(validLegacyRegister({...register,opening_cash_cents},'event'),false)
 assert.equal(validLegacyRegister(register,'other'),false)
})
