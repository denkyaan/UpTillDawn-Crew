import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {jsx} from 'react/jsx-runtime'
import {renderToStaticMarkup} from 'react-dom/server'

const eventId=index=>'11111111-2222-4333-8444-'+String(index).padStart(12,'0')

const root=new URL('../',import.meta.url)
const file=new URL('app/(app)/portals/administration/modules/[slug]/page.tsx',root).href
const slot=Symbol.for('upt.main.payroll.fast.fixture')
const state='globalThis[Symbol.for("upt.main.payroll.fast.fixture")]'
const roles={right:{id:'right-id',approved:true,realIsAdmin:false,isOwner:false},blocked:{id:'right-id',approved:true,account_blocked:true,realIsAdmin:false,isOwner:false},head:{id:'head-id',approved:true,role:'admin',realIsAdmin:true,isOwner:false}}
const titles={nl:'Loonexport',fr:'Export paie',en:'Payroll export',de:'Lohnexport'}
const headings={nl:'Payroll-export van goedgekeurde uren',fr:'Export des heures approuvées pour la paie',en:'Approved hours for payroll export',de:'Genehmigte Stunden für Lohnexport'}
const otherTools=['reports','automations','marketing','sponsors']

const forward=(path,names)=>names.map(name=>
 'const '+(name==='default'?'renderLink':name)+'=(...args)=>'+state+'['+JSON.stringify(path)+']['+JSON.stringify(name)+'](...args);'+
 (name==='default'?'export default renderLink':'export {'+name+'}')).join(';')
