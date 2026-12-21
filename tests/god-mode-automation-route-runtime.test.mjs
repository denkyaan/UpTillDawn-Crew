import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const endpoint=new URL('../app/api/god/automation-rules/route.ts',import.meta.url).href
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL===endpoint&&id==='@/lib/god-studio-server')return {url:'data:text/javascript,'+encodeURIComponent(`
  export const authorizeStudio=async()=>globalThis.makerAutomationRouteFixture
  export class StudioError extends Error{constructor(message,status){super(message);this.status=status}}
  export function studioResponse(body,status=200){return Response.json(body,{status,headers:{'cache-control':'no-store'}})}
  export const studioFailure=e=>studioResponse({error:'unavailable'},e instanceof StudioError?e.status:500)
  export const studioBody=async request=>{try{return await request.json()}catch{throw new StudioError('invalid',400)}}
 `),shortCircuit:true}
 if(context.parentURL===endpoint&&id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const route=await import(endpoint).finally(()=>hooks.deregister())
const name='event_close_ready'
const current={automation_key:name,label:'Fixture closure',description:'Synthetic',enabled:false,channels:['in_app','push'],delay_minutes:0,
 reminder_minutes:null,escalation_minutes:null,cooldown_minutes:60,max_retries:3}
async function run({body,stored=current,list=[current],owner=true,ownerError=null,rpcError=null, signal, stallSave=false, observed}={}){
 const read=[],writes=[]
 globalThis.makerAutomationRouteFixture={client:{
  rpc:async (rpc,args)=>{
   if(rpc==='upt_current_is_owner')return {data:owner,error:ownerError}
   assert.equal(rpc,'upt_save_automation_rule');writes.push(args)
   if(stallSave)return new Promise(()=>{})
   return {data:null,error:rpcError}
  },
  from:table=>{
   assert.equal(table,'automation_rules')
   return {select:fields=>({
    order:async field=>{assert.equal(field,'automation_key');read.push({field});return {data:list,error:null}},
    eq:(column,key)=>{
     read.push({fields,column,key})
     const saved=writes.at(-1)
     const data=!saved?stored:observed!==undefined?observed:Object.fromEntries([
      ['automation_key',saved.p_key],
      ...Object.entries(saved).filter(([field])=>field!=='p_key').map(([field,value])=>[field.slice(2),value]),
     ])
     return {single:async()=>({data,error:null})}
    },
   })}
  },
 }}
 const request=new Request('https://fixture.invalid/api/god/automation-rules',body===undefined?{signal}:
  {signal,method:'POST',body:typeof body==='string'?body:JSON.stringify(body)})
 try{
  const result=await (body===undefined?route.GET(request):route.POST(request))
  assert.equal(result.headers.get('cache-control'),'no-store')
  return {status:result.status,data:await result.json(),read,writes}
 }finally{delete globalThis.makerAutomationRouteFixture}
}

test('original maker can enable a built-in automation even if its timings are not configured',async()=>{
 const r=await run({body:{automation_key:name,enabled:true}})
 assert.equal(r.status,200)
 assert.deepEqual(r.data,{ok:true})
 assert.deepEqual(r.read.map(x=>x.key),[name,name])
 assert.match(r.read[0].fields,/^automation_key,/)
 assert.deepEqual(r.writes,[{p_key:name,p_enabled:true,p_delay_minutes:0,
  p_reminder_minutes:null,p_escalation_minutes:null,p_cooldown_minutes:60,p_max_retries:3,p_channels:['in_app','push']}])
})

test('original automation rejects an unconfirmed readback without repeating the save',async()=>{
 for(const observed of [{...current,enabled:false},null,{...current,automation_key:'foreign',enabled:true}]){
  const r=await run({body:{automation_key:name,enabled:true},observed})
  assert.equal(r.status,503)
  assert.deepEqual(r.read.map(x=>x.key),[name,name])
  assert.equal(r.writes.length,1)
 }
})

test('original maker input uses SQL limits and can explicitly clear a timer',async()=>{
 const request={automation_key:name,enabled:false}
 const r=await run({body:{...request,delay_minutes:43200,max_retries:0,reminder_minutes:null,escalation_minutes:2},
  stored:{...current,reminder_minutes:15}})
 assert.equal(r.status,200)
 assert.equal(r.writes[0].p_reminder_minutes,null)
 assert.equal(r.writes[0].p_escalation_minutes,2)
 assert.equal(r.writes[0].p_max_retries,0)
 for(const body of ['{', {...request,max_retries:21}, {...request,reminder_minutes:0},
  {...request,cooldown_minutes:43201}, {...request,channels:[]}]){
  const failed=await run({body})
  assert.equal(failed.status,400)
  assert.deepEqual(failed.read,[]);assert.deepEqual(failed.writes,[])
 }
})

test('original maker never saves with an uncertain record or without ownership',async()=>{
 const body={automation_key:name,enabled:true}
 for(const stored of [null,{...current,automation_key:'another_rule'},{...current,reminder_minutes:undefined}]){
  const failed=await run({body,stored})
  assert.equal(failed.status,503)
  assert.deepEqual(failed.writes,[])
 }
 const denied=await run({body,owner:false})
 assert.equal(denied.status,403)
 assert.deepEqual(denied.read,[]);assert.deepEqual(denied.writes,[])
 const writeFailed=await run({body,rpcError:{code:'timeout'}})
 assert.equal(writeFailed.status,500)
 assert.equal(writeFailed.writes.length,1)
})

test('original maker returns a real empty list only when the query returned an array',async()=>{
 assert.deepEqual((await run({list:[]})).data,{rules:[]})
 assert.deepEqual((await run()).data,{rules:[current]})
 for(const list of [null,{},[null],[{...current,enabled:'false'}],[current,{...current,enabled:true}],
  [{...current,last_run_at:7}],[{...current,label:null}]]){
  const result=await run({list})
  assert.equal(result.status,503)
  assert.deepEqual(result.writes,[])
 }
})

test('original automation rules do not treat an interrupted owner check as a denial',async()=>{
 for(const [owner,ownerError,status] of [[false,null,403],[null,null,503],[true,{message:'fixture outage'},503]]){
  const failed=await run({owner,ownerError})
  assert.equal(failed.status,status)
  assert.deepEqual(failed.read,[])
  assert.deepEqual(failed.writes,[])
 }
})

test('original automation writes distinguish unavailable access from denial',async()=>{
 for(const [owner,ownerError,status] of [[false,null,403],[null,null,503],[true,{message:'fixture outage'},503]]){
  const failed=await run({body:{automation_key:name,enabled:true},owner,ownerError})
  assert.equal(failed.status,status)
  assert.deepEqual(failed.read,[])
  assert.deepEqual(failed.writes,[])
 }
})

test('interrupted original rule save is unconfirmed and is not replayed',async()=>{
 const controller=new AbortController()
 const pending=run({body:{automation_key:name,enabled:true},signal:controller.signal,stallSave:true})
 setTimeout(()=>controller.abort(),25)
 const result=await pending
 assert.equal(result.status,503)
 assert.equal(result.writes.length,1)
})
