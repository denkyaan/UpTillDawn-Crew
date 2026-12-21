import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {confirmsProviderSettlement,parseCents,parseEuroFee,previewProviderSettlement,reviewProviderSettlement} from '../lib/administration/provider-bank-settlement.ts'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const event='11111111-1111-4111-8111-111111111111'
const tx=(id,status,amount_cents,provider='sumup',event_id=event)=>({id,transaction_id:'P-'+id,provider,event_id,status,amount_cents})
const a=tx('22222222-2222-4222-8222-222222222222','paid',4500)
const b=tx('33333333-3333-4333-8333-333333333333','refunded',500)
test('payout calculation uses exact EUR cents and accounts for refunds and fees',()=>{
 assert.deepEqual(previewProviderSettlement([a,b],125),{provider:'sumup',eventId:event,transactionCount:2,providerNetCents:4000,feeCents:125,payoutCents:3875})
 assert.equal(parseEuroFee('1,25'),125)
 assert.equal(parseEuroFee('2.05'),205)
 assert.equal(parseEuroFee('0'),0)
 assert.equal(parseCents('99999999999'),99999999999)
})
test('invalid, duplicate, mixed provider, wrong event, empty and negative net fail closed',()=>{
 for(const value of [[],[a,a],[a,{...b,provider:'eventix'}],[a,{...b,event_id:'55555555-5555-4555-8555-555555555555'}],
  [{...a,status:'pending'}],[{...a,amount_cents:-1}],[{...a,amount_cents:1.1}],[b]]){
  assert.equal(previewProviderSettlement(value,0),null)
 }
 assert.equal(previewProviderSettlement([a],4500),null)
 assert.equal(previewProviderSettlement([a],-1),null)
 assert.equal(previewProviderSettlement([a],1.1),null)
 for(const value of ['-1','1.234','01.00','1e3','NaN','Infinity','', '1,234'])assert.equal(parseEuroFee(value),null)
})
test('settlements require Admin confirmation, row locks and immutable audit records',()=>{
 const sql=read('supabase/migrations/20261109100617_admin_provider_bank_settlements.sql')
 for(const value of ['for update','upt_is_admin(v_actor)','upt_is_approved()','cardinality(p_transactions)',
  'admin_provider_bank_settlement_items','unique references public.admin_provider_transactions',
  'v_bank.posted_payment_id is not null','v_bank.ignored_at is not null',
  "v_bank.direction<>'credit'",'v_bank.amount_cents<>v_net-v_fee',
  'prevent_resolving_provider_settled_bank_row','upt_can_manage_administration()',
  'revoke all on public.admin_provider_bank_settlements'])assert.ok(sql.includes(value),value)
 assert.doesNotMatch(sql,/grant (?:all|insert|update|delete) on public\.admin_provider_bank_settlement_items to authenticated/)
})
test('API rejects cross-site writes, validates bounded input and calls auditable SQL without posting invoices',()=>{
 const route=read('app/api/administration/provider-settlements/route.ts')
 const writes=read('modern/src/api/native-bank-settlement-writes.ts')
 for(const value of ['administrationAccess','sameOrigin(request)','approveProviderSettlement'])assert.ok(route.includes(value),value)
 for(const value of ['upt_is_admin',
  'upt_admin_settle_provider_bank_statement','previewProviderSettlement','transactionCount',
  'readStrictJson(request,32_000','abortSignal(signal)'])assert.ok(writes.includes(value),value)
 assert.doesNotMatch(route+writes,/\.from\('admin_financial_payments'\)\.insert/)
})
test('Banking shows Admin-only provider settlement with translated preview and count',()=>{
 const page=read('app/(app)/portals/administration/modules/[slug]/page.tsx')
 const ui=read('components/administration/provider-bank-settlement-workspace.tsx')
 assert.match(page,/ProviderBankSettlementWorkspace/)
 for(const locale of ['nl','fr','en','de'])assert.ok(ui.includes(locale+':{title:'))
 assert.match(ui,/previewProviderSettlement/)
 assert.match(ui,/window\.confirm/)
 assert.match(ui,/canApprove/)
 assert.match(ui,/setSelectedIds/)
})
test('the save is confirmed only by the exact matching settlement receipt',()=>{
 const preview=previewProviderSettlement([a,b],125)
 const result={id:'99999999-9999-4999-8999-999999999999',provider:'sumup',eventId:event,
  providerNetCents:'4000',feeCents:125,payoutCents:3875,transactions:2}
 assert.equal(confirmsProviderSettlement(result,preview),true)
 for(const value of [null,5,{}, {...result,id:'unknown'},{...result,provider:'eventix'},{...result,eventId:'other'},
  {...result,transactions:1},{...result,providerNetCents:3900},{...result,feeCents:0},{...result,payoutCents:3900}]){
  assert.equal(confirmsProviderSettlement(value,preview),false)
 }
})
test('on an uncertain write, only the same eligible bank and transaction scope can be reviewed again',()=>{
 const bank={id:'bank',booked_on:'2026-11-01',amount_cents:3875,transaction_id:'ledger-row',payment_reference:'reference'}
 const scope={bank,transactions:[a,b]}
 const open={bankStatements:[bank],transactions:[b,a],settlements:[],canApprove:true}
 assert.equal(reviewProviderSettlement(scope,open),'review')
 assert.equal(reviewProviderSettlement(scope,{...open,settlements:[{bank_statement_id:'another-bank'}]}),'review')
 assert.equal(reviewProviderSettlement(scope,{...open,bankStatements:[],settlements:[{bank_statement_id:bank.id}],canApprove:false}),'matched')
 for(const input of [{...open,canApprove:false},{...open,bankStatements:[]},...[
  {amount_cents:4000},{booked_on:'2026-11-02'},{transaction_id:'other'},{payment_reference:'other'}
 ].map(change=>({...open,bankStatements:[{...bank,...change}]})),{...open,transactions:[a]},...[{provider:'eventix'},{event_id:'other'},
  {status:'paid'},{amount_cents:600},{transaction_id:'other'}].map(change=>({...open,transactions:[a,{...b,...change}]}))]){
  assert.equal(reviewProviderSettlement(scope,input),'changed')
 }
})

test('settlement recovery does not unlock an ambiguous snapshot of the displayed bank or payments',()=>{
 const bank={id:'bank',booked_on:'2026-11-01',amount_cents:3875,transaction_id:'ledger-row',payment_reference:'reference'}
 const scope={bank,transactions:[a,b]}
 const open={bankStatements:[bank],transactions:[b,a],settlements:[],canApprove:true}
 assert.equal(reviewProviderSettlement(scope,{...open,transactions:[{...a,id:'unrelated'},b,a]}),'review')
 for(const snapshot of [
  {...open,bankStatements:[bank,{...bank,amount_cents:4500}]},
  {...open,bankStatements:[{...bank,amount_cents:4500},bank]},
  {...open,transactions:[{...a,amount_cents:800},b,a]},
  {...open,transactions:[a,b,{...a,amount_cents:800}]},
  {...open,transactions:[a,b,a]},
 ]){
  assert.equal(reviewProviderSettlement(scope,snapshot),'changed')
 }
 const settled={bank_statement_id:bank.id}
 assert.equal(reviewProviderSettlement(scope,{...open,settlements:[settled]}),'matched')
 assert.equal(reviewProviderSettlement(scope,{...open,settlements:[settled,settled]}),'changed')
})
