import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {jsx,jsxs,Fragment} from 'react/jsx-runtime'
import {renderToStaticMarkup} from 'react-dom/server'

const file='app/(app)/portals/administration/modules/[slug]/page.tsx'
const source=readFileSync(file,'utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText
const roles={right:{id:'right-id',approved:true,realIsAdmin:false,isOwner:false},blocked:{id:'right-id',approved:true,account_blocked:true,realIsAdmin:false,isOwner:false}}
const titles={nl:'Loonexport',fr:'Export paie',en:'Payroll export',de:'Lohnexport'}
const headings={nl:'Payroll-export van goedgekeurde uren',fr:'Export des heures approuvées pour la paie',en:'Approved hours for payroll export',de:'Genehmigte Stunden für Lohnexport'}

function fixture({user=roles.right,canOpen=true,locale='nl',events=[{id:'sample-id',name:'QA event'}]}={}){
 const calls=[]
 const redirect=path=>{throw Error('REDIRECT:'+path)}
 const query={select(fields){calls.push('select:'+fields);return query},order(col,options){calls.push('order:'+col+':'+options.ascending);return query},limit(n){calls.push('limit:'+n);return Promise.resolve({data:events})}}
 const modules={
  'react/jsx-runtime':{jsx,jsxs,Fragment},
  'next/link':{__esModule:true,default:({prefetch,...props})=>{assert.equal(prefetch,false);return jsx('a',props)}},
  'next/navigation':{redirect,notFound:()=>{throw Error('NOT_FOUND')}},
  '@/lib/actions/auth':{getCurrentUser:async()=>user},
  '@/lib/server-locale':{requestUiLocale:async()=>locale},
  '@/lib/supabase/crew-server':{createClient:async()=>({from(table){calls.push('table:'+table);assert.equal(table,'events');return query}})},
  '@/lib/portal-access-server':{currentPortalAssignments:async()=>{calls.push('assignments');return {data:[],error:null}}},
  '@/lib/portal-access':{canOpenPortal:()=>canOpen},
  '@/lib/administration/modules':{administrationModules:[{slug:'staff',title:titles}]},
  '@/lib/administration/workspace-copy':{administrationWorkspaceIntro:{staff:titles}},
  '@/lib/administration/invoice-filter-validation':{invoiceDateRange:()=>{throw Error('INVOICE_INITIALIZED_ON_STAFF_ROUTE')}},
 }
 const exports={}
 runInNewContext(compiled,{exports,require:name=>modules[name]??{}})
 return {calls,render:async()=>renderToStaticMarkup(await exports.default({params:Promise.resolve({slug:'staff'})}))}
}

test('authorized deputy renders exactly the usual localized payroll link with one event query',async()=>{
 for(const locale of Object.keys(headings)){
  const page=fixture({locale})
  const html=await page.render()
  assert.ok(html.includes('>'+headings[locale]+'</h2>'))
  assert.ok(html.includes('href="/api/administration/payroll/export?event=sample-id"'))
  assert.match(html,/>QA event · CSV<\/a>/)
  assert.deepEqual(page.calls,['assignments','table:events','select:id,name','order:start_at:false','limit:100'])
 }
})

test('anonymous, blocked and unassigned users cannot query payroll events',async()=>{
 for(const [options,reason] of [[{user:null},'REDIRECT:/login'],[{user:roles.blocked},'REDIRECT:/portals'],[{canOpen:false},'REDIRECT:/portals']]){
  const page=fixture(options)
  await assert.rejects(page.render,new RegExp(reason))
  assert.ok(!page.calls.includes('table:events'))
 }
})
