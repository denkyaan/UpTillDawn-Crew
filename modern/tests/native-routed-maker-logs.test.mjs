import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const actor=key(1)
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp})+'.c3ludGhldGlj'
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id:actor,app_metadata:{},user_metadata:{}}})
const makerToken='isolated-maker-session-fixture'
const empty={errors:[],audit:[],recovery:[]}
const saved={audit:[{id:key(4),action:'fixture',entity_type:'event',created_at:'2026-01-01T10:00:00Z'}],
 recovery:[{id:key(3),check_type:'fixture',status:'complete',checked_at:'2026-01-01T10:00:00Z'}],errors:[{id:key(2),error_name:'TypeError',route:'/events',
 error_message:'Synthetic report',status:'open',reported_count:1,created_at:'2026-01-01T10:00:00Z'}]}
function fixture(t,{snapshot=empty,validSession=true,owner=true,readSnapshot,logout,readClaims,sessionCheck,checkMakerSession}={}){
 const previous=globalThis.fetch
 const calls=[]
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(url.pathname==='/auth/v1/user')return readClaims?readClaims():Response.json({id:actor,app_metadata:{},user_metadata:{}})
  if(name==='upt_current_session_context')return sessionCheck?.()??Response.json([{id:actor,role:'staff',
   approved:true,account_blocked:false,is_owner:owner}])
  if(name==='upt_current_is_owner')return Response.json(owner)
  if(name==='upt_god_login_owner')return Response.json(makerToken)
  if(name==='upt_god_session_valid'||name==='upt_god_logout'){
   assert.deepEqual(await req.json(),{p_token:makerToken})
   if(name==='upt_god_logout'&&logout)return logout(init?.signal??req.signal)
   if(name==='upt_god_session_valid'&&checkMakerSession)return checkMakerSession(init?.signal??req.signal)
   return Response.json(validSession)
  }
  assert.equal(name,'upt_god_maker_log_snapshot')
  assert.deepEqual(await req.json(),{p_token:makerToken,p_limit:20})
  return readSnapshot?readSnapshot(init?.signal??req.signal):Response.json(snapshot)
 }
 t.after(()=>{globalThis.fetch=previous})
 const request=(path,signal)=>app.request(new Request(MAIN_ORIGIN+path,{signal,headers:path.startsWith('/api/v1/')?
  {Authorization:'Bearer '+token}:{Cookie:cookie+'; uptilldawn-god-session='+makerToken}}),{},env)
 return {request,calls}
}
const original='/api/god/logs?limit=20'
const diagnostics='/api/v1/god/diagnostics'
for(const [label,snapshot,expected] of [
 ['a missing source',{errors:[],audit:[]},{...empty,recovery:null}],
 ['an array instead of a snapshot',[],null],
 ['an incomplete row',{...saved,recovery:[null]},{...saved,recovery:null}],
 ['more rows than requested',{...empty,errors:Array.from({length:21},(_,i)=>({id:key(i+2)}))},{...empty,errors:null}],
]){
 test('Maker log routes distinguish '+label+' from a confirmed empty snapshot',async t=>{
  const f=fixture(t,{snapshot})
  const response=await f.request(original)
  assert.equal(response.status,expected?200:503)
  const result=await response.json()
  assert.deepEqual(result.logs,expected??undefined)
  assert.equal(JSON.stringify(result).includes(makerToken),false)
  const diagnostic=await f.request(diagnostics)
  assert.equal(diagnostic.status,503)
  const body=await diagnostic.json()
  assert.equal(body.logs,undefined)
  assert.equal(body.audit,undefined)
  assert.equal(JSON.stringify(body).includes(makerToken),false)
  assert.equal(f.calls.filter(x=>x==='upt_god_logout').length,1)
 })
}
for(const [label,snapshot,n] of [['valid empty',empty,0],['available rows',saved,1]]){
 test('Maker logs preserve '+label+' and diagnostics only show their summary',async t=>{
  const f=fixture(t,{snapshot})
  const response=await f.request(original)
  assert.equal(response.status,200)
  assert.deepEqual((await response.json()).logs,snapshot)
  const diagnostic=await f.request(diagnostics)
  assert.equal(diagnostic.status,200,JSON.stringify(f.calls))
  const body=await diagnostic.json()
  assert.equal(body.errors.length,n)
  assert.equal(body.audit.length,n)
  assert.equal(body.recovery.length,n)
  assert.equal(JSON.stringify(body).includes('Synthetic report'),false)
  assert.equal(JSON.stringify(body).includes(makerToken),false)
  assert.equal(f.calls.at(-1),'upt_god_logout')
 })
}
test('expired Maker session cannot open the exact log route',async t=>{
 const f=fixture(t,{validSession:false})
 assert.equal((await f.request(original)).status,401)
 assert.deepEqual(f.calls,['upt_current_session_context','upt_god_session_valid'])
})

