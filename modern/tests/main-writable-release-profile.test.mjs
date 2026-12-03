import test from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_ORIGIN, MAIN_QA_DATABASE, PRODUCTION_DATABASE, runtimeForRequest} from '../src/api/runtime-scope.ts'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'
import {writableMainReleaseProfile,verifyWritableMainBindings} from '../scripts/main-writable-release-profile.mjs'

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
