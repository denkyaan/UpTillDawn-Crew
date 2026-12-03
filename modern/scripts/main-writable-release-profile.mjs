import {MAIN_ORIGIN,MAIN_QA_DATABASE,nativeRuntimeScope} from '../src/api/runtime-scope.ts'
import {releaseTopology} from './standalone-release-plan.mjs'

const fail=code=>{throw Error('MAIN_WRITABLE_RELEASE_'+code)}

// This creates a *build profile*, not a deployment. Native integration paths
// stay available, but still enforce their normal credentials/settings checks.
export function writableMainReleaseProfile(topology=releaseTopology()){
 const base=topology.main
 if(!base||topology.mainExistingName!=='uptilldawn-main'||topology.mainOrigin!==MAIN_ORIGIN||
    base.services||base.vars?.SUPABASE_URL!==MAIN_QA_DATABASE||
    !base.vars.SUPABASE_ANON_KEY?.startsWith('sb_publishable_')||
    base.vars.UPT_MIGRATION_NATIVE_AUTH_ENABLED!=='true'||
    base.vars.UPT_MIGRATION_RUNTIME_TARGET!=='main-standalone'||
    base.vars.UPT_MIGRATION_ALLOW_WRITES!=='false'||
    base.vars.UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY!==undefined)fail('PROFILE_SCOPE')
 const config={...base,name:topology.mainExistingName,workers_dev:true,preview_urls:false,
  vars:{...base.vars,UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_OAUTH_ENABLED:'true',
   UPT_MIGRATION_SCANNING_ENABLED:'true',UPT_MIGRATION_EMAIL_CALLBACK_READY:'false'}}
 // Alternate-origin callbacks remain forbidden; canonical Main callbacks work
 // without this flag. No auth bridge to the previous Main is allowed.
 const scope=nativeRuntimeScope(config.vars)
 if(!scope?.standalone||scope.requestOrigin!==MAIN_ORIGIN||scope.appOrigin!==MAIN_ORIGIN)fail('RUNTIME_SCOPE')
 return {config,buildEnv:{
  VITE_SUPABASE_URL:config.vars.SUPABASE_URL,VITE_SUPABASE_ANON_KEY:config.vars.SUPABASE_ANON_KEY,
  VITE_MIGRATION_ALLOW_WRITES:config.vars.UPT_MIGRATION_ALLOW_WRITES,
  VITE_MIGRATION_SCANNING_ENABLED:config.vars.UPT_MIGRATION_SCANNING_ENABLED
 }}
}

// Comparing names and types does not read or export existing secret values.
export function verifyWritableMainBindings({previous,candidate,profile=writableMainReleaseProfile()}){
 if(!Array.isArray(previous)||!Array.isArray(candidate))fail('BINDINGS')
 const index=list=>{
  const out=new Map()
  for(const entry of list){
   if(typeof entry?.name!=='string'||typeof entry.type!=='string'||out.has(entry.name))fail('BINDINGS')
   out.set(entry.name,entry)
  }
  return out
 }
 const old=index(previous),next=index(candidate)
 for(const name of ['MAIN_AUTH','MAIN_AUTH_RUNTIME','UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY']){
  if(next.has(name))fail('LEGACY_OR_READ_ONLY_BINDING')
 }
 for(const [name,text] of Object.entries(profile.config.vars)){
  const entry=next.get(name)
  if(entry?.type!=='plain_text'||entry.text!==text)fail('RUNTIME_VARIABLE_MISMATCH')
 }
 for(const [name,entry] of old){
  if(['MAIN_AUTH','MAIN_AUTH_RUNTIME','UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY'].includes(name)||Object.hasOwn(profile.config.vars,name))continue
  const retained=next.get(name)
  if(retained?.type!==entry.type)fail('CONFIG_NOT_RETAINED')
  if((entry.type==='plain_text'||entry.type==='json')&&
     (entry.type==='plain_text'?retained.text!==entry.text:JSON.stringify(retained.json)!==JSON.stringify(entry.json)))fail('CONFIG_NOT_RETAINED')
 }
 return true
}