const mocks={
 'next/link':forward('next/link',['default']),
 'next/navigation':forward('next/navigation',['redirect','notFound']),
 '@/app/(app)/portals/administration/modules/notifications/page':'export default function AdministrationNotifications(){throw Error("Payroll must not open the inbox")}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected write")}',
 '@/components/administration/verified-xlsx-download':forward('@/components/administration/verified-xlsx-download',['VerifiedXlsxDownload']),
 '@/components/administration/payroll-download':forward('@/components/administration/payroll-download',['PayrollDownload']),
 '@/lib/actions/auth':forward('@/lib/actions/auth',['getCurrentUser']),
 '@/lib/actions/uptilldawn':'export function markAllNotificationsRead(){throw Error("unexpected write")}',
 '@/lib/server-locale':forward('@/lib/server-locale',['requestUiLocale']),
 '@/lib/supabase/crew-server':forward('@/lib/supabase/crew-server',['createClient']),
 '@/lib/portal-access-server':forward('@/lib/portal-access-server',['currentPortalAssignments']),
 '@/lib/portal-access':forward('@/lib/portal-access',['canOpenPortal']),
 '@/lib/administration/modules':'export const administrationModules='+JSON.stringify(['staff',...otherTools].map(slug=>({slug,title:titles}))),
 '@/lib/administration/workspace-copy':'export const administrationWorkspaceIntro='+JSON.stringify(Object.fromEntries(['staff',...otherTools].map(slug=>[slug,titles]))),
 '@/lib/administration/invoice-filter-validation':forward('@/lib/administration/invoice-filter-validation',['invoiceDateRange']),
 '@/lib/administration/integration-management-access':'export function integrationManagementAccess(){throw Error("unexpected integration")}',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL&&decodeURI(context.parentURL)===file){
   if(Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
   if(id.startsWith('@/components/')){
    // This fixture only mounts the explicitly selected payroll download widgets.
    const name=id.split('/').at(-1).split('-').map(word=>word[0].toUpperCase()+word.slice(1)).join('')
    const code='const '+name+'=()=>{throw Error("Unexpected independent widget: '+name+'")};export {'+name+'};export default '+name
    return {url:'data:text/javascript,'+encodeURIComponent(code),shortCircuit:true}
   }
  }
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(decodeURI(url)!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:ModulePage}=await import(file).finally(()=>hook.deregister())

function fixture({user=roles.right,canOpen=true,locale='nl',events=[{id:eventId(0),name:'QA event'}],adminTool=false,slug='staff',page,automation={},relationships}={}){
 const calls=[]
 const redirect=path=>{throw Error('REDIRECT:'+path)}
 const query={
  select(fields,options){
   calls.push('select:'+fields)
   if(slug==='staff')assert.deepEqual(options,{count:'exact'})
   else assert.equal(options,undefined)
   return query
  },
  order(col,options){calls.push('order:'+col+':'+options.ascending);return query},
  limit(n){calls.push('limit:'+n);return Promise.resolve({data:events})},
  range(from,to){
   calls.push('range:'+from+'-'+to)
   return {retry(enabled){
    assert.equal(enabled,false)
    calls.push('retry:false')
    return {abortSignal(signal){
     assert.ok(signal instanceof AbortSignal)
     calls.push('abort-signal:events')
     return Promise.resolve({data:events.slice(from,to+1),count:events.length,error:null,status:206})
    }}
   }}
  },
 }
 const modules={
  'next/link':{default:({prefetch,...props})=>{assert.equal(prefetch,false);return jsx('a',props)}},
  'next/navigation':{redirect,notFound:()=>{throw Error('NOT_FOUND')}},
  '@/components/administration/verified-xlsx-download':{VerifiedXlsxDownload:({href,filename,locale:downloadLocale,children})=>{
   assert.equal(href,'/api/uptilldawn/export')
   assert.equal(filename,'uptilldawn-uren.xlsx')
   assert.equal(downloadLocale,locale)
   return jsx('a',{href,children})
  }},
  '@/components/administration/payroll-download':{PayrollDownload:({event,children})=>jsx('a',{href:'/api/administration/payroll/export?event='+encodeURIComponent(event),children})},
  '@/lib/actions/auth':{getCurrentUser:async()=>user},
  '@/lib/server-locale':{requestUiLocale:async()=>locale},
  '@/lib/supabase/crew-server':{createClient:async()=>({from(table){
   calls.push('table:'+table)
   if(slug==='sponsors'){
    assert.equal(table,'admin_counterparties')
    let requestSignal
    const result={
     select(fields){calls.push('select:'+fields);return this},
     order(field){calls.push('order:'+field);return this},
     range(from,to){calls.push('range:'+from+'-'+to);return this},
     retry(value){calls.push('retry:'+value);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);requestSignal=signal;calls.push('abort-signal:'+table);return this},
     then(resolve,reject){return Promise.resolve().then(()=>relationships(requestSignal)).then(resolve,reject)},
    }
    return result
   }

   assert.ok(slug==='staff'?table==='events':['reports','automations','marketing'].includes(slug)&&['events','admin_automation_runs','tasks','timesheets'].includes(table))
   return table==='events'?query:{
    select(fields){calls.push('select:'+fields);return this},
    in(column,statuses){assert.equal(table,'tasks');assert.equal(column,'status');assert.deepEqual([...statuses],['not_started','in_progress']);calls.push('open-tasks');return this},
    order(col,options={ascending:true}){calls.push('order:'+col+':'+options.ascending);return this},
    limit(n){calls.push('limit:'+n);const response=Promise.resolve({data:Object.hasOwn(automation,table)?automation[table]:[],error:null});return Object.assign(response,{retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);calls.push('abort-signal:'+table);return response}})},
   }
  }})},
  '@/lib/portal-access-server':{currentPortalAssignments:async()=>{calls.push('assignments');return {data:[],error:null}}},
  '@/lib/portal-access':{canOpenPortal:()=>canOpen},
  '@/lib/administration/invoice-filter-validation':{invoiceDateRange:()=>{if(slug==='staff')throw Error('INVOICE_INITIALIZED_ON_STAFF_ROUTE');return {from:null,to:null}}},
 }
 return {calls,render:async()=>{
  globalThis[slot]=modules
  try{return renderToStaticMarkup(await ModulePage({params:Promise.resolve({slug}),searchParams:Promise.resolve({page}),adminTool}))}
  finally{delete globalThis[slot]}
 }}
}

test('authorized deputy renders exactly the usual localized payroll link with one event query',async()=>{
 for(const locale of Object.keys(headings)){
  const page=fixture({locale})
  const html=await page.render()
  assert.ok(html.includes('>'+headings[locale]+'</h2>'))
  assert.ok(html.includes('href="/api/administration/payroll/export?event='+eventId(0)+'"'))
  assert.ok(html.includes('href="/portals/administration"'))
  assert.match(html,/>QA event · CSV<\/a>/)
  assert.deepEqual(page.calls,['assignments','table:events','select:id,name','order:start_at:false','order:id:true','range:0-100','retry:false','abort-signal:events'])
 }
})