test('an unconfirmed Maker session shows a retryable outage instead of a false expiration',async t=>{
 const f=fixture(t,{validSession:null})
 for(const path of [original,'/api/god/platform-logs?environment=main','/api/god/cloudflare-logs?environment=main']){
  f.calls.length=0
  const r=await f.request(path)
  assert.equal(r.status,503,path)
  assert.match((await r.json()).error,/sessie tijdelijk niet controleren/)
  assert.match(r.headers.get('cache-control'),/no-store/)
  assert.deepEqual(f.calls,['upt_current_session_context','upt_god_session_valid'])
 }
})

test('a session RPC outage makes one signed attempt and never starts a log read',async t=>{
 const f=fixture(t,{checkMakerSession:()=>Response.json({code:'PGRST000',message:'private fixture diagnostic'},{status:503,headers:{'Retry-After':'0'}})})
 const r=await f.request(original)
 assert.equal(r.status,503)
 assert.match((await r.json()).error,/sessie tijdelijk niet controleren/)
 assert.deepEqual(f.calls,['upt_current_session_context','upt_god_session_valid'])
})

test('disconnected Maker diagnostics cancel the exact read and revoke the issued session',{timeout:5000},async t=>{
 let onRead,completeRead
 const readStarted=new Promise(resolve=>{onRead=resolve})
 const f=fixture(t,{snapshot:saved,readSnapshot:signal=>{
  onRead(signal)
  return new Promise(resolve=>{completeRead=()=>resolve(Response.json(saved))})
 }})
 const client=new AbortController()
 const pending=f.request(diagnostics,client.signal)
 const upstream=await readStarted
 try{
  client.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  assert.deepEqual(await response.json(),{error:'diagnostics_unavailable'})
  assert.equal(upstream.aborted,true)
  assert.equal(f.calls.filter(x=>x==='upt_god_maker_log_snapshot').length,1)
  assert.equal(f.calls.at(-1),'upt_god_logout')
 }finally{completeRead()}
})
test('a stalled session cleanup cannot hide a valid Maker diagnostic snapshot',{timeout:5000},async t=>{
 let cleanupSignal
 const f=fixture(t,{snapshot:saved,logout:signal=>{
  cleanupSignal=signal
  return new Promise(()=>{})
 }})
 const response=await f.request(diagnostics)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('Cache-Control'),'private, no-store')
 assert.equal(cleanupSignal?.aborted,true)
 assert.equal((await response.json()).errors.length,1)
 assert.equal(f.calls.filter(x=>x==='upt_god_logout').length,1)
})

test('a late identity reply after disconnect never opens a Maker session',{timeout:5000},async t=>{
 let onRead,release
 const readStarted=new Promise(resolve=>{onRead=resolve})
 const f=fixture(t,{readClaims:()=>new Promise(resolve=>{
  release=()=>resolve(Response.json({id:actor,app_metadata:{},user_metadata:{}}))
  onRead()
 })})
 const client=new AbortController()
 const pending=f.request(diagnostics,client.signal)
 await readStarted
 try{
  client.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'identity_unavailable'})
 }finally{release()}
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(f.calls,['user'])
})

test('a Main session backend outage does not tell Maker to sign in or start any protected reads',async t=>{
 const f=fixture(t,{sessionCheck:()=>Response.json({message:'private fixture outage'},{status:503})})
 for(const path of [original,'/api/god/preview-role','/api/god/automation-rules']){
  const response=await f.request(path)
  assert.equal(response.status,503)
  assert.match(response.headers.get('cache-control'),/no-store/)
  const {error}=await response.json()
  assert.match(error,/tijdelijk/)
  assert.doesNotMatch(error,/aan bij|fixture/)
 }
 assert.deepEqual(f.calls,Array(3).fill('upt_current_session_context'))
})

const previewPath='/api/god/preview-role'
const roleRulesPath='/api/god/rules'
const rule={role:'staff',feature_key:'briefing',label:'Fixture briefing',group_key:'events',
 visible:true,enabled:true,condition_key:'always',sort_order:10,settings:{}}
