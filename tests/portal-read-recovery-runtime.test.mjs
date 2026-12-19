import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {renderToStaticMarkup} from 'react-dom/server'
import ts from 'typescript'

const readSource=new URL('../lib/portal-access-server.ts',import.meta.url).href
const switchSource=new URL('../app/(app)/portals/switch/%5Bportal%5D/route.ts',import.meta.url).href
const chooserSource=new URL('../app/(app)/portals/page.tsx',import.meta.url)
const chooserFixture=new URL('./__qa_portal_chooser_fixture.mjs',import.meta.url).href
const stub=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hook=registerHooks({resolve(id,ctx,next){
 if(id===chooserFixture)return {url:chooserFixture,shortCircuit:true}
 if(id==='@/lib/supabase/crew-server')return stub('export const createClient=()=>globalThis.__portalReadFixture.connect()')
 if(id==='@/lib/actions/auth')return stub('export const getCurrentUser=async()=>globalThis.__portalReadFixture.actor')
 if(id==='next/link')return stub('export default (props)=>globalThis.__portalReadFixture.link(props)')
 if(id==='next/navigation')return stub('export const redirect=path=>{throw new Error("redirect:"+path)}')
 if(id==='next/headers')return stub('export const cookies=async()=>({get:()=>({value:"promotion"})})')
 if(id==='@/lib/server-locale')return stub('export const requestUiLocale=async()=>globalThis.__portalReadFixture.locale')
 if(id==='next/server')return next('next/server.js',ctx)
 if(id==='@/lib/portal-access'||id==='@/lib/request-deadline'||id==='@/lib/portal-access-server'||id==='@/lib/portal-switch-recovery')return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
},load(url,ctx,next){
 if(url!==chooserFixture)return next(url,ctx)
 // This JSX transform supports the rendered-output test, not verified
 // original-source branch mapping. The real TS modules remain direct imports.
 const source=ts.transpileModule(readFileSync(chooserSource,'utf8'),{compilerOptions:{
  jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ESNext,
 }}).outputText
 return {format:'module',source,shortCircuit:true}
}})
const [{currentPortalAssignments},{GET:switchPortal},{default:PortalSelector},react]=await Promise.all([import(readSource),import(switchSource),import(chooserFixture),import('react')]).finally(()=>hook.deregister())
const promoter={portal:'promotion',role:'promoter',approved:true,revoked_at:null}
const delegate={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const staff={approved:true,isOwner:false,realIsAdmin:false,realRole:'staff',account_blocked:false}

function fixture({actor=staff,locale='nl',response={data:[],error:null},load,connect}={}){
 const calls=[]
 globalThis.__portalReadFixture={actor,locale,link:props=>react.createElement('a',props),connect:()=>{
  if(connect)return connect()
  return {rpc(name){
   assert.equal(name,'upt_my_portal_assignments')
   calls.push(name)
   const result={retry(enabled){assert.equal(enabled,false);return result},abortSignal:signal=>load?load(signal):Promise.resolve(response),
    then:(resolve,reject)=>Promise.resolve(response).then(resolve,reject)}
   return result
  }}
 }}
 return calls
}
test.afterEach(()=>delete globalThis.__portalReadFixture)

test('cached server read distinguishes empty permission list from missing and malformed membership data',async()=>{
 for(const data of [null,{items:[]},[null],[{...promoter,approved:'true'}],[{...delegate,revoked_at:0}]]){
  assert.deepEqual(await (async()=>{fixture({response:{data,error:null}});return currentPortalAssignments()})(),{data:[],error:true})
 }
 fixture()
 assert.deepEqual(await currentPortalAssignments(),{data:[],error:null})
})
test('server permission read preserves valid grants and explicit inactive history in a partial reply',async()=>{
 const revoked={...delegate,revoked_at:'2026-02-01'}
 const pending={...delegate,approved:false}
 const calls=fixture({response:{data:[null,promoter,revoked,pending,{...promoter,approved:1}],error:null}})
 assert.deepEqual(await currentPortalAssignments(),{data:[promoter,revoked,pending],error:null})
 assert.equal(calls.length,1)
})
test('server permission read fails closed after response error, exception or a stalled read',async t=>{
 fixture({response:{data:[promoter],error:{code:'timeout'}}})
 assert.deepEqual(await currentPortalAssignments(),{data:[],error:true})
 fixture({load:()=>{throw new Error('Temporary service error')}})
 assert.deepEqual(await currentPortalAssignments(),{data:[],error:true})
 t.mock.timers.enable({apis:['setTimeout']})
 let signal
 const calls=fixture({load:transportSignal=>{signal=transportSignal;return new Promise(()=>{})}})
 const result=currentPortalAssignments()
 await new Promise(setImmediate)
 t.mock.timers.tick(3999)
 assert.equal(signal.aborted,false)
 t.mock.timers.tick(1)
 assert.equal(signal.aborted,true)
 assert.deepEqual(await result,{data:[],error:true})
 assert.equal(calls.length,1)
})
test('a late client after the deadline never starts the assignment lookup',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let finish,count=0
 fixture({connect:()=>new Promise(resolve=>{finish=resolve})})
 const result=currentPortalAssignments()
 await new Promise(setImmediate)
 t.mock.timers.tick(4000)
 assert.deepEqual(await result,{data:[],error:true})
 finish({rpc(){count++}})
 await new Promise(setImmediate)
 assert.equal(count,0)
})
const switchTo=(portal,protocol='https:')=>switchPortal({signal:new AbortController().signal,nextUrl:new URL(protocol+'//fixture.invalid/portals/switch/'+portal)},{
 params:Promise.resolve({portal}),
})
test('real original portal switch always returns the authorized same-origin location and optional preference',async()=>{
 for(const [actor,target,location,expectedReads] of [
  [staff,'events','/',0],[staff,'promotion','/portals/promotion',1],[staff,'administration','/portals',1],
  [{...staff,realIsAdmin:true},'administration','/portals/administration',0],
  [{...staff,isOwner:true},'promotion','/portals/promotion',0],
  [{...staff,account_blocked:true},'promotion','/portals',0],
  [null,'events','/login',0],[staff,'unknown','/portals',0],
 ]){
  const calls=fixture({actor,response:{data:[promoter],error:null}})
  const response=await switchTo(target)
  assert.equal(response.status,307)
  assert.equal(response.headers.get('location'),location)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  const cookie=response.headers.get('set-cookie')
  if(location==='/portals'||location==='/login')assert.equal(cookie,null)
  else{
   assert.match(cookie,new RegExp('^uptilldawn-last-portal='+target+';'))
   for(const flag of ['Path=/','Max-Age=7776000','Secure','HttpOnly','SameSite=lax'])assert.ok(cookie.includes(flag))
  }
  assert.equal(calls.length,expectedReads)
 }
 fixture({response:{data:[delegate],error:null}})
 assert.doesNotMatch((await switchTo('administration','http:')).headers.get('set-cookie'),/Secure/)
})

