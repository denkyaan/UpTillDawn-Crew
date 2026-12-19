import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'

const root=new URL('../',import.meta.url)
const lib=new URL('../lib/',import.meta.url).href
const slot=Symbol.for('upt.confirmed-admin.fixture')
const state='globalThis[Symbol.for("upt.confirmed-admin.fixture")]'
const bridge=(script)=>({url:'data:text/javascript,'+encodeURIComponent(script),shortCircuit:true})
const paths=['lib/actions/platform.ts','lib/actions/events.ts','lib/actions/workplace-catalog.ts',
 'app/api/facebook-event/route.ts','app/api/guestlist/import/route.ts']
const targets=paths.map(path=>new URL(path,root).href)
const hooks=registerHooks({resolve(id,context,next){
 const parent=context.parentURL??''
 if(targets.includes(parent)||parent.startsWith(lib)){
  if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>'+state+'.db')
  if(id==='@/lib/save-success')return bridge('export const revalidatePath=async()=>{};export const markSaveSuccess=async()=>{}')
  if(id==='next/navigation')return bridge('export const redirect=()=>{throw Error("unexpected redirect")}')
  if(id==='@opennextjs/cloudflare')return bridge('export const getCloudflareContext=()=>{throw Error("provider disabled in fixture")}')
  if(id==='@/lib/facebook-event')return bridge('export const fetchFacebookEventInfo=(...args)=>'+state+'.facebook(...args)')
  if(id==='@/lib/upload-security')return bridge('export const validateUploadSecurity=()=>{throw Error("fixture never parses a file")}')
  if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',lib).href,context)
  if(id.startsWith('@/modern/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)){
   const candidate=new URL(id+'.ts',parent)
   if(existsSync(candidate))return next(candidate.href,context)
  }
 }
 return next(id,context)
}})
const [platform,events,catalog,facebook,guestlist]=await Promise.all(targets.map(url=>import(url))).finally(()=>hooks.deregister())

const id='10000000-0000-4000-8000-000000000001'
const scope='https://crew.fixture.invalid'
const fields=new FormData()
fields.set('event_id',id)
fields.set('name','Synthetic catalog workplace')
const commands=[
 ['planning',()=>platform.generatePlanningRecommendations(fields)],
 ['event archive',()=>events.archiveEvent(fields)],
 ['catalog',()=>catalog.createCatalogWorkplace(fields)],
 ['external event lookup',()=>facebook.GET(new Request(scope+'/api/facebook-event?url=https://fixture.invalid')),true],
 ['guest list import',()=>guestlist.POST(new Request(scope+'/api/guestlist/import',{method:'POST',body:fields})),true],
]
const confirmed={data:true,error:null}
function fixture(t,opts){
 const writes=[],reads=[]
 globalThis[slot]={
  db:{
   auth:{getUser:async()=>opts.loadAuth?opts.loadAuth():opts.auth??{data:{user:{id}},error:null}},
   rpc:(name,args)=>{
    if(['upt_is_admin','upt_is_approved'].includes(name)){
     let signal
     return {retry(active){assert.equal(active,false);return this},abortSignal(next){signal=next;return this},then(resolve,reject){
      return Promise.resolve(opts.readPermission?opts.readPermission(name,args,signal) :
       (name==='upt_is_admin'?opts.admin:opts.approved)??confirmed).then(resolve,reject)
     }}
    }
    writes.push([name,args]);return Promise.resolve({data:null,error:{message:'fictional fixture will not perform a write'}})
   },
  },
  facebook(...args){reads.push(args);return opts.preview?opts.preview(...args):{name:'Synthetic imported event'}},
 }
 t.after(()=>delete globalThis[slot])
 return {writes,reads}
}

for(const [label,opts,status] of [
 ['a failed session check',{auth:{data:{user:{id}},error:{message:'unavailable'}}},401],
 ['a failed membership check',{approved:{data:true,error:{message:'unavailable'}}},403],
 ['an unconfirmed admin result',{admin:{data:'true',error:null}},403],
 ['a confirmed denial',{admin:{data:false,error:null}},403],
]){
 test('admin operations keep all downstream calls blocked after '+label,async t=>{
  const result=fixture(t,opts)
  for(const [command,invoke,api] of commands){
   if(api){
    const permissionsUnknown=Boolean(opts.approved?.error)||typeof (opts.admin??confirmed).data!=='boolean'
    const guestlistAccessUnavailable=command==='guest list import'&&permissionsUnknown
    const eventAccessUnavailable=command==='external event lookup'&&permissionsUnknown
    const response=await invoke()
    assert.equal(response.status,guestlistAccessUnavailable||eventAccessUnavailable?503:status,command)
    if(guestlistAccessUnavailable)assert.equal((await response.json()).code,'guestlist_access_unavailable')
   }
   else{
    const retry=Boolean(opts.auth?.error||opts.approved?.error)||typeof (opts.admin??confirmed).data!=='boolean'
    await assert.rejects(invoke(),retry?/De aanvraag kon niet worden verwerkt/:status===401?/Aanmelden vereist/:/Geen toegang/,command)
   }
  }
  assert.deepEqual(result.writes,[])
  assert.deepEqual(result.reads,[])
 })
}

for(const [command,invoke] of commands.filter(([, ,api])=>!api))test(command+' stops a held identity check without starting business operations',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),pendingIdentity=Promise.withResolvers()
 const f=fixture(t,{loadAuth(){entered.resolve();return pendingIdentity.promise}})
 let result
 const observed=invoke().then(value=>{result=value},error=>{result=error.message})
 try{
  await entered.promise
  t.mock.timers.tick(6_500)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(result,'De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
  assert.deepEqual(f.writes,[])
 }finally{
  pendingIdentity.resolve({data:{user:{id}},error:null})
  await observed
  t.mock.timers.reset()
 }
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.reads,[])
})

