import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {withRequestDeadline} from '../lib/request-deadline.ts'

const id='10000000-0000-4000-8000-000000000001'
const other='10000000-0000-4000-8000-000000000002'
const document={id,kind:'sales_invoice',status:'draft',buyer_reference:null}
const compiled=ts.transpileModule(
 readFileSync(new URL('../app/(app)/portals/administration/modules/invoices/[id]/peppol/page.tsx',import.meta.url),'utf8'),
 {compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS}},
).outputText

function fixture({doc={data:document,error:null},lines={data:[],error:null},status=200,admin=true}={}){
 const calls=[],dismissed=Error('fixture_not_found')
 const db={from(table){
  const read={table,scope:null,signal:null,retry:null}
  const builder={select(){return builder},eq(...values){read.scope=values;return builder},order(){return builder},
   limit(){return builder},retry(value){read.retry=value;return builder},abortSignal(value){read.signal=value;return builder},
   maybeSingle(){return builder},then(resolve,reject){
    calls.push(read)
    const result=table==='admin_financial_documents'?doc:lines
    return Promise.resolve(typeof result==='function'?result():result).then(resolve,reject)
   }}
  return builder
 }}
 const jsx=(type,props)=>({type,props})
 const imports={
  'react/jsx-runtime':{jsx,jsxs:jsx},'next/link':{default:'link'},'next/navigation':{notFound(){throw dismissed}},
  '@/lib/administration/finance-workspace':{canUseAdminFinance:()=>admin,invoiceWorkspacePath:()=>'/invoices'},
  '@/components/administration/peppol-preparation':{default:'Preparation'},
  '@/components/administration/portal-access-notice':{default:'AccessNotice'},
  '@/components/administration/administration-unavailable':{AdministrationUnavailable:'Unavailable'},
  '@/components/administration/peppol-document-fields':{default:'Fields'},
  '@/lib/administration/page-access':{administrationPageAccess:async()=>status===200?{ok:true,db,user:{isAdmin:admin}}:{ok:false,status}},
  '@/lib/server-locale':{requestUiLocale:async()=>'en'},
  '@/lib/administration/peppol-copy':{peppolCopy:{en:{finance:'Finance',error:'Check unavailable'}}},
  '@/lib/request-deadline':{withRequestDeadline}
 }
 const exports={}
 runInNewContext(compiled,{exports,require(name){assert.ok(Object.hasOwn(imports,name),name);return imports[name]}})
 return {calls,dismissed,page:(adminTool=false)=>exports.default({params:Promise.resolve({id}),adminTool})}
}

test('Peppol only loads invoice lines for the exact authorized invoice receipt',async()=>{
 for(const [doc,status,outcome] of [
  [{data:null,error:{message:'fixture private error'}},200,'Unavailable'],
  [{data:{...document,id:other},error:null},200,'Unavailable'],
  [{data:undefined,error:null},200,'Unavailable'],
  [{data:null,error:null},200,'not-found'],
  [{data:document,error:null},503,'Unavailable'],
  [{data:document,error:null},403,'AccessNotice'],
 ]){
  const f=fixture({doc,status})
  if(outcome==='not-found')await assert.rejects(f.page(),f.dismissed)
  else {
   const result=await f.page(true)
   assert.equal(result.type,outcome)
   assert.doesNotMatch(JSON.stringify(result),/fixture private error/)
  }
  assert.equal(f.calls.length,status===200?1:0)
 }
 const denied=fixture({admin:false})
 await assert.rejects(denied.page(true),denied.dismissed)
 assert.equal(denied.calls.length,0)
})

for(const held of ['document','lines'])test('Peppol stops waiting on '+held+' without retrying or trusting the delayed answer',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),reply=Promise.withResolvers()
 const stall=()=>{entered.resolve();return reply.promise}
 const f=fixture(held==='document'?{doc:stall}:{lines:stall})
 const pending=f.page(true)
 await entered.promise
 t.mock.timers.tick(5500)
 const result=await pending
 reply.resolve({data:held==='document'?document:[],error:null})
 if(held==='document'){
  assert.equal(result.type,'Unavailable')
  assert.equal(f.calls.length,1)
 }else{
  assert.equal(result.type,'main')
  assert.equal(result.props.children[1].type,'Preparation')
  assert.equal(result.props.children[2].props.role,'alert')
  assert.equal(result.props.children[2].props.children[1].props.href,'')
  assert.equal(f.calls.length,2)
 }
 for(const read of f.calls){
  assert.equal(read.retry,false)
  assert.deepEqual(Array.from(read.scope),[read.table==='admin_financial_documents'?'id':'document_id',id])
 }
 assert.equal(f.calls.at(-1).signal.aborted,true)
})

test('Peppol validates line data before revealing editable fields and preserves a confirmed empty list',async()=>{
 for(const data of [null,{},[],[{id:other}]]){
  const f=fixture({lines:{data,error:null}})
  const result=await f.page()
  assert.equal(result.type,'main')
  assert.equal(result.props.children[2].type,Array.isArray(data)?'Fields':'div')
  assert.equal(f.calls.length,2)
 }
})