const roleRoutes=[
 [previewPath,{role:'staff'},'upt_set_admin_role_mode',{ok:true,role:'staff'}],
 [roleRulesPath,{role:'staff',rules:[rule]},'upt_god_save_role_rules',{ok:true,rules:[rule]}],
]
function editorFixture(t,{session=()=>Response.json(true),isOwner=()=>Response.json(true),
 saveRule=()=>Response.json(null),ruleReceipt=()=>Response.json([rule]),storedRole='staff',
 enabled=true,identity=()=>Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:true}])}={}){
 const calls=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  const signal=init?.signal??req.signal
  switch(name){
   case 'upt_current_session_context':return identity()
   case 'upt_god_session_valid':
    assert.deepEqual(await req.json(),{p_token:makerToken})
    return session(signal)
   case 'upt_current_is_owner':return isOwner(signal)
   case 'upt_set_admin_role_mode':
    assert.deepEqual(await req.json(),{p_role:'staff'})
    return Response.json(storedRole)
   case 'upt_god_save_role_rules':
    assert.deepEqual(await req.json(),{p_token:makerToken,p_role:'staff',p_rules:[rule]})
    return saveRule(signal)
   case 'upt_god_role_rules':
    assert.deepEqual(await req.json(),{p_token:makerToken,p_role:'staff'})
    return ruleReceipt(signal)
   default:assert.fail('Unmodeled Maker request: '+name)
  }
 })
 const request=(path,body,{signal,signed=true,maker=true}={})=>app.request(new Request(MAIN_ORIGIN+path,{
  method:body?'POST':'GET',signal,body:body?JSON.stringify(body):undefined,headers:{
   'Content-Type':'application/json',Cookie:[signed&&cookie,maker&&'uptilldawn-god-session='+makerToken].filter(Boolean).join('; ')
  }
 }),{},{...env,UPT_MIGRATION_ALLOW_WRITES:String(enabled)})
 return {request,calls}
}
const unavailable=()=>Response.json({message:'private fixture outage'},{status:503})
const writes=['upt_set_admin_role_mode','upt_god_save_role_rules']
for(const [path,body,write,expected] of roleRoutes){
 test(path+' confirms a single routed save with both authorized sessions',async t=>{
  const f=editorFixture(t)
  const response=await f.request(path,body)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await response.json(),expected)
  const suffix=path===roleRulesPath?[write,'upt_god_role_rules']:[write]
  assert.deepEqual(f.calls.slice(3),suffix)
  assert.deepEqual(new Set(f.calls.slice(1,3)),new Set(['upt_god_session_valid','upt_current_is_owner']))
 })
 for(const [name,fixtureOptions,requestOptions,code,copy] of [
  ['writes-disabled mode',{enabled:false},{},503,/migration_writes_disabled/],
  ['missing signed identity',{}, {signed:false},401,/Meld opnieuw/],
  ['unavailable signed identity',{identity:unavailable},{},503,/tijdelijk/],
  ['missing Maker session',{}, {maker:false},401,/Meld opnieuw/],
  ['expired Maker session',{session:()=>Response.json(false)},{},401,/verlopen|Meld opnieuw/],
  ['unconfirmed Maker session',{session:()=>Response.json(null)},{},503,/tijdelijk/],
  ['unavailable Maker session',{session:unavailable},{},503,/tijdelijk/],
  ['confirmed non-owner',{isOwner:()=>Response.json(false)},{},403,/Alleen de maker/],
  ['malformed owner result',{isOwner:()=>Response.json([])},{},503,/tijdelijk/],
  ['unavailable owner check',{isOwner:unavailable},{},503,/tijdelijk/],
 ])test(path+' returns the correct recovery path for '+name,async t=>{
  const f=editorFixture(t,fixtureOptions)
  const response=await f.request(path,body,requestOptions)
  assert.equal(response.status,code)
  const {error}=await response.json()
  assert.match(error,copy)
  assert.doesNotMatch(error,/fixture/)
  assert.equal(f.calls.some(x=>writes.includes(x)||x==='upt_god_role_rules'),false)
  assert.equal(new Set(f.calls).size,f.calls.length)
 })
}
for(const [setting,id] of [['session','upt_god_session_valid'],['isOwner','upt_current_is_owner']]){
 test('Maker editor cancels a held '+setting+' check and ignores its late success',{timeout:5000},async t=>{
  const client=new AbortController()
  let started,release
  const startedCheck=new Promise(resolve=>{started=resolve})
  const f=editorFixture(t,{[setting]:signal=>new Promise(resolve=>{
   release=()=>resolve(Response.json(true));started(signal)
  })})
  const pending=f.request(previewPath,{role:'staff'},{signal:client.signal})
  const upstream=await startedCheck
  try{
   client.abort()
   const response=await pending
   assert.equal(response.status,503)
   assert.equal(upstream.aborted,true)
  }finally{release()}
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.calls.some(x=>writes.includes(x)),false)
 })
}
test('Maker rules route confirms uncertain editor status through a read without replaying the save',async t=>{
 let checks=0
 const f=editorFixture(t,{ruleReceipt:()=>++checks===1?unavailable():Response.json([rule])})
 const save=await f.request(roleRulesPath,{role:'staff',rules:[rule]})
 assert.equal(save.status,503)
 assert.match((await save.json()).error,/niet worden bevestigd/)
 const read=await f.request(roleRulesPath+'?role=staff',null)
 assert.equal(read.status,200)
 assert.deepEqual(await read.json(),{rules:[rule]})
 assert.equal(f.calls.filter(x=>x==='upt_god_save_role_rules').length,1)
 assert.equal(f.calls.filter(x=>x==='upt_god_role_rules').length,2)
})
test('Maker preview route shows no success when the returned role differs',async t=>{
 const f=editorFixture(t,{storedRole:'admin'})
 const response=await f.request(previewPath,{role:'staff'})
 assert.equal(response.status,503)
 assert.equal((await response.json()).ok,undefined)
 assert.equal(f.calls.filter(x=>x==='upt_set_admin_role_mode').length,1)
})
