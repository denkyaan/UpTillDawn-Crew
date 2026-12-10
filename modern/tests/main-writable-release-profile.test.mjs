import test from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN, MAIN_QA_DATABASE, PRODUCTION_DATABASE, runtimeForRequest} from '../src/api/runtime-scope.ts'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'
import {disposableMainRegisterProfile,staffOnlyMainTrialDryRunProfile,planWritableMainVars,writableMainReleaseProfile,verifyWritableMainBindings} from '../scripts/main-writable-release-profile.mjs'

test('writable release uses canonical Main and a matched client and Worker profile',()=>{
 const topology=releaseTopology()
 const {config,buildEnv}=writableMainReleaseProfile(topology)
 assert.equal(config.name,'uptilldawn-main')
 assert.equal(config.preview_urls,false)
 assert.equal(config.services,undefined)
 assert.equal(config.vars.SUPABASE_URL,MAIN_QA_DATABASE)
 assert.equal(config.vars.UPT_MIGRATION_ALLOW_WRITES,'true')
 assert.equal(buildEnv.VITE_MIGRATION_ALLOW_WRITES,'true')
 assert.equal(buildEnv.VITE_SUPABASE_URL,config.vars.SUPABASE_URL)
 assert.equal(buildEnv.VITE_SUPABASE_ANON_KEY,config.vars.SUPABASE_ANON_KEY)
 assert.equal(buildEnv.VITE_MIGRATION_SCANNING_ENABLED,'true')
 assert.equal(config.vars.UPT_MIGRATION_OAUTH_ENABLED,'true')
 assert.equal(config.vars.UPT_MIGRATION_EMAIL_CALLBACK_READY,'false')
 assert.equal(runtimeForRequest(MAIN_ORIGIN,config.vars)?.standalone,true)
 assert.equal(runtimeForRequest('https://uptilldawn-modern-main.uptilldawn.workers.dev',config.vars),null)
 assert.equal(topology.main.vars.UPT_MIGRATION_ALLOW_WRITES,'false')
 assert.equal(topology.production.vars.UPT_MIGRATION_ALLOW_WRITES,'false')
 assert.throws(()=>writableMainReleaseProfile({...topology,main:{
  ...topology.main,vars:{...topology.main.vars,SUPABASE_URL:PRODUCTION_DATABASE}
 }}),/PROFILE_SCOPE/)
})

test('candidate keeps existing bindings and rejects legacy auth and readonly bindings',()=>{
 const profile=writableMainReleaseProfile()
 const previous=[
  {name:'ASSETS',type:'assets'},{name:'AI',type:'ai'},
  {name:'RESEND_API_KEY',type:'secret_text'},
  {name:'SECURITY_FROM_EMAIL',type:'plain_text',text:'fixture@example.test'},
  {name:'MAIN_AUTH_RUNTIME',type:'service'}
 ]
 const candidate=[...previous.slice(0,-1),
  ...Object.entries(profile.config.vars).map(([name,text])=>({name,text,type:'plain_text'}))]
 assert.equal(verifyWritableMainBindings({previous,candidate,profile}),true)
 assert.throws(()=>verifyWritableMainBindings({previous,candidate:candidate.filter(x=>x.name!=='RESEND_API_KEY'),profile}),/CONFIG_NOT_RETAINED/)
 assert.throws(()=>verifyWritableMainBindings({previous,candidate:candidate.map(x=>x.name==='SECURITY_FROM_EMAIL'?{...x,text:'other@example.test'}:x),profile}),/CONFIG_NOT_RETAINED/)
 for(const name of ['MAIN_AUTH','MAIN_AUTH_RUNTIME','UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY']){
  assert.throws(()=>verifyWritableMainBindings({previous,candidate:[...candidate,{name,type:'plain_text',text:'false'}],profile}),/LEGACY_OR_READ_ONLY_BINDING/)
 }
})

