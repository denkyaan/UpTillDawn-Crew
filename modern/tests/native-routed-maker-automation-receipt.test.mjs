import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const id='76a03e81-ba61-4af6-80cb-dc659c5d00fc'
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_maker_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'true'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:id,exp})+'.synthetic'
const makerToken='isolated-automation-persistence-fixture'
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id,app_metadata:{},user_metadata:{}},
})+'; uptilldawn-god-session='+makerToken
const rule={automation_key:'crew-reminder',enabled:false,delay_minutes:4,reminder_minutes:5,
 escalation_minutes:null,cooldown_minutes:7,max_retries:2,channels:['push','in_app']}
const save=()=>app.request(new Request(MAIN_ORIGIN+'/api/god/automation-rules',{
 method:'POST',headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
 body:JSON.stringify({automation_key:rule.automation_key,enabled:true}),
}),{},env)
function fixture(t,persisted){
 const calls=[]
 let wrote=false
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin)
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(name==='upt_current_session_context')return Response.json([{id,role:'staff',approved:true,account_blocked:false,is_owner:true}])
  if(name==='upt_god_session_valid'){
   assert.deepEqual(await req.json(),{p_token:makerToken});return Response.json(true)
  }
  if(name==='upt_current_is_owner')return Response.json(true)
  if(name==='automation_rules'){
   assert.equal(req.method,'GET')
   assert.equal(url.searchParams.get('automation_key'),'eq.'+rule.automation_key)
   return Response.json(wrote?persisted:rule)
  }
  if(name==='upt_save_automation_rule'){
   assert.equal(wrote,false,'no automatic replay')
   assert.deepEqual(await req.json(),{p_key:rule.automation_key,p_enabled:true,p_delay_minutes:4,p_reminder_minutes:5,
    p_escalation_minutes:null,p_cooldown_minutes:7,p_max_retries:2,p_channels:['push','in_app']})
   wrote=true;return new Response(null,{status:204})
  }
  throw Error('unexpected fixture route')
 })
 return calls
}
for(const [scenario,persisted,status] of [
 ['unchanged',rule,503],
 ['foreign rule',{...rule,automation_key:'another',enabled:true},503],
 ['changed config',{...rule,enabled:true,max_retries:3},503],
 ['exact saved rule',{...rule,enabled:true,channels:['in_app','push']},200],
])test('Maker automation route verifies '+scenario+' after one save',async t=>{
 const calls=fixture(t,persisted)
 const response=await save()
 assert.equal(response.status,status)
 assert.equal(response.headers.get('location'),null)
 if(status===200)assert.deepEqual(await response.json(),{ok:true})
 else assert.match((await response.json()).error,/niet bevestigd/i)
 assert.deepEqual(calls,['upt_current_session_context','upt_god_session_valid','upt_current_is_owner','automation_rules','upt_save_automation_rule','automation_rules'])
})