test('original portal switch offers the same localized recovery instead of the chooser on unknown grants',async()=>{
 for(const [locale,text] of [['nl','Opnieuw proberen'],['fr','Réessayer'],['en','Try again'],['de','Erneut versuchen']]){
  const calls=fixture({response:{data:null,error:{code:'timeout'}}})
  const request=new Request('https://fixture.invalid/portals/switch/promotion',{headers:{cookie:'uptilldawn-language='+locale}})
  const response=await switchPortal(Object.assign(request,{nextUrl:new URL(request.url)}),{
   params:Promise.resolve({portal:'promotion'}),
  })
  assert.equal(response.status,503)
  assert.equal(response.headers.get('location'),null)
  assert.equal(response.headers.get('set-cookie'),null)
  const html=await response.text()
  assert.match(html,new RegExp('href="/portals/switch/promotion">'+text+'</a>'))
  assert.match(html,new RegExp('<html lang="'+locale+'"'))
  assert.equal(calls.length,1)
 }
})

test('leaving an original portal switch aborts the signed read without updating the portal cookie',async()=>{
 const parent=new AbortController()
 let transport,finish
 const calls=fixture({load:signal=>{transport=signal;return new Promise(resolve=>{finish=resolve})}})
 const request=new Request('https://fixture.invalid/portals/switch/promotion',{signal:parent.signal})
 const result=switchPortal(Object.assign(request,{nextUrl:new URL(request.url)}),{
  params:Promise.resolve({portal:'promotion'}),
 })
 await new Promise(setImmediate)
 assert.ok(transport instanceof AbortSignal)
 parent.abort()
 const response=await result
 assert.equal(response.status,307)
 assert.equal(response.headers.get('location'),'/portals')
 assert.equal(response.headers.get('set-cookie'),null)
 assert.equal(transport.aborted,true)
 finish({data:[promoter],error:null})
 assert.equal(calls.length,1)
})


