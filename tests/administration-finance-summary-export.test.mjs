import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {financeCsv} from '../lib/administration/finance-report.ts'
import {validateFinanceSummary} from '../lib/administration/finance-summary.ts'
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8')
test('accepts only safe nonnegative invoice reconciliation counts',()=>{
 assert.equal(validateFinanceSummary({unpaid:'0',partial:'1',settled:'42',overpaid:'0'}),true)
 for(const value of [null,[],{}, {unpaid:'-1',partial:'0',settled:'0',overpaid:'0'},{unpaid:'0',partial:'1.5',settled:'0',overpaid:'0'},{unpaid:'0',partial:'0',settled:'9007199254740992',overpaid:'0'}])assert.equal(validateFinanceSummary(value),false)
})
test('finance summary export is authorized, read-only and private',()=>{
 const route=read('../app/api/administration/finance/summary/export/route.ts')
 for(const required of ['administrationAccess(request.signal)','upt_administration_finance_summary','validateFinanceSummary(data)','financeCsv(','private, no-store','nosniff'])assert.ok(route.includes(required))
 assert.ok(!route.includes('.insert(')&&!route.includes('.update(')&&!route.includes('.delete('))
})
test('finance summary offers localized export only for valid data',()=>{
 const ui=read('../components/administration/finance-reconciliation-summary.tsx')
 assert.ok(ui.includes('!error&&valid&&<VerifiedCsvDownload'))
 assert.ok(ui.includes('/api/administration/finance/summary/export'))
 for(const label of ['CSV downloaden','Télécharger CSV','Download CSV','CSV herunterladen'])assert.ok(ui.includes(label))
})


const route=new URL('../app/api/administration/finance/summary/export/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route){
  if(id==='next/server')return next('next/server.js',context)
  if(id==='@/lib/administration/access')return {url:'data:text/javascript,'+
   encodeURIComponent('export const administrationAccess=async()=>globalThis.financeSummaryFixture'),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {GET}=await import(route).finally(()=>hook.deregister())
const fixture={unpaid:'0',partial:'1',settled:'42',overpaid:'0'}
async function exportFinance({denied,data=fixture,error,broken=false}={}){
 const calls=[]
 globalThis.financeSummaryFixture=denied?{ok:false,status:denied}:{ok:true,db:{async rpc(name){
  calls.push(name)
  assert.equal(name,'upt_administration_finance_summary')
  if(broken)throw Error('private fixture error')
  return {data,error}
 }}}
 try{return {response:await GET(new Request("https://fixture.invalid/api/administration/finance/summary/export")),calls}}finally{delete globalThis.financeSummaryFixture}
}
test('Original invoice reconciliation export returns no file on role, transport, or data failures',async()=>{
 for(const [options,status,error,read] of [
  [{denied:403},403,'forbidden',0],[{denied:503},503,'forbidden',0],
  [{broken:true},503,'report_unavailable',1],[{error:{code:'offline'}},503,'report_unavailable',1],
  [{data:null},503,'invalid_report_data',1],[{data:{...fixture,settled:'-1'}},503,'invalid_report_data',1],
 ]){
  const {response,calls}=await exportFinance(options)
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{error})
  assert.equal(response.headers.get('content-disposition'),null)
  assert.equal(calls.length,read)
 }
})
test('Original invoice reconciliation exports exactly the verified CSV with a private filename',async()=>{
 const {response,calls}=await exportFinance()
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('content-disposition'),'attachment; filename="invoice-reconciliation-summary.csv"')
 assert.deepEqual(calls,['upt_administration_finance_summary'])
 assert.equal(Buffer.from(await response.arrayBuffer()).toString(),financeCsv([
  ['status','invoice_count'],['unpaid','0'],['partial','1'],['settled','42'],['overpaid','0'],
 ]))
})