test('ordinary Main cannot inherit or stage the isolated staff-register pilot',()=>{
 const profile=writableMainReleaseProfile()
 const original=[{name:'RESEND_API_KEY',type:'secret_text'},
  {name:'SECURITY_FROM_EMAIL',type:'plain_text',text:'fixture@example.test'},
  {name:'OPS_CONFIG',type:'json',json:{enabled:true}}]
 const candidate=[...original,...Object.entries(profile.config.vars).map(([name,text])=>({name,text,type:'plain_text'}))]
 assert.equal(profile.buildEnv.VITE_STAFF_REGISTER_UI,'0')
 assert.equal(profile.buildEnv.VITE_STAFF_REGISTER_REHEARSAL,'0')
 assert.equal(profile.buildEnv.VITE_REGISTER_CLOSEOUT_REHEARSAL,'0')
 assert.deepEqual({...planWritableMainVars(original,profile)},{SECURITY_FROM_EMAIL:'fixture@example.test',OPS_CONFIG:{enabled:true}})
 for(const binding of [
  {name:'UPT_STAFF_REGISTER_RUNTIME',type:'plain_text',text:'main'},
  {name:'UPT_STAFF_REGISTER_HTTP_ENABLED',type:'plain_text',text:'false'},
  {name:'UPT_STAFF_REGISTER_MAIN_TEST_EVENT',type:'plain_text',text:'synthetic-event'},
  {name:'UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR',type:'secret_text'},
  {name:'UPT_STAFF_REGISTER_FUTURE_FLAG',type:'json',json:{enabled:false}},
 ]){
  assert.throws(()=>planWritableMainVars([...original,binding],profile),/LIVE_STAFF_REGISTER_PILOT/)
  assert.throws(()=>verifyWritableMainBindings({previous:[...original,binding],candidate,profile}),/LIVE_STAFF_REGISTER_PILOT/)
  assert.throws(()=>verifyWritableMainBindings({previous:original,candidate:[...candidate,binding],profile}),/CANDIDATE_STAFF_REGISTER_PILOT/)
  const topology=releaseTopology()
  assert.throws(()=>writableMainReleaseProfile({...topology,main:{...topology.main,vars:{...topology.main.vars,[binding.name]:'false'}}}),/PROFILE_SCOPE/)
 }
})

test('only the configured Geoapify key can be introduced into canonical Main as a secret',()=>{
 const profile=writableMainReleaseProfile()
 const oldKey={name:'GEOAPIFY_API_KEY',type:'plain_text',text:'former-fixture-binding'}
 const previous=[oldKey,{name:'RESEND_API_KEY',type:'secret_text'}]
 const config=Object.entries(profile.config.vars).map(([name,text])=>({name,text,type:'plain_text'}))
 const candidate=[previous[1],...config,{name:'GEOAPIFY_API_KEY',type:'secret_text'}]
 const secretNames=['GEOAPIFY_API_KEY']
 assert.equal(Object.hasOwn(planWritableMainVars(previous,profile,secretNames),'GEOAPIFY_API_KEY'),false)
 assert.equal(verifyWritableMainBindings({previous,candidate,profile,secretNames}),true)
 assert.throws(()=>verifyWritableMainBindings({previous,candidate:candidate.slice(0,-1),profile,secretNames}),/MISSING_OPTIONAL_SECRET/)
 assert.throws(()=>verifyWritableMainBindings({previous,candidate:[...candidate.slice(0,-1),oldKey],profile,secretNames}),/MISSING_OPTIONAL_SECRET/)
 assert.throws(()=>planWritableMainVars(previous,profile,['RESEND_API_KEY']),/OPTIONAL_SECRET_SCOPE/)
 assert.equal(Object.hasOwn(profile.buildEnv,'GEOAPIFY_API_KEY'),false)
})

test('disposable pilot builds only its browser UI, with invalid fixture credentials and no grants',()=>{
 const ordinary=writableMainReleaseProfile(),disposable=disposableMainRegisterProfile()
 assert.notEqual(disposable.config.name,ordinary.config.name)
 assert.notEqual(disposable.config.vars.SUPABASE_ANON_KEY,ordinary.config.vars.SUPABASE_ANON_KEY)
 assert.equal(disposable.config.vars.SUPABASE_ANON_KEY,'sb_publishable_signed_register_fixture')
 assert.equal(disposable.buildEnv.VITE_SUPABASE_ANON_KEY,disposable.config.vars.SUPABASE_ANON_KEY)
 assert.equal(disposable.config.vars.SUPABASE_URL,MAIN_QA_DATABASE)
 assert.equal(disposable.config.workers_dev,false)
 assert.equal(disposable.config.preview_urls,false)
 assert.equal(disposable.config.services,undefined)
 assert.equal(disposable.buildEnv.VITE_STAFF_REGISTER_UI,'1')
 assert.equal(disposable.buildEnv.VITE_STAFF_REGISTER_REHEARSAL,'0')
 assert.equal(disposable.buildEnv.VITE_REGISTER_CLOSEOUT_REHEARSAL,'1')
 assert.ok(!Object.keys(disposable.config.vars).some(name=>name.startsWith('UPT_STAFF_REGISTER_')))
 const candidate=Object.entries(disposable.config.vars).map(([name,text])=>({name,text,type:'plain_text'}))
 assert.throws(()=>verifyWritableMainBindings({previous:[],candidate}),/RUNTIME_VARIABLE_MISMATCH/)
})