for(const [locale,unavailable,empty,retry] of [
 ['nl','Portaalrechten konden niet worden opgehaald','Er is nog geen portaal goedgekeurd','Opnieuw proberen'],
 ['fr','Impossible de charger les autorisations','Aucun portail approuvé','Réessayer'],
 ['en','Portal permissions could not be loaded','No portal has been approved','Try again'],
 ['de','Portalberechtigungen konnten nicht geladen werden','Für dein Konto ist noch kein Portal freigegeben','Erneut versuchen'],
]){
 test('portal chooser in '+locale+' keeps confirmed event access on a read interruption',async()=>{
  const calls=fixture({locale,response:{data:null,error:null}})
  const html=renderToStaticMarkup(await PortalSelector())
  assert.ok(html.includes(unavailable))
  assert.match(html,new RegExp('href="/portals">'+retry+'</a>'))
  assert.ok(!html.includes(empty))
  assert.ok(html.includes('href="/portals/switch/events"'))
  assert.ok(!html.includes('href="/portals/switch/administration"'))
  assert.equal(calls.length,1)
  fixture({locale,actor:{...staff,realRole:'unassigned'}})
  const emptyHtml=renderToStaticMarkup(await PortalSelector())
  assert.ok(emptyHtml.includes(empty))
  assert.ok(!emptyHtml.includes(unavailable))
  assert.ok(!emptyHtml.includes(retry))
 })
}

test('chooser skips lookup for permanent Admin, retains multiple portals and redirects only with an exact sole grant',async()=>{
 const calls=fixture({actor:{...staff,realIsAdmin:true}})
 const html=renderToStaticMarkup(await PortalSelector())
 for(const path of ['events','promotion','administration'])assert.ok(html.includes('href="/portals/switch/'+path+'"'))
 assert.equal(calls.length,0)
 const source=fixture({actor:{...staff,realRole:'unassigned'},response:{data:[promoter],error:null}})
 await assert.rejects(PortalSelector(),/^Error: redirect:\/portals\/switch\/promotion$/)
 assert.equal(source.length,1)
})

test('portal recovery uses the exact language cookie and safely falls back to the device preference',async()=>{
 const {portalSwitchUnavailable}=await import('../lib/portal-switch-recovery.ts')
 const cases=[
  ['other-uptilldawn-language=nl; uptilldawn-language=%66r','de','fr'],
  ['uptilldawn-language-source=en; uptilldawn-language=%E0%A4%A','de;q=0.9, nl;q=0.7','de'],
  ['uptilldawn-language=es; other-uptilldawn-language=en','es;q=1, fr;q=0','nl'],
 ]
 for(const [cookie,language,expected] of cases){
  const request=new Request('https://fixture.invalid/portals/switch/administration',{headers:{cookie,'accept-language':language}})
  const response=portalSwitchUnavailable(request,'administration')
  assert.equal(response.status,503)
  assert.equal(response.headers.get('set-cookie'),null)
  assert.match(await response.text(),new RegExp('<html lang="'+expected+'"'))
 }
})
