import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const id='76a03e81-ba61-4af6-80cb-dc659c5d00fc'
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_maker_data_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:id,exp})+'.synthetic'
const makerToken='isolated-data-library-fixture'
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id,app_metadata:{},user_metadata:{}},
})+'; uptilldawn-god-session='+makerToken
const route='/api/god/data'
const validate='upt_god_session_valid',catalog='upt_god_data_catalog',rows='upt_god_data_rows'
const identity='upt_current_session_context',message='Gegevens konden niet worden geladen.'
const mutate='upt_god_data_mutate'
const oldRow={id,title:'Fixture before'}
const newRow={...oldRow,title:'Fixture changed'}
const edit={table:'events',operation:'update',key:{id},before:oldRow,values:{title:newRow.title}}
const write=(body=edit,signal)=>app.request(new Request(MAIN_ORIGIN+route,{
 method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify(body),signal,
}),{},{...env,UPT_MIGRATION_ALLOW_WRITES:'true'})
const read=(query='',signal)=>app.request(new Request(MAIN_ORIGIN+route+query,{headers:{Cookie:cookie},signal}),{},env)

function fixture(t,{held,value=[],session=true,outage=false,mutation,operation="update"}={}){
 const calls=[]
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.method,'POST') // read-only RPCs; no provider or live database
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(name===identity)return Response.json([{id,role:'staff',approved:true,account_blocked:false,is_owner:true}])
  const args=await req.json()
  if(name===mutate){
   assert.deepEqual(args,{p_token:makerToken,p_table:edit.table,p_operation:operation,
    p_key:edit.key,p_before:edit.before,p_values:edit.values})
   if(held===name){started.resolve(req.signal);await release.promise}
   if(!mutation)assert.fail('Unmodeled data-library mutation')
   return mutation()
  }
  assert.deepEqual(args,name===rows?{p_token:makerToken,p_table:'events',p_offset:14}:{p_token:makerToken})
  if(name===validate)return Response.json(session)
  assert.ok(name===catalog||name===rows)
  if(name===held){started.resolve(req.signal);await release.promise}
  return outage?Response.json({code:'PGRST000',message:'fixture unavailable'},{status:503,headers:{'retry-after':'0'}}):Response.json(value)
 })
 return {calls,started,release}
}
for(const [query,rpc] of [['',catalog],['?table=events&offset=14',rows]]){
 test('Main God Mode '+rpc+' preserves a confirmed empty list',async t=>{
  const f=fixture(t)
  const r=await read(query)
  assert.equal(r.status,200)
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await r.json(),{data:[]})
  assert.deepEqual(f.calls,[identity,validate,rpc])
 })
 test('Main God Mode '+rpc+' refuses a non-list response without calling it empty',async t=>{
  const f=fixture(t,{value:{unconfirmed:true}})
  const r=await read(query)
  assert.equal(r.status,503)
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await r.json(),{error:message})
  assert.deepEqual(f.calls,[identity,validate,rpc])
 })
 test('Main God Mode '+rpc+' aborts a pending read and permits an explicit retry',{timeout:1400},async t=>{
  const f=fixture(t,{held:rpc,value:[{id}]})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=read(query)
   const transport=await f.started.promise
   t.mock.timers.tick(4500)
   const r=await pending
   assert.equal(r.status,503)
   assert.equal(r.headers.get('location'),null)
   assert.equal(transport.aborted,true)
   assert.deepEqual(await r.json(),{error:message})
   f.release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.calls,[identity,validate,rpc])
   const retried=await read(query)
   assert.equal(retried.status,200)
   assert.deepEqual(await retried.json(),{data:[{id}]})
   assert.deepEqual(f.calls,[identity,validate,rpc,identity,validate,rpc])
  }finally{f.release.resolve();t.mock.timers.reset()}
 })
}
test('Main God Mode catalog cannot treat database outage as a request error',async t=>{
 const f=fixture(t,{outage:true})
 const r=await read()
 assert.equal(r.status,503)
 assert.deepEqual(await r.json(),{error:message})
 assert.deepEqual(f.calls,[identity,validate,catalog])
})
test('Main God Mode library rejects invalid offset without reading table rows',async t=>{
 const f=fixture(t)
 const r=await read('?table=events&offset=100001')
 assert.equal(r.status,400)
 assert.deepEqual(await r.json(),{error:'Ongeldige gegevens.'})
 assert.deepEqual(f.calls,[identity,validate])
})

test('expired Maker session cannot read the data library',async t=>{
 const f=fixture(t,{session:false})
 const r=await read('?table=events&offset=14')
 assert.equal(r.status,401)
 assert.deepEqual(f.calls,[identity,validate])
})

