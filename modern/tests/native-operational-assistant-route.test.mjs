import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'

const origin='https://uptilldawn-main.uptilldawn.workers.dev'
const fixtureDb='https://npbjrtiolqperdgljnhi.supabase.co'
const id='11111111-1111-4111-8111-111111111111'
const expires_at=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:id,exp:expires_at})+'.fixture'
const cookie='sb-npbjrtiolqperdgljnhi-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at,user:{id,app_metadata:{},user_metadata:{}},
})
const env={SUPABASE_URL:fixtureDb,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'true'}
const sessionRow={id,role:'admin',approved:true,account_blocked:false,is_owner:false}
function request(signal,body='{"message":"Fictieve vraag","locale":"nl"}'){
 return app.request(origin+'/api/admin-assistant',{method:'POST',
  headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body,signal},env)
}
function observeAccess(t,resolvePermission){
 const originalFetch=globalThis.fetch
 const methods=[]
 t.after(()=>{globalThis.fetch=originalFetch})
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,fixtureDb)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const operation=url.pathname.split('/').at(-1)
  methods.push(operation)
  if(operation==='upt_current_session_context')return Response.json([sessionRow])
  if(operation==='upt_is_admin'){
   assert.deepEqual(await req.json(),{uid:id})
   return resolvePermission(req.signal)
  }
  assert.fail('Unexpected simulated request: '+url.pathname)
 }
 return methods
}

for(const mode of ['deadline','disconnect']){
 test('signed operational assistant permission stops after '+mode+' without retry',async t=>{
  if(mode==='deadline')t.mock.timers.enable({apis:['setTimeout']})
  const controller=new AbortController()
  let started
  const startedRead=new Promise(resolve=>{started=resolve})
  const calls=observeAccess(t,signal=>{
   started(signal)
   return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  })
  const pending=request(controller.signal)
  const permissionSignal=await startedRead
  assert.equal(permissionSignal.aborted,false)
  if(mode==='deadline')t.mock.timers.tick(5000)
  else controller.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'Toegangscontrole tijdelijk niet beschikbaar.'})
  assert.equal(permissionSignal.aborted,true)
  assert.deepEqual(calls,['upt_current_session_context','upt_is_admin'])
 })
}

test('signed assistant distinguishes database outage, refusal and confirmed access',async t=>{
 let state='unavailable'
 const calls=observeAccess(t,()=>state==='unavailable'
  ?Response.json({code:'synthetic-failure',message:'temporary'}, {status:503})
  :Response.json(state==='allowed'))
 let response=await request()
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:'Toegangscontrole tijdelijk niet beschikbaar.'})
 state='refused'
 response=await request()
 assert.equal(response.status,403)
 assert.deepEqual(await response.json(),{error:'Geen toegang.'})
 state='allowed'
 response=await request(undefined,'{"message":""}')
 assert.equal(response.status,400,'Only confirmed permission reaches actual assistant validation')
 assert.deepEqual(calls,['upt_current_session_context','upt_is_admin','upt_current_session_context','upt_is_admin','upt_current_session_context','upt_is_admin'])
})

test('signed Worker routes preserve localized chat, push receipts and briefing validation',async t=>{
 const originalFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=originalFetch})
 const calls=[],translated=[]
 const endpoint='https://push.example.net/fictional-endpoint'
 const dictionary={nl:'Hallo @Crew',fr:'Bonjour @Crew',en:'Hello @Crew',de:'Hallo @Crew'}
 let language='nl'
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,fixtureDb)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const rpc=url.pathname.split('/').at(-1)
  if(rpc==='upt_current_session_context')return Response.json([{...sessionRow,effective_role:'admin'}])
  const args=await req.json()
  calls.push([rpc,args])
  if(rpc==='upt_save_push_subscription')return Response.json(id)
  if(rpc==='upt_remove_push_subscription')return Response.json(null)
  assert.fail('Unexpected simulated request: '+url.pathname)
 }
 const options={...env,AI:{run:async (_model,payload)=>{
  const message=JSON.parse(payload.messages.find(item=>item.role==='user').content)
  assert.deepEqual(message,{message:'Welkom @Crew'})
  translated.push(language)
  return {response:dictionary[language]}
 }}}
 const routed=async(path,method,payload,loggedIn=true)=>app.request(origin+path,{
  method,headers:{...(loggedIn?{Cookie:cookie}:{}),Origin:origin,
   ...(!(payload instanceof FormData)?{'Content-Type':'application/json'}:{})},
  body:payload instanceof FormData?payload:JSON.stringify(payload),
 },options)
 for(language of ['nl','fr','en','de']){
  const response=await routed('/api/translate-chat','POST',{text:'Welkom @Crew',targetLanguage:language})
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{translated:dictionary[language]})
 }
 assert.deepEqual(translated,['nl','fr','en','de'])
 const keys={p256dh:'A'.repeat(40),auth:'B'.repeat(22)}
 const saved=await routed('/api/push/subscription','POST',{endpoint,keys,locale:'fr'})
 assert.equal(saved.status,200)
 assert.deepEqual(await saved.json(),{ok:true,id})
 const deleted=await routed('/api/push/subscription','DELETE',{endpoint})
 assert.equal(deleted.status,200)
 assert.deepEqual(await deleted.json(),{ok:true})
 assert.deepEqual(calls,[
  ['upt_save_push_subscription',{p_endpoint:endpoint,p_p256dh:keys.p256dh,p_auth:keys.auth,p_locale:'fr'}],
  ['upt_remove_push_subscription',{p_endpoint:endpoint}],
 ])
 const missingFile=await routed('/api/briefing-extract-media','POST',new FormData())
 assert.equal(missingFile.status,400)
 assert.deepEqual(await missingFile.json(),{error:'Geen bestand ontvangen.'})
 for(const [path,method,payload] of [
  ['/api/push/subscription','POST',{endpoint,keys}],
  ['/api/push/subscription','DELETE',{endpoint}],
  ['/api/translate-chat','POST',{text:'Welkom @Crew',targetLanguage:'en'}],
  ['/api/briefing-extract-media','POST',new FormData()],
  ['/api/briefing-analyze','POST',new FormData()],
 ]){
  assert.equal((await routed(path,method,payload,false)).status,401)
 }
 assert.equal(calls.length,2,'Only the two intercepted subscription operations may reach storage')
 assert.equal(translated.length,4,'Must not send a model request for an unsigned session')
})