test('Staff-only pilot dry run cannot alter ordinary publish or enable Admin cash closeout',()=>{
 const ordinary=writableMainReleaseProfile(),combined=disposableMainRegisterProfile(),pilot=staffOnlyMainTrialDryRunProfile()
 assert.equal(pilot.config.name,'uptilldawn-main-staff-trial-dry-run')
 assert.notEqual(pilot.config.name,ordinary.config.name)
 assert.notEqual(pilot.config.name,combined.config.name)
 assert.equal(pilot.config.workers_dev,false)
 assert.equal(pilot.config.preview_urls,false)
 assert.equal(pilot.config.vars.SUPABASE_ANON_KEY,'sb_publishable_signed_register_fixture')
 assert.equal(pilot.buildEnv.VITE_STAFF_REGISTER_UI,'1')
 assert.equal(pilot.buildEnv.VITE_STAFF_REGISTER_REHEARSAL,'0')
 assert.equal(pilot.buildEnv.VITE_REGISTER_CLOSEOUT_REHEARSAL,'0')
 assert.ok(!Object.keys(pilot.config.vars).some(name=>name.startsWith('UPT_STAFF_REGISTER_')))
 assert.equal(ordinary.buildEnv.VITE_STAFF_REGISTER_UI,'0')
 const candidate=Object.entries(pilot.config.vars).map(([name,text])=>({name,text,type:'plain_text'}))
 assert.throws(()=>verifyWritableMainBindings({previous:[],candidate}),/RUNTIME_VARIABLE_MISMATCH/)
})

test('managed Maker GitHub can be provisioned on canonical Main only, with the key as an encrypted binding',()=>{
 const profile=writableMainReleaseProfile()
 const previous=[{name:'MAKER_GITHUB_APP_ID',type:'plain_text',text:'81'},
  {name:'MAKER_GITHUB_INSTALLATION_ID',type:'plain_text',text:'82'},{name:'MAKER_GITHUB_PRIVATE_KEY',type:'secret_text'},
  {name:'GEOAPIFY_API_KEY',type:'secret_text'}]
 const makerVars={MAKER_GITHUB_APP_ID:'11',MAKER_GITHUB_INSTALLATION_ID:'22',MAKER_GITHUB_ENVIRONMENT:'main'}
 const secretNames=['MAKER_GITHUB_PRIVATE_KEY']
 const rollout=planWritableMainVars(previous,profile,secretNames,makerVars)
 assert.deepEqual({...rollout},makerVars)
 const candidate=[previous[2],previous[3],...Object.entries({...profile.config.vars,...rollout}).map(([name,text])=>({name,text,type:'plain_text'}))]
 assert.equal(verifyWritableMainBindings({previous,candidate,profile,secretNames,makerVars}),true)
 assert.throws(()=>planWritableMainVars(previous,profile,secretNames,{...makerVars,MAKER_GITHUB_ENVIRONMENT:'production'}),/MAKER_GITHUB_SCOPE/)
 assert.throws(()=>planWritableMainVars(previous,profile,[],makerVars),/MAKER_GITHUB_SCOPE/)
 assert.throws(()=>planWritableMainVars(previous,profile,secretNames,{}),/MAKER_GITHUB_SCOPE/)
 assert.throws(()=>verifyWritableMainBindings({previous,candidate:candidate.map(row=>row===previous[2]?{...row,type:'plain_text'}:row),profile,secretNames,makerVars}),/MISSING_OPTIONAL_SECRET/)
 assert.ok(Object.keys(profile.buildEnv).every(name=>!name.includes('MAKER_GITHUB')))
})