for(const operation of ['insert','update','delete'])test('Main Data returns the committed '+operation+' receipt once',async t=>{
 const receipt={ok:true,row:operation==='delete'?null:newRow}
 const f=fixture(t,{operation,mutation:()=>Response.json(receipt)})
 const response=await write({...edit,operation})
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await response.json(),receipt)
 assert.deepEqual(f.calls,[identity,validate,mutate])
})
for(const [label,payload,dbStatus,status,operation='update'] of [
 ['incomplete result',null,200,503],
 ['empty result row',{ok:true,row:{}},200,503],
 ['unexpected response object',{saved:true},200,503],
 ['unexpected delete row',{ok:true,row:newRow},200,503,'delete'],
 ['lost response',{code:'PGRST000',message:'fixture unavailable'},503,503],
 ['authoritative conflict',{code:'P0001',message:'Row changed; reload before saving'},400,409],
 ['transient error mentioning a changed row',{code:'PGRST000',message:'Row changed'},503,503],
 ['authoritative input error',{code:'23502',message:'fixture private text'},400,400],
])test('Main Data distinguishes '+label+' without replaying the save',async t=>{
 const f=fixture(t,{operation,mutation:()=>Response.json(payload,{status:dbStatus,headers:{'retry-after':'0'}})})
 const response=await write({...edit,operation})
 assert.equal(response.status,status)
 const {error}=await response.json()
 assert.equal(typeof error,'string')
 assert.doesNotMatch(error,/fixture|Row changed/)
 assert.deepEqual(f.calls,[identity,validate,mutate])
})
for(const disconnected of [false,true])test('Main Data bounds an unconfirmed save by '+(disconnected?'disconnect':'deadline')+' without replay',{timeout:1400},async t=>{
 const f=fixture(t,{held:mutate,value:[newRow],mutation:()=>Response.json({ok:true,row:newRow})})
 const client=new AbortController()
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const pending=write(edit,client.signal)
  const transport=await f.started.promise
  if(disconnected)client.abort()
  else t.mock.timers.tick(8500)
  const response=await pending
  assert.equal(response.status,503)
  assert.match((await response.json()).error,/niet bevestigd/)
  assert.equal(transport.aborted,true)
  f.release.resolve()
  const reread=await read('?table=events&offset=14')
  assert.deepEqual(await reread.json(),{data:[newRow]})
  assert.deepEqual(f.calls,[identity,validate,mutate,identity,validate,rows])
 }finally{f.release.resolve();t.mock.timers.reset()}
})

test('Main Maker dispatcher distinguishes request validation, expiration and an unconfirmed connection change',async t=>{
 const seen=[]
 let makerSession=true
 let disconnected=null
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.method,'POST')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  seen.push(name)
  if(name===identity)return Response.json([{id,role:'staff',approved:true,account_blocked:false,is_owner:true}])
  assert.deepEqual(await req.json(),{p_token:makerToken})
  if(name===validate)return Response.json(makerSession)
  assert.equal(name,'upt_god_repository_disconnect')
  return Response.json(disconnected)
 })
 const privateEnv={...env,UPT_MIGRATION_ALLOW_WRITES:'true'}
 const request=(path,method,body)=>app.request(new Request(MAIN_ORIGIN+path,{
  method,headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
  body:body===undefined?undefined:JSON.stringify(body),
 }),{},privateEnv)
 const check=async(response,status,error,expected)=>{
  assert.equal(response.status,status)
  assert.match(response.headers.get('cache-control')||'',/no-store/)
  assert.equal(response.headers.get('location'),null)
  const body=await response.json()
  if(error)assert.equal(body.error,error)
  else assert.deepEqual(body,{ok:true})
  assert.deepEqual(seen.splice(0),expected)
  return body
 }
 for(const [path,error] of [['source','Ongeldige wijziging.'],['sql','Ongeldige SQL-aanvraag.']]){
  await check(await request('/api/god/'+path,'POST',{action:'unsupported_fixture'}),400,error,[identity,validate])
 }
 const connection='/api/god/connection',disconnect='upt_god_repository_disconnect'
 makerSession=false
 await check(await request(connection,'DELETE'),401,'God Mode sessie verlopen.',[identity,validate])
 makerSession=true
 disconnected={unexpected:true}
 await check(await request(connection,'DELETE'),503,'De GitHub-wijziging is niet bevestigd. Vernieuw eerst de status.',[identity,validate,disconnect])
 disconnected=null
 await check(await request(connection,'DELETE'),200,null,[identity,validate,disconnect])
})