test('shared Admin reports, automations and marketing render existing data and stay in the source portal',async()=>{
 for(const [slug,expectedTables] of [['reports',['timesheets']],['automations',['admin_automation_runs','tasks']],['marketing',['events']]]){
  for(const adminTool of [false,true]){
   const page=fixture({user:roles.head,adminTool,slug})
   const html=await page.render()
   assert.ok(html.includes('href="'+(adminTool?'/admin':'/portals/administration')+'"'))
   assert.deepEqual(page.calls.filter(call=>call.startsWith('table:')).map(call=>call.slice(6)),expectedTables)
   if(slug==='reports')assert.deepEqual(page.calls.filter(call=>/^(select|order|limit|abort-signal):/.test(call)),['select:id,status','order:id:true','limit:100','abort-signal:timesheets'])
   if(slug==='automations'){
    assert.deepEqual(page.calls.filter(call=>call.startsWith('abort-signal:')),['abort-signal:admin_automation_runs','abort-signal:tasks'])
    assert.ok(page.calls.indexOf('open-tasks')<page.calls.indexOf('limit:50'))
   }
   if(slug==='marketing'){
    const prefix=adminTool?'/admin/management/':'/portals/administration/'
    const other=adminTool?'/portals/administration/':'/admin/management/'
    for(const action of ['promotion-tasks','promotion-discipline']){
     assert.ok(html.includes('href="'+prefix+action+'"'))
     assert.ok(!html.includes('href="'+other+action+'"'))
    }
   }
  }
  const denied=fixture({user:roles.right,adminTool:true,slug})
  await assert.rejects(denied.render,/REDIRECT:\/unauthorized/)
  assert.deepEqual(denied.calls,[])
 }
})

test('the signed Admin payroll view renders the same downloads and stays in Admin',async()=>{
 for(const locale of Object.keys(headings)){
  const page=fixture({user:roles.head,adminTool:true,locale})
  const html=await page.render()
  assert.ok(html.includes('>'+headings[locale]+'</h2>'))
  assert.ok(html.includes('href="/api/administration/payroll/export?event='+eventId(0)+'"'))
  assert.ok(html.includes('href="/api/uptilldawn/export"'))
  assert.ok(html.includes('href="/admin"'))
  assert.ok(!html.includes('/portals/administration'))
  assert.deepEqual(page.calls,['table:events','select:id,name','order:start_at:false','order:id:true','range:0-100','retry:false','abort-signal:events'])
 }
 for(const user of [roles.right,roles.blocked,{...roles.head,role:'staff'}, {...roles.head,approved:false}]){
  const page=fixture({user,adminTool:true})
  await assert.rejects(page.render,/REDIRECT:\/unauthorized/)
  assert.deepEqual(page.calls,[])
 }
 const invalid=fixture({user:roles.head,adminTool:true,slug:'finance'})
 await assert.rejects(invalid.render,/NOT_FOUND/)
 assert.deepEqual(invalid.calls,[])
})

test('anonymous, blocked and unassigned users cannot query payroll events',async()=>{
 for(const [options,reason] of [[{user:null},'REDIRECT:/login'],[{user:roles.blocked},'REDIRECT:/portals'],[{canOpen:false},'REDIRECT:/portals']]){
  const page=fixture(options)
  await assert.rejects(page.render,new RegExp(reason))
  assert.ok(!page.calls.includes('table:events'))
 }
})


test('older payroll fixture remains one paged read, with a same-portal previous link',async()=>{
 const events=Array.from({length:101},(_,index)=>({id:eventId(index),name:'Fixture event '+index}))
 for(const adminTool of [false,true]){
  const page=fixture({user:adminTool?roles.head:roles.right,adminTool,events,page:'2'})
  const html=await page.render()
  assert.ok(html.includes('href="/api/administration/payroll/export?event='+eventId(100)+'"'))
  assert.ok(!html.includes('payroll/export?event='+eventId(0)+'"'))
  const base=adminTool?'/admin/management/payroll':'/portals/administration/modules/staff'
  assert.ok(html.includes('href="'+base+'?page=1"'))
  assert.ok(!html.includes('?page=3'))
  assert.deepEqual(page.calls.filter(call=>call.startsWith('range:')),['range:100-200'])
 }
})

