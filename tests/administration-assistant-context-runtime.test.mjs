import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeAdministrationAssistant} from '../modern/src/api/native-final-ai-assistants.ts'

const source=new URL('../app/api/administration/assistant/route.ts',import.meta.url).href
const slot=Symbol.for('upt.office.assistant.context.fixture')
const doubles={
 '@opennextjs/cloudflare':'getCloudflareContext',
 '@/lib/actions/auth':'getCurrentUser',
 '@/lib/supabase/crew-server':'createClient',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(doubles[id])return {shortCircuit:true,url:'data:text/javascript,'+
   encodeURIComponent('export const '+doubles[id]+'=(...args)=>globalThis[Symbol.for("upt.office.assistant.context.fixture")].'+doubles[id]+'(...args)')}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST}=await import(source).finally(()=>hook.deregister())

const actor='a6000000-0000-4000-8000-000000000001'
const origin='https://office.fixture.invalid'
const action='/api/administration/assistant'
const make=(locale='en',message='Give me an overview of pending tasks.')=>new Request(origin+action,{
 method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({message,locale}),
})
const sampleKeys=['admin_roster_proposals','inventory_items','admin_artist_bookings','admin_financial_documents','admin_payment_reminders']
function fixture(t,opts={}){
 const reads=[],prompts=[]
 const db={
  rpc(name){
   assert.equal(name,'upt_my_portal_assignments')
   return {retry(enabled){
    assert.equal(enabled,false)
    return {async abortSignal(signal){
     assert.ok(signal instanceof AbortSignal)
     return Object.hasOwn(opts,'assignments')?opts.assignments:{data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
    }}
   }}
  },
  from(table){
   let fields,selection,max
   const filters=[]
   const q={select(f,s){fields=f;selection=s;return q},limit(limit){max=limit;return q},
    retry(enabled){assert.equal(enabled,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q}}
   for(const method of ['or','in','eq','lt','gte','lte','order']){
    q[method]=(...args)=>{filters.push([method,...args]);return q}
   }
   q.then=(resolve,reject)=>{
    const countOnly=selection?.head===true
    const key=table+':'+(countOnly?'count':'rows')
    reads.push({table,fields,selection,max,filters})
    const overrides=opts.replies??{}
    const v=Object.hasOwn(overrides,key)?overrides[key]:
     countOnly?{count:table==='timesheets'?27:0,data:null,error:null}:{data:[],error:null}
    return (v instanceof Error?Promise.reject(v):Promise.resolve(v)).then(resolve,reject)
   }
   return q
  },
 }
 const ai=opts.noAI?undefined:Object.hasOwn(opts,"brokenAI")?opts.brokenAI:{run:async(_model,input)=>{
  prompts.push(JSON.parse(input.messages.at(-1).content))
  if(opts.aiFailure)throw new Error('simulated unavailable provider')
  return {response:opts.answer??'Synthetic pending-work overview.'}
 }}
 globalThis[slot]={
  getCurrentUser:async()=>({id:actor,approved:true,isAdmin:opts.admin??true,account_blocked:false}),
  createClient:async()=>db,
  getCloudflareContext:()=>({env:{AI:ai}}),
 }
 t.after(()=>delete globalThis[slot])
 return {db,ai,reads,prompts}
}
const unavailable={available:false}
const exact=(count)=>({count,complete:true})
for(const [runtime,run] of [
 ['Next',(_f,r)=>POST(r)],
 ['Main Worker',(f,r)=>nativeAdministrationAssistant(f.db,r,f.ai)],
]){
 test(runtime+' only labels verified exact counts as complete; accepts real zero and keeps samples bounded',async t=>{
  const f=fixture(t,{admin:false})
  for(const locale of ['nl','fr','en','de']){
   const response=await run(f,make(locale))
   assert.equal(response.status,200)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.deepEqual(await response.json(),{answer:'Synthetic pending-work overview.'})
   const prompt=f.prompts.at(-1)
   assert.equal(prompt.locale,locale)
   assert.deepEqual(prompt.context.submittedTimesheets,exact(27))
   assert.deepEqual(prompt.context.submittedRosterProposals,exact(0))
   assert.deepEqual(prompt.context.rosters,[])
   assert.match(prompt.context.financialDocumentsPastDueDate.note,/not proof/)
  }
  assert.equal(f.reads.length,4*12)
  assert.deepEqual(f.reads.filter(r=>!r.selection?.head).slice(0,5).map(r=>[r.table,r.max]),
   sampleKeys.map((key,i)=>[key,[30,100,30,50,30][i]]))
  assert.equal(f.reads.filter(r=>r.selection?.count==='exact'&&r.selection.head).length,4*7)
 })
 test(runtime+' marks malformed counts or non-list samples unavailable without discarding valid neighboring results',async t=>{
  const f=fixture(t,{replies:{
   'timesheets:count':{count:-1,error:null},
   'admin_roster_proposals:count':{count:0.5,error:null},
   'admin_artist_bookings:count':{count:'12',error:null},
   'inventory_items:count':{count:Number.MAX_SAFE_INTEGER+1,error:null},
   'admin_roster_proposals:rows':{data:null,error:null},
   'admin_artist_bookings:rows':{data:{status:'synthetic invalid single result'},error:null},
   'admin_financial_documents:rows':{data:[],error:null},
   'admin_payment_reminders:rows':{data:[{status:'pending'},null,'broken snapshot',[]],error:null},
   'inventory_items:rows':{data:[],error:{code:'503'}},
  }})
  assert.equal((await run(f,make())).status,200)
  const {context}=f.prompts[0]
  for(const key of ['submittedTimesheets','submittedRosterProposals','artistBookingsInProgress',
   'artistFollowUpsNextSevenDays','inventoryItemsWithDiscrepancies','rosters','artistBookings','inventoryDiscrepancies','paymentReminders']){
   assert.deepEqual(context[key],unavailable,key)
  }
  assert.deepEqual(context.financialDocuments,[])
  assert.deepEqual(context.financialDocumentsAwaitingCompletion,{...exact(0),statuses:['review','approved','issued']})
 })
 test(runtime+' keeps useful results when one data source rejects rather than returns an error',async t=>{
  const f=fixture(t,{replies:{
   'admin_payment_reminders:rows':new Error('temporary synthetic interruption'),
   'inventory_items:count':new Error('temporary synthetic count interruption'),
  }})
  assert.equal((await run(f,make())).status,200)
  const {context}=f.prompts[0]
  assert.deepEqual(context.paymentReminders,unavailable)
  assert.deepEqual(context.inventoryItemsWithDiscrepancies,unavailable)
  assert.deepEqual(context.submittedTimesheets,exact(27))
  assert.equal(f.reads.length,12)
 })
 test(runtime+' does not read office data when the model is unavailable and distinguishes failed output',async t=>{
  const absent=fixture(t,{noAI:true})
  const unavailableResponse=await run(absent,make())
  assert.equal(unavailableResponse.status,503)
  assert.deepEqual(absent.reads,[])
  assert.deepEqual(absent.prompts,[])
  for(const brokenAI of [{},{run:'invalid binding'},{run:null}]){
   const broken=fixture(t,{brokenAI})
   const response=await run(broken,make())
   assert.equal(response.status,503)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.deepEqual(broken.reads,[])
   assert.deepEqual(broken.prompts,[])
  }
  const failure=fixture(t,{aiFailure:true})
  assert.equal((await run(failure,make())).status,502)
  assert.equal(failure.prompts.length,1)
  const empty=fixture(t,{answer:'   '})
  assert.equal((await run(empty,make())).status,502)
  assert.equal(empty.prompts.length,1)
 })
}

for(const [runtime,run] of [
 ['Next',(_f,r)=>POST(r)],
 ['Main Worker',(f,r)=>nativeAdministrationAssistant(f.db,r,f.ai)],
]){
 test(runtime+' office AI releases a stalled model and discards its late answer',async t=>{
  const f=fixture(t)
  t.mock.timers.enable({apis:['setTimeout']})
  let release, calls=0
  f.ai.run=()=>{calls++;return new Promise(resolve=>{release=resolve})}
  let response
  const pending=run(f,make()).then(value=>{response=value;return value})
  await new Promise(setImmediate)
  assert.equal(calls,1)
  t.mock.timers.tick(18_000)
  await new Promise(setImmediate)
  release({response:'Late synthetic answer'})
  const result=await pending
  assert.equal(result.status,503)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal('answer' in await result.json(),false)
  assert.equal(calls,1)
 })
 test(runtime+' office AI never starts a model after the request was cancelled',async t=>{
  const f=fixture(t)
  const controller=new AbortController()
  const request=new Request(make(),{signal:controller.signal})
  controller.abort()
  const response=await run(f,request)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(f.reads,[])
  assert.equal(f.prompts.length,0)
 })
}


test('Next Administration assistant keeps interrupted identity and unconfirmed portal assignments out of the model',async t=>{
 const f=fixture(t)
 globalThis[slot].getCurrentUser=async()=>{throw Error('offline session service')}
 const response=await POST(make())
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'no-store')
 globalThis[slot].getCurrentUser=async()=>null
 assert.equal((await POST(make())).status,401)
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.prompts,[])
 globalThis[slot].getCurrentUser=async()=>({id:actor,approved:true,isAdmin:true,account_blocked:false})
 globalThis[slot].createClient=async()=>{throw Error('offline client service')}
 const clientUnavailable=await POST(make())
 assert.equal(clientUnavailable.status,503)
 assert.equal(clientUnavailable.headers.get('cache-control'),'no-store')
 assert.deepEqual(f.prompts,[])
 for(const [data,status] of [[null,503],[{portal:'administration'},503],[[null],503],[[],403]]){
  const access=fixture(t,{admin:false,assignments:{data,error:null}})
  const denied=await POST(make())
  assert.equal(denied.status,status)
  assert.equal(denied.headers.get('cache-control'),'no-store')
  assert.deepEqual(access.reads,[])
  assert.deepEqual(access.prompts,[])
 }
})
