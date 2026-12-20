import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {PassThrough} from 'node:stream'
import React from 'react'
import {renderToPipeableStream} from 'react-dom/server'
import {clientSource,pages,routePath,actionEntries,ts} from '../tooling/main-source.mjs'
import {encode,decode} from '../../lib/migration/wire.ts'
import {originalSearchParams} from '../src/compat/search-params.ts'
import {originalDateString,originalDateTimeFormat} from '../src/compat/server-date.ts'
import {boundedMigrationForm} from '../../lib/migration/bounded-form.ts'
import {boundedMigrationJson} from '../../lib/migration/bounded-json.ts'
const runtimeUrl=new URL('../src/original/runtime.tsx',import.meta.url)
const lifecycleSlot=Symbol.for('upt.original-request-lifecycle')
const reactPath=import.meta.resolve('react')
const lifecycleAdapter=`import * as actual from ${JSON.stringify(reactPath)};
export {createContext,isValidElement,use,useContext} from ${JSON.stringify(reactPath)};
const boundary=()=>globalThis[Symbol.for("upt.original-request-lifecycle")];
export function useRef(initial){const stage=boundary();return stage?(stage.ref??={current:initial}):actual.useRef(initial)}
export function useEffect(effect,deps){const stage=boundary();return stage?stage.effects.push({effect,deps}):actual.useEffect(effect,deps)}`
const runtimeHook=registerHooks({
 resolve(id,context,next){
  if(id==='react'&&context.parentURL===runtimeUrl.href)
   return {url:'data:text/javascript,'+encodeURIComponent(lifecycleAdapter),shortCircuit:true}
  return next(id,context)
 },
 load(url,context,next){
  if(url!==runtimeUrl.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(runtimeUrl,'utf8'),{
   fileName:'runtime.tsx',compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,
    jsx:ts.JsxEmit.ReactJSX,inlineSourceMap:true,inlineSources:true},
  }).outputText}
 },
})
const {OriginalRequest,sourceView,loadSourceView,originalRoutePromise}=await import(runtimeUrl.href).finally(()=>runtimeHook.deregister())
async function render(element){
 return new Promise((resolve,reject)=>{
  const output=new PassThrough();let text=''
  output.on('data',chunk=>{text+=chunk});output.on('end',()=>resolve(text))
  const stream=renderToPipeableStream(element,{onAllReady(){stream.pipe(output)},onError:reject})
 })
}
test('async original views reuse suspended promises and isolate different request/identity scopes',async()=>{
 let calls=0
 const View=sourceView('fixture',async({value,children})=>{calls++;await Promise.resolve();return React.createElement('section',null,value,children)})
 const props={value:'QA staff',children:React.createElement('b',null,'original child')}
 const one=await render(React.createElement(OriginalRequest,{revision:'staff:1'},React.createElement(React.Suspense,{fallback:'pending'},React.createElement(React.Fragment,null,React.createElement(View,props),React.createElement(View,props)))))
 assert.equal(calls,1)
 assert.match(one,/QA staff/)
 assert.match(one,/<b>original child<\/b>/)
 await render(React.createElement(OriginalRequest,{revision:'admin:2'},React.createElement(React.Suspense,{fallback:'pending'},React.createElement(View,{value:'QA admin'}))))
 assert.equal(calls,2)
 assert.match(await loadSourceView(View,{value:'composed'}).then(x=>render(x)),/composed/)
})
test('route promises and stable props deduplicate only equivalent inputs within the same request',async()=>{
 const calls=[]
 const View=sourceView('request-context',async(props,request)=>{
  const params=await props.params
  calls.push([params,request.cookies])
  return React.createElement('span',null,params.slug)
 })
 const nodes=(values)=>React.createElement(React.Fragment,null,...values.map((p,i)=>
  React.createElement(View,{key:i,params:originalRoutePromise(p),data:[null,false,undefined,1n,Symbol.for('fixture')]})))
 const shell=(revision,cookieSnapshot,values)=>React.createElement(OriginalRequest,{revision,cookieSnapshot},
  React.createElement(React.Suspense,null,nodes(values)))
 const html=await render(shell('staff:fixture','portal=staff',[
  {slug:'first',page:1},{page:1,slug:'first'},Object.assign(Object.create(null),{slug:'later',page:2}),
 ]))
 assert.equal((html.match(/<span>first<\/span>/g)??[]).length,2)
 assert.match(html,/<span>later<\/span>/)
 assert.deepEqual(calls.map(([params,cookies])=>[params.slug,cookies]),[['first','portal=staff'],['later','portal=staff']])
 await render(shell('admin:fixture','portal=admin',[{page:1,slug:'first'}]))
 assert.deepEqual(calls.at(-1),[{page:1,slug:'first'},'portal=admin'])
})
test('unscoped views surface a useful failure and non-view composition receives its unchanged arguments',async()=>{
 const View=sourceView('unscoped',()=>null)
 await assert.rejects(render(React.createElement(View)),/Original view request scope missing/)
 assert.deepEqual(loadSourceView((...items)=>items,'first',0,null),['first',0,null])
})
test('route cache separates opaque request objects and deduplicates reused object identity',async()=>{
 const slot=new Date('2026-03-20T15:00:00Z')
 const changed=new Date('2026-03-20T16:00:00Z')
 const views=[]
 const View=sourceView('opaque',props=>{views.push(props.slot);return React.createElement('span',null,'shift')})
 const children=[slot,slot,changed].map((value,index)=>React.createElement(View,{slot:value,key:index}))
 await render(React.createElement(OriginalRequest,{revision:'fixture'},React.createElement(React.Suspense,null,...children)))
 assert.deepEqual(views,[slot,changed])
})
test('committing a new request prunes stale identity resources but preserves committed cookie snapshot',()=>{
 const stage={effects:[],ref:undefined}
 globalThis[lifecycleSlot]=stage
 try{
  const open=(revision,cookieSnapshot)=>OriginalRequest({revision,cookieSnapshot,children:null}).props.value
  const staff=open('staff:1','portal=staff')
  const admin=open('admin:2','portal=admin')
  assert.notEqual(staff,admin)
  assert.equal(open('staff:1','uncommitted hint'),staff,'suspended revision can reuse its own pending view')
  assert.equal(staff.request.cookies,'portal=staff')
  const [,committed]=stage.effects
  assert.deepEqual(committed.deps,['admin:2'])
  committed.effect()
  assert.equal(open('admin:2','late hint'),admin)
  assert.notEqual(open('staff:1','new navigation'),staff,'committed new request removed old revision')
 }finally{delete globalThis[lifecycleSlot]}
})
test('existing Main pages, guards and inline actions remain source based without bundling private implementations',()=>{
 assert.ok(pages.length>=80)
 const paths=new Set(pages.map(routePath))
 for(const p of ['/admin','/settings','/events','/chat','/workplaces','/operations','/portals/administration/finance','/portals/promotion','/maker-mode','/god-mode'])assert.ok(paths.has(p),p)
 const finance=clientSource('app/(app)/portals/administration/finance/page.tsx')
 assert.match(finance,/__originalAction/)
 assert.match(finance,/createDraft/)
 assert.doesNotMatch(finance,/financialAttachmentPayload|\.upload\(|\.insert\(|node:crypto|process\.env/)
 const loading=clientSource('app/(app)/loading.tsx')
 assert.doesNotMatch(loading,/__originalView/,'loading fallbacks must render without async request context')
 assert.throws(()=>clientSource('lib/administration/integration-store.ts'),/Private server module blocked/)
 assert.throws(()=>clientSource('lib/administration/provider-user-oauth.ts'),/Private server module blocked/)
 const entries=actionEntries()
 assert.ok(entries.length>=160)
 assert.equal(new Set(entries.map(x=>x.id)).size,entries.length)
 for(const name of ['signUp','forgotPassword','resendVerificationEmail','signIn'])assert.ok(!entries.some(x=>x.id==='lib/actions/auth.ts#'+name),'Account callback gate must not be bypassed')
})
test('wire transport preserves file bytes, repeated form fields, dates, zero, false and undefined',async()=>{
 const body=new FormData(),form=new FormData();form.append('id','first');form.append('id','second');form.append('evidence',new File(['fixture bytes'],'bewijs.png',{type:'image/png'}))
 const input=[form,{date:new Date('2026-01-01T00:00:00Z'),zero:0,empty:'',yes:false,missing:undefined}]
 const wire=encode(input,body),[decoded,values]=decode(wire,body)
 assert.deepEqual(decoded.getAll('id'),['first','second'])
 assert.equal(decoded.get('evidence').name,'bewijs.png')
 assert.equal(await decoded.get('evidence').text(),'fixture bytes')
 assert.equal(values.date.toISOString(),'2026-01-01T00:00:00.000Z')
 assert.equal(values.zero,0);assert.equal(values.yes,false);assert.equal(values.missing,undefined)
 assert.throws(()=>decode(['file','unknown'],body))
 assert.throws(()=>decode(['value',{role:'admin'}],body))
 assert.throws(()=>encode(()=>{},body))
 const polluted=decode(['object',[['__proto__',['object',[['polluted',['value',true]]]]]]],body)
 assert.equal(Object.getPrototypeOf(polluted),Object.prototype)
 assert.equal({}.polluted,undefined)
})
test('private view inputs stop before oversized streaming JSON is parsed',async()=>{
 const req=new Request('https://example.invalid',{method:'POST',headers:{'Content-Type':'application/json'},body:new ReadableStream({start(c){c.enqueue(new Uint8Array(8193));c.close()}}),duplex:'half'})
 await assert.rejects(boundedMigrationJson(req),/too_large/)
})

test('bounded multipart retains exact upload bytes and refuses oversized chunks without concatenating a copy',async()=>{
 const form=new FormData();form.append('id','one');form.append('id','two');form.set('photo',new File(['fixture'],'bewijs.png',{type:'image/png'}))
 const parsed=await boundedMigrationForm(new Request('https://fixture.invalid',{method:'POST',body:form}))
 assert.deepEqual(parsed.getAll('id'),['one','two']);assert.equal(await parsed.get('photo').text(),'fixture')
 const oversized=new Request('https://fixture.invalid',{method:'POST',headers:{'content-type':'multipart/form-data; boundary=fixture'},body:new ReadableStream({start(c){c.enqueue(new Uint8Array(1025));c.close()}}),duplex:'half'})
 await assert.rejects(boundedMigrationForm(oversized,1024))
})

test('server date output remains UTC while explicit Brussels dates and client components keep their own timezone',()=>{
 const date=new Date('2026-11-19T23:30:00Z')
 assert.equal(originalDateString(date,'toLocaleString','nl-BE'),date.toLocaleString('nl-BE',{timeZone:'UTC'}))
 assert.equal(originalDateTimeFormat('nl-BE',{timeZone:'Europe/Brussels'}).format(date),new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels'}).format(date))
 assert.equal(originalDateString(date,'toLocaleTimeString',[],{hour:'2-digit',timeZone:undefined}),date.toLocaleTimeString('en-US',{hour:'2-digit',timeZone:'UTC'}))
 assert.match(clientSource('app/(app)/audit/page.tsx'),/__originalDateString/)
 assert.doesNotMatch(clientSource('app/(app)/operations/operations-client.tsx'),/__originalDateString/)
})

test('page query props preserve duplicate-value rejection and never mutate Object.prototype',()=>{
 const parsed=originalSearchParams('?token_hash=one&token_hash=two&view=all&__proto__=safe')
 assert.deepEqual(parsed.token_hash,['one','two']);assert.equal(parsed.view,'all')
 assert.equal(Object.getPrototypeOf(parsed),Object.prototype);assert.equal(parsed.__proto__,'safe')
})

test('route promises with the same values reuse their resource despite discarded React memo instances',async()=>{
 let reads=0
 const View=sourceView('route-fixture',async({params,searchParams})=>{reads++;const [route,query]=await Promise.all([params,searchParams]);return React.createElement('b',null,route.id+query.view)})
 const first={params:originalRoutePromise({id:'one'}),searchParams:originalRoutePromise({view:'all'})}
 const retry={params:originalRoutePromise({id:'one'}),searchParams:originalRoutePromise({view:'all'})}
 const html=await render(React.createElement(OriginalRequest,{revision:'route'},React.createElement(React.Suspense,{fallback:'pending'},React.createElement(React.Fragment,null,React.createElement(View,first),React.createElement(View,retry)))))
 assert.equal(reads,1);assert.match(html,/oneall/)
})

test('async original pages read their initial request cookies after client workspace effects have changed the document',async()=>{
 let current='account:administration'
 const View=sourceView('workspace-cookie',async(_props,request)=>{
  current='account:events'
  await Promise.resolve()
  return React.createElement('b',null,request.cookies)
 })
 const node=(revision,cookieSnapshot)=>React.createElement(OriginalRequest,{revision,cookieSnapshot},React.createElement(React.Suspense,{fallback:'pending'},React.createElement(View)))
 const [first,second]=await Promise.all([render(node('one',current)),render(node('two','other:promotion'))])
 assert.match(first,/account:administration/);assert.doesNotMatch(first,/account:events|other:promotion/)
 assert.match(second,/other:promotion/);assert.equal(current,'account:events')
 for(const file of ['app/(app)/page.tsx','app/(app)/portals/page.tsx','app/god-mode/page.tsx']){
  const code=clientSource(file)
  assert.match(code,/Source\(__sourceProps, __sourceRequest\)/)
  assert.match(code,/cookies\((?:true|false), __sourceRequest\?\.cookies\)/)
 }
})

test('copied browser source follows its actual Main origin and configured database',()=>{
 const appScope=clientSource('lib/god-mode-environments.ts')
 const studio=clientSource('components/god-mode/god-studio.tsx')
 // The configured Vite database drives both the browser client and the
 // original God Mode environment labels. The temporary host is not baked in.
 assert.match(appScope,/window\.location\.origin/)
 assert.match(studio,/currentGodEnvironment\(import\.meta\.env\.VITE_SUPABASE_URL\)/)
 assert.doesNotMatch(appScope,/uptilldawn-modern-main\.uptilldawn\.workers\.dev/)
 assert.doesNotMatch(studio,/npbjrtiolqperdgljnhi\.supabase\.co/)
 assert.doesNotMatch(studio,/process\.env\.NEXT_PUBLIC_SUPABASE_URL/)
})