test('Admin and Administration keep confirmed automation tasks visible when history is unavailable',async()=>{
 const tasks=[{id:'77aa86bc-306a-4f69-be21-2fcff741642d',title:'Synthetic follow-up task',status:'not_started'}]
 for(const adminTool of [false,true]){
  const page=fixture({user:roles.head,adminTool,slug:'automations',automation:{tasks,admin_automation_runs:null}})
  const html=await page.render()
  assert.match(html,/Synthetic follow-up task/)
  assert.match(html,/role="alert"/)
  assert.match(html,/href="">Opnieuw proberen/)
  assert.doesNotMatch(html,/Nog geen uitvoeringen geregistreerd/)
  const malformed=await fixture({user:roles.head,adminTool,slug:'automations',automation:{tasks,admin_automation_runs:[{
   id:'77aa86bc-306a-4f69-be21-2fcff741642d',completed_at:'2026-02-30T12:15:00Z',delivered:3,error_code:null,
  }]}}).render()
  assert.match(malformed,/Synthetic follow-up task/)
  assert.match(malformed,/role="alert"/)
  assert.doesNotMatch(malformed,/Nog geen uitvoeringen geregistreerd/)
  const empty=await fixture({user:roles.head,adminTool,slug:'automations'}).render()
  assert.match(empty,/Nog geen uitvoeringen geregistreerd/)
  assert.doesNotMatch(empty,/role="alert"/)
 }
})

const relationshipRetry={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const relationshipEmpty={nl:'Geen relaties op deze pagina.',fr:'Aucun contact sur cette page.',en:'No relationships on this page.',de:'Keine Kontakte auf dieser Seite.'}

test('the Original relationship register retains page and portal on incomplete or failed reads, and can render a fresh confirmed result',async()=>{
 const record={id:eventId(1),name:'Fixture relationship',kind:'supplier'}
 for(const locale of Object.keys(relationshipRetry))for(const adminTool of [false,true]){
  const route=adminTool?'/admin/management/sponsors':'/portals/administration/modules/sponsors'
  let receipt={data:null,error:null}
  const page=fixture({user:roles.head,adminTool,locale,slug:'sponsors',page:'2',relationships:()=>receipt})
  const retryMarkup='href="'+route+'?page=2"'
  const unavailable=await page.render()
  assert.ok(unavailable.includes(retryMarkup),'unacknowledged results must offer the same-page retry')
  assert.ok(unavailable.includes('>'+relationshipRetry[locale]+'</a>'))
  assert.ok(!unavailable.includes(relationshipEmpty[locale]))
  assert.deepEqual(page.calls,['table:admin_counterparties','select:id,name,kind','order:name','order:id','range:100-200','retry:false','abort-signal:admin_counterparties'])
  for(const invalid of [{data:[record],error:{message:'unavailable'}},{data:[record,record],error:null},{data:[null],error:null},{data:[{...record,id:' '}],error:null},{data:[{...record,name:''}],error:null},{data:[{...record,kind:null}],error:null},{data:[record]},{data:Array.from({length:102},(_,i)=>({...record,id:eventId(i)})),error:null}]){
   receipt=invalid
   const failed=await page.render()
   assert.ok(failed.includes(retryMarkup))
   assert.ok(!failed.includes(record.name))
  }
  receipt={data:[record],error:null}
  const recovered=await page.render()
  assert.ok(recovered.includes(record.name))
  assert.ok(!recovered.includes(retryMarkup))
  assert.ok(recovered.includes('href="'+route+'"'),'previous page is still in the same portal')
  receipt={data:[],error:null}
  const empty=await page.render()
  assert.ok(empty.includes(relationshipEmpty[locale]))
  assert.ok(!empty.includes(retryMarkup))
  const disconnected=fixture({user:roles.head,adminTool,locale,slug:'sponsors',page:'2',relationships:()=>{throw Error('test disconnected')}})
  assert.ok((await disconnected.render()).includes(retryMarkup))
 }
})

test('a stalled Original relationship read is aborted without losing the selected Admin page',{timeout:10_000},async()=>{
 let requestSignal
 const page=fixture({user:roles.head,adminTool:true,locale:'en',slug:'sponsors',page:'2',relationships:signal=>{
  requestSignal=signal
  return new Promise(()=>{})
 }})
 const html=await page.render()
 assert.equal(requestSignal.aborted,true)
 assert.match(html,/href="\/admin\/management\/sponsors\?page=2"[^>]+>Try again<\/a>/)
 assert.doesNotMatch(html,/No relationships on this page/)
})
