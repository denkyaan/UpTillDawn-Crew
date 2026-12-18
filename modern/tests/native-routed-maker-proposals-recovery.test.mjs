import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const id='87d2e89c-74c5-4451-b4ed-ad394c795ed3'
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_proposal_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:id,exp})+'.synthetic'
const signed='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id,app_metadata:{},user_metadata:{}},
})
const props={message:'Maak het label duidelijker',path:'/admin',role:'admin',rules:[
 {feature_key:'settings',label:'Instellingen',role:'admin',group_key:'general',visible:true,enabled:true,condition_key:'always',sort_order:10}
]}
const code={message:'Pas de titel in deze oefenpagina aan',files:[
 {path:'app/page.tsx',content:'export default function Home(){return null}'}
]}
const send=(kind,AI,{signal,god}={})=>app.request(new Request(MAIN_ORIGIN+(kind==='edit'?'/api/edit-assistant':'/api/god/code-assistant'),{
 method:'POST',headers:{Cookie:signed+(god?'; uptilldawn-god-session=proposal-session':''),Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
 body:JSON.stringify(kind==='edit'?props:code),signal,
}),{},{...env,AI})
function fixture(t,{held,owner=true,god=true,reply,thrown}={}){
 const calls=[],started=Promise.withResolvers(),release=Promise.withResolvers()
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin,'only simulated permission lookups are allowed')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  assert.equal(req.method,'POST')
  if(name===held){started.resolve(req.signal);await release.promise}
  if(name==='upt_current_session_context')return Response.json([{id,role:'staff',approved:true,account_blocked:false,is_owner:owner}])
  if(name==='upt_current_is_owner')return Response.json(owner)
  if(name==='upt_god_session_valid'){
   assert.deepEqual(await req.json(),{p_token:'proposal-session'})
   return Response.json(god)
  }
  assert.fail('Unexpected simulated mutation or provider call: '+name)
 })
 const AI={async run(){
  calls.push('simulation-only-ai')
  if(thrown)throw Error(thrown)
  return {response:reply}
 }}
 return {AI,calls,started,release}
}
for(const [kind,owned,god,reply,output] of [
 ['edit',true,false,{answer:'Labelvoorstel',patches:[
  {feature_key:'settings',label:'Beheer',visible:null,enabled:null,condition_key:null,sort_order:null},
  {feature_key:'not-submitted',label:'Niet in de vraag',visible:null,enabled:null,condition_key:null,sort_order:null},
 ]}, body=>({answer:body.answer,patches:body.patches.slice(0,1),configured:true,provider:'cloudflare-workers-ai'})],
 ['code',true,true,{answer:'Titelvoorstel',changes:[{path:'app/page.tsx',content:'export default function Home(){return "Welkom"}'}]}, body=>body],
])test('Main '+kind+' assistant returns only a reviewable proposal without writes',async t=>{
 const f=fixture(t,{owner:owned,reply})
 const result=await send(kind,f.AI,{god})
 assert.equal(result.status,200)
 assert.match(result.headers.get('cache-control'),/no-store/)
 assert.deepEqual(await result.json(),output(reply))
 assert.deepEqual(f.calls,['upt_current_session_context',kind==='edit'?'upt_current_is_owner':'upt_god_session_valid','simulation-only-ai'])
})

for(const [held,owner,god,interrupted] of [
 ['upt_current_is_owner',true,false,false],
 ['upt_current_is_owner',true,false,true],
 ['upt_god_session_valid',false,true,false],
])test('Main editor returns a retryable outage for an unavailable '+held+(interrupted?' on cancellation':''),{timeout:1400},async t=>{
 const f=fixture(t,{held,owner}),controller=new AbortController()
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const pending=send('edit',f.AI,{god,signal:controller.signal})
  const transport=await f.started.promise
  if(interrupted)controller.abort()
  else t.mock.timers.tick(4500)
  const result=await pending
  assert.equal(result.status,503)
  assert.match(result.headers.get('cache-control'),/no-store/)
  assert.match((await result.json()).error,/tijdelijk/i)
  assert.equal(transport.aborted,true)
  f.release.resolve()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(f.calls,['upt_current_session_context','upt_current_is_owner',...(god?['upt_god_session_valid']:[])])
 }finally{f.release.resolve();t.mock.timers.reset()}
})

test('Main editor keeps a confirmed expired God session separate from a database outage',async t=>{
 const f=fixture(t,{owner:false,god:false})
 const result=await send('edit',f.AI,{god:true})
 assert.equal(result.status,403)
 assert.deepEqual(f.calls,['upt_current_session_context','upt_current_is_owner','upt_god_session_valid'])
})
for(const [thrown,status] of [['Synthetic capacity limit',429],['Synthetic inference fault',502]])
 test('Main editor returns status '+status+' for a simulated inference failure without a retry',async t=>{
  const f=fixture(t,{thrown})
  const result=await send('edit',f.AI)
  assert.equal(result.status,status)
  assert.match(result.headers.get('cache-control'),/no-store/)
  assert.deepEqual(f.calls,['upt_current_session_context','upt_current_is_owner','simulation-only-ai'])
 })
