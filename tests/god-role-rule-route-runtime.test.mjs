import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {nativeGodPreviewRolePost,nativeGodRulesPost} from '../modern/src/api/native-maker-writes.ts'

const url='https://crew.fixture.invalid/api/god/rules'
const endpoint=new URL('../app/api/god/rules/route.ts',import.meta.url).href
const slot=Symbol.for('upt.god-rule.runtime')
const fake='data:text/javascript,'+encodeURIComponent(`
 export const authorizeStudio=request=>globalThis[Symbol.for('upt.god-rule.runtime')](request)
 export const studioResponse=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}})
 export const studioFailure=()=>studioResponse({error:'fixture rejected authorization'},401)
`)
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===endpoint&&id==='@/lib/god-studio-server')return {url:fake,shortCircuit:true}
 if(ctx.parentURL===endpoint&&id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const route=await import(endpoint).finally(()=>hook.deregister())

const cookie='uptilldawn-god-session=synthetic-rule-fixture'
const row={role:'staff',feature_key:'fixture-briefing',label:'Briefing',group_key:'events',visible:true,
 enabled:true,condition_key:'assigned_event',sort_order:40,settings:{keys:['fixture',2],active:true}}
const expected={...row,sort_order:10,settings:{active:true,keys:['fixture',2]}}
const payload={role:'staff',rules:[row]}
const req=(body,extra={})=>new Request(url,{method:'POST',...extra,
 body:typeof body==='string'||body instanceof ReadableStream?body:JSON.stringify(body),
})
const writeId='upt_god_save_role_rules',readId='upt_god_role_rules'
function fixture(t,{rows=[expected],writeReply={data:null,error:null},readError=null,acknowledged=true,authorized=true}={}){
 const calls=[]
 const db={rpc(name,args){
  calls.push([name,args])
  if(name==='upt_god_session_valid'||name==='upt_current_is_owner')return Promise.resolve({data:authorized,error:null})
  const reply=Promise.resolve(name===writeId?writeReply:acknowledged?{data:rows,error:readError}:{data:rows})
  return {retry(value){assert.equal(value,false);return this},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return reply},
  }
 }}
 globalThis[slot]=request=>{
  if(!authorized)throw Error('fixture denied')
  return {client:db,token:'synthetic-rule-fixture',signal:request.signal}
 }
 t.after(()=>delete globalThis[slot])
 t.mock.method(globalThis,'fetch',()=>assert.fail('role fixture must never contact network'))
 return {db,calls,ruleCalls:()=>calls.filter(([name])=>name===writeId||name===readId)}
}
const runtimes=[
 ['original',(_db,request)=>route.POST(request)],
 ['Main native',(db,request)=>nativeGodRulesPost(db,request,cookie)],
]
for(const [name,post] of runtimes){
 test(name+' saves once, then confirms exact rule identity and normalized order',async t=>{
  const f=fixture(t)
  const res=await post(f.db,req(payload))
  assert.equal(res.status,200)
  assert.equal(res.headers.get('cache-control'),'no-store')
  assert.deepEqual(await res.json(),{ok:true,rules:[expected]})
  assert.deepEqual(f.ruleCalls().map(([id])=>id),[writeId,readId])
  assert.equal(f.ruleCalls()[0][1].p_rules[0].sort_order,10)
  assert.equal(f.ruleCalls()[0][1].p_role,'staff')
 })
 for(const [description,body,extra,code] of [
  ['bad JSON','{',{},400],
  ['repeated rule key',{role:'staff',rules:[row,row]},{},400],
  ['mismatched role',{role:'admin',rules:[row]},{},400],
  ['oversized body',payload,{headers:{'content-length':'96001'}},413],
 ])test(name+' skips all rule reads and writes for '+description,async t=>{
  const f=fixture(t)
  assert.equal((await post(f.db,req(body,extra))).status,code)
  assert.deepEqual(f.ruleCalls(),[])
 })
 test(name+' treats empty rules as an explicit no-op',async t=>{
  const f=fixture(t)
  const res=await post(f.db,req({role:'staff',rules:[]}))
  assert.deepEqual(await res.json(),{ok:true,rules:[]})
  assert.deepEqual(f.ruleCalls(),[])
 })
 for(const [description,scenario,sequence] of [
  ['unconfirmed write receipt',{writeReply:{data:null,error:{code:'fixture unconfirmed'}}},[writeId]],
  ['unavailable reread',{readError:{code:'fixture unavailable'}},[writeId,readId]],
  ['different stored order',{rows:[{...expected,sort_order:20}]},[writeId,readId]],
  ['different stored nested array',{rows:[{...expected,settings:{active:true,keys:[2,'fixture']}}]},[writeId,readId]],
 ])test(name+' neither repeats nor reports success for '+description,async t=>{
  const f=fixture(t,scenario)
  const res=await post(f.db,req(payload))
  assert.equal(res.status,503)
  assert.match((await res.json()).error,/niet worden bevestigd/)
  assert.deepEqual(f.ruleCalls().map(([id])=>id),sequence)
 })
 test(name+' cancels a disconnected editor upload before any database write',async t=>{
  const f=fixture(t)
  const c=new AbortController()
  let onRead
  const reading=new Promise(resolve=>{onRead=resolve})
  let cancelled=false
  const body=new ReadableStream({pull(){onRead()},cancel(){cancelled=true}},{highWaterMark:0})
  const pending=post(f.db,req(body,{duplex:'half',signal:c.signal}))
  await reading
  c.abort()
  assert.equal((await pending).status,408)
  assert.equal(cancelled,true)
  assert.deepEqual(f.ruleCalls(),[])
 })
}
for(const [description,role,options,code] of [
 ['matching records','staff',{},200],
 ['real empty list','staff',{rows:[]},200],
 ['a plausible but unconfirmed read','staff',{acknowledged:false},503],
 ['an unconfirmed empty list','staff',{acknowledged:false,rows:[]},503],
 ['malformed list','staff',{rows:[null]},503],
 ['wrong role in result','staff',{rows:[{...expected,role:'admin'}]},503],
 ['invalid filter','unknown',{},400],
 ['denied session','staff',{authorized:false},401],
])test('original God Mode rules GET distinguishes '+description,async t=>{
 fixture(t,options)
 const res=await route.GET(new Request(url+'?role='+role))
 assert.equal(res.status,code)
 if(code===200)assert.deepEqual(await res.json(),{rules:options.rows??[expected]})
})
test('Main role preview rejects a body over its own limit without setting the role',async t=>{
 const f=fixture(t)
 const res=await nativeGodPreviewRolePost(f.db,req({role:'staff'},{headers:{'content-length':'8193'}}),cookie)
 assert.equal(res.status,413)
 assert.equal(f.calls.some(([id])=>id==='upt_set_admin_role_mode'),false)
})
