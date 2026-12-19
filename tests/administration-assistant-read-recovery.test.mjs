import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeAdministrationAssistant} from '../modern/src/api/native-final-ai-assistants.ts'

const slot=Symbol.for('upt.read-only.office.context.fixture')
const source=new URL('../app/api/administration/assistant/route.ts',import.meta.url).href
const deps={'@opennextjs/cloudflare':'getCloudflareContext','@/lib/actions/auth':'getCurrentUser','@/lib/supabase/crew-server':'createClient'}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(deps[id])return {shortCircuit:true,url:'data:text/javascript,'+
   encodeURIComponent('export const '+deps[id]+'=(...args)=>globalThis[Symbol.for("upt.read-only.office.context.fixture")].'+deps[id]+'(...args)')}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST}=await import(source).finally(()=>hook.deregister())
const origin='https://office.fixture.invalid'
const make=signal=>new Request(origin+'/api/administration/assistant',{
 method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
 body:JSON.stringify({message:'Summarize pending work',locale:'en'}),signal,
})
const scheduled=new WeakSet()
function fixture(t,{stallAll=false,officeRole=false,access='allowed'}={}){
 const reads=[],prompts=[],roleReads=[]
 const db={rpc(name){
  assert.equal(name,'upt_my_portal_assignments')
  const roleRead={};roleReads.push(roleRead)
  return {retry(retries){
   roleRead.retries=retries
   return {abortSignal(signal){
    roleRead.signal=signal
    if(access==='stall')return new Promise(()=>{})
    if(access==='unknown')return Promise.resolve({data:null,error:{message:'unconfirmed'}})
    return Promise.resolve({data:access==='allowed'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:[],error:null})
   }}
  }}
 },from(table){
  let count=false,signal,retries
  const q={select:(_fields,opts)=>{count=Boolean(opts?.head);return q},eq:()=>q,or:()=>q,
   in:()=>q,order:()=>q,lt:()=>q,gte:()=>q,lte:()=>q,limit:()=>q,
   retry:value=>{retries=value;return q},abortSignal:value=>{signal=value;return q},
   then(resolve,reject){
    const read={table,count,signal,retries};reads.push(read)
    if(stallAll||table==='inventory_items'){
     return new Promise(()=>{}).then(resolve,reject)
    }
    return Promise.resolve(count?{count:table==='timesheets'?3:0,error:null}:{data:[],error:null}).then(resolve,reject)
   }}
  return q
 }}
 const ai={run(_model,input){
  prompts.push(JSON.parse(input.messages.at(-1).content).context)
  return Promise.resolve({response:'Fixture: three submitted time sheets.'})
 }}
 globalThis[slot]={createClient:async()=>db,getCurrentUser:async()=>({approved:true,isAdmin:!officeRole}),getCloudflareContext:()=>({env:{AI:ai}})}
 if(!scheduled.has(t)){
  scheduled.add(t)
  const schedule=globalThis.setTimeout
  globalThis.setTimeout=(fn,milliseconds,...args)=>schedule(fn,[1500,4000].includes(milliseconds)?12:milliseconds,...args)
  t.after(()=>{delete globalThis[slot];globalThis.setTimeout=schedule})
 }
 return {db,ai,reads,prompts,roleReads}
}
const quickly=async(value)=>{
 let timer
 try{return await Promise.race([value,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000)})])}
 finally{clearTimeout(timer)}
}
for(const [runtime,run] of [['Next',(_f,r)=>POST(r)],['Main Worker',(f,r)=>nativeAdministrationAssistant(f.db,r,f.ai)]]){
 test(runtime+' answers from verified sources even if a dashboard read never returns',async t=>{
  const f=fixture(t)
  const result=await quickly(run(f,make()))
  assert.equal(result?.status,200)
  assert.equal(f.reads.length,12)
  assert.ok(f.reads.every(x=>x.retries===false))
  assert.ok(f.reads.filter(r=>r.table==='inventory_items').every(r=>r.signal?.aborted===true))
  assert.deepEqual(f.prompts[0].submittedTimesheets,{count:3,complete:true})
  assert.deepEqual(f.prompts[0].inventoryDiscrepancies,{available:false})
  assert.deepEqual(f.prompts[0].inventoryItemsWithDiscrepancies,{available:false})
 })
 test(runtime+' does not send an AI prompt if no dashboard result can be confirmed',async t=>{
  const f=fixture(t,{stallAll:true})
  const result=await quickly(run(f,make()))
  assert.equal(result?.status,503)
  assert.equal(result.headers.get('cache-control'),'no-store')
  assert.equal(f.prompts.length,0)
 })
 test(runtime+' aborts dashboard reads after leaving and never starts the model',async t=>{
  const f=fixture(t,{stallAll:true}),c=new AbortController()
  const pending=run(f,make(c.signal))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.reads.length,12)
  c.abort()
  const result=await quickly(pending)
  assert.equal(result?.status,503)
  assert.ok(f.reads.every(x=>x.signal?.aborted===true))
  assert.equal(f.prompts.length,0)
 })
}

test('Next distinguishes denied Office access from an unfinished permissions read before accessing data',async t=>{
 for(const [access,status] of [['denied',403],['unknown',503],['stall',503],['allowed',200]]){
  const f=fixture(t,{officeRole:true,access})
  const result=await quickly(POST(make()))
  assert.equal(result?.status,status)
  assert.equal(f.roleReads.length,1)
  assert.equal(f.roleReads[0].retries,false)
  if(access==='stall')assert.equal(f.roleReads[0].signal.aborted,true)
  assert.equal(f.reads.length,status===200?12:0)
  assert.equal(f.prompts.length,status===200?1:0)
 }
})

for(const [runtime,run] of [['Next',(_f,r)=>POST(r)],['Main Worker',(f,r)=>nativeAdministrationAssistant(f.db,r,f.ai)]]){
 test(runtime+' releases an unfinished assistant message before fetching dashboard sources',async t=>{
  let begin,end,cancelled=false,timer
  const reading=new Promise(resolve=>{begin=resolve})
  const client=new AbortController(),f=fixture(t)
  const stream=new ReadableStream({start(controller){end=()=>controller.close()},
   pull(){begin()},cancel(){cancelled=true}},{highWaterMark:0})
  const request=new Request(origin+'/api/administration/assistant',{method:'POST',
   headers:{Origin:origin,'Content-Type':'application/json'},body:stream,duplex:'half',signal:client.signal})
  const pending=run(f,request)
  await reading
  client.abort()
  const response=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
  clearTimeout(timer)
  if(!response){end();await pending}
  assert.ok(response)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(cancelled,true)
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.prompts,[])
 })
}