for(const [command,invoke] of commands.filter(([, ,api])=>!api))test(command+' cancels both signed permission reads and never treats the outage as a definitive refusal',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),pendingPermission=Promise.withResolvers(),checks=[]
 const f=fixture(t,{readPermission(name,args,signal){
  checks.push({name,args,signal})
  if(checks.length===2)entered.resolve()
  return pendingPermission.promise
 }})
 let result
 const observed=invoke().then(value=>{result=value},error=>{result=error.message})
 try{
  await entered.promise
  t.mock.timers.tick(6_500)
  await observed
  assert.equal(result,'De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
  assert.deepEqual(checks.map(check=>check.name),['upt_is_approved','upt_is_admin'])
  assert.deepEqual(checks[1].args,{uid:id})
  assert.ok(checks.every(check=>check.signal?.aborted))
  assert.deepEqual(f.writes,[])
 }finally{
  pendingPermission.resolve(confirmed)
  await observed
  t.mock.timers.reset()
 }
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.reads,[])
})

test('with confirmed approval existing planning scope is preserved without retrying a refused operation',async t=>{
 const result=fixture(t,{})
 assert.deepEqual(await platform.generatePlanningRecommendations(fields),{code:'platform_operation_unknown'})
 assert.deepEqual(result.writes,[['upt_generate_planning_recommendations',{p_event:id}]])
 assert.deepEqual(result.reads,[])
})

const previewRequest=signal=>new Request(scope+'/api/facebook-event?url='+encodeURIComponent('https://www.facebook.com/events/123/'),{signal})
test('the original event preview ends a stalled login and does not continue with late authentication',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let release
 const f=fixture(t,{loadAuth:()=>new Promise(resolve=>{release=resolve})})
 const pending=facebook.GET(previewRequest())
 await new Promise(setImmediate)
 assert.equal(typeof release,'function')
 t.mock.timers.tick(4000)
 await new Promise(setImmediate)
 release({data:{user:{id}},error:null})
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(f.reads,[])
})

test('the original event preview uses one signed permission read per check and aborts both without contacting the importer',async t=>{
 const controller=new AbortController(),signals=[]
 let release
 const stalled=new Promise(resolve=>{release=resolve})
 const f=fixture(t,{readPermission(name,args,signal){
  if(name==='upt_is_admin')assert.deepEqual(args,{uid:id})
  signals.push(signal)
  return stalled
 }})
 const pending=facebook.GET(previewRequest(controller.signal))
 await new Promise(setImmediate)
 assert.equal(signals.length,2)
 controller.abort()
 await new Promise(setImmediate)
 release(confirmed)
 assert.equal((await pending).status,503)
 assert.ok(signals.every(signal=>signal?.aborted))
 assert.deepEqual(f.reads,[])
})

test('the original event preview discards a late importer response after navigation',async t=>{
 const controller=new AbortController()
 let release
 const f=fixture(t,{preview:()=>new Promise(resolve=>{release=resolve})})
 const pending=facebook.GET(previewRequest(controller.signal))
 await new Promise(setImmediate)
 assert.equal(f.reads.length,1)
 controller.abort()
 await new Promise(setImmediate)
 release({name:'Late synthetic event'})
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(f.reads[0][1]?.aborted,true)
 assert.equal('event' in await response.json(),false)
})

test('the original event preview distinguishes confirmed preview, unusable event and session outage',async t=>{
 let mode='confirmed'
 const result=fixture(t,{loadAuth:()=>mode==='session-unavailable'?
  {data:{user:null},error:{status:503}}:{data:{user:{id}},error:null},
 preview(url,signal){
  assert.equal(url,'https://www.facebook.com/events/123/')
  assert.equal(signal.aborted,false)
  if(mode==='missing')throw new Error('Synthetic preview unavailable')
  if(mode==='malformed')throw null
  return {name:'Synthetic imported event'}
 }})
 for(const [next,status,expected] of [
  ['confirmed',200,{event:{name:'Synthetic imported event'}}],
  ['missing',422,{error:'Synthetic preview unavailable'}],
  ['malformed',422,{error:'Facebook-evenement kon niet worden geïmporteerd.'}],
  ['session-unavailable',503,{error:'Facebook-import tijdelijk niet beschikbaar. Probeer opnieuw.'}],
 ]){
  mode=next
  const response=await facebook.GET(previewRequest())
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await response.json(),expected)
 }
 assert.equal(result.reads.length,3)
})
