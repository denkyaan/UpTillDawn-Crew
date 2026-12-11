import {MAIN_ORIGIN,MAIN_QA_DATABASE,nativeRuntimeScope} from '../src/api/runtime-scope.ts'
import {releaseTopology} from './standalone-release-plan.mjs'

const fail=code=>{throw Error('MAIN_WRITABLE_RELEASE_'+code)}
const excluded=new Set(['MAIN_AUTH','MAIN_AUTH_RUNTIME','UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY'])
const pilot=name=>name.startsWith('UPT_STAFF_REGISTER_')
function indexReleaseBindings(list){
 if(!Array.isArray(list))fail('BINDINGS')
 const out=new Map()
 for(const entry of list){
  if(typeof entry?.name!=='string'||typeof entry.type!=='string'||out.has(entry.name))fail('BINDINGS')
  out.set(entry.name,entry)
 }
 return out
}
function rejectPilot(bindings,code){
 for(const name of bindings.keys())if(pilot(name))fail(code)
}

// Production/pilot settings never enter this Main-only publication path.
const allowedReleaseSecrets=new Set(['GEOAPIFY_API_KEY','MAKER_GITHUB_PRIVATE_KEY'])
const makerReleaseVars=['MAKER_GITHUB_APP_ID','MAKER_GITHUB_INSTALLATION_ID','MAKER_GITHUB_ENVIRONMENT']
function checkedSecretNames(secretNames){
 if(!Array.isArray(secretNames)||new Set(secretNames).size!==secretNames.length||secretNames.some(name=>!allowedReleaseSecrets.has(name)))fail('OPTIONAL_SECRET_SCOPE')
 return new Set(secretNames)
}
function checkedMakerVars(vars,secrets){
 const names=Object.keys(vars)
 if(!secrets.has('MAKER_GITHUB_PRIVATE_KEY')){
  if(names.length)fail('MAKER_GITHUB_SCOPE')
  return vars
 }
 const id=value=>typeof value==='string'&&/^[1-9]\d{0,19}$/.test(value)
 if(names.length!==makerReleaseVars.length||!makerReleaseVars.every(name=>Object.hasOwn(vars,name))||
   vars.MAKER_GITHUB_ENVIRONMENT!=='main'||!id(vars.MAKER_GITHUB_APP_ID)||!id(vars.MAKER_GITHUB_INSTALLATION_ID))
  fail('MAKER_GITHUB_SCOPE')
 return vars
}
export function planWritableMainVars(previous,profile=writableMainReleaseProfile(),secretNames=[],makerVars={}){
 const old=indexReleaseBindings(previous)
 rejectPilot(old,'LIVE_STAFF_REGISTER_PILOT')
 const secrets=checkedSecretNames(secretNames)
 const managed=checkedMakerVars(makerVars,secrets)
 const rolloutVars=Object.assign(Object.create(null),managed)
 for(const [name,binding] of old){
  if(excluded.has(name)||Object.hasOwn(profile.config.vars,name)||secrets.has(name)||Object.hasOwn(managed,name))continue
  if(binding.type==='plain_text'){
   if(typeof binding.text!=='string')fail('LIVE_VAR_NOT_READABLE')
   rolloutVars[name]=binding.text
  }else if(binding.type==='json'){
   if(!Object.hasOwn(binding,'json'))fail('LIVE_VAR_NOT_READABLE')
   rolloutVars[name]=binding.json
  }
 }
 return rolloutVars
}

// This creates a *build profile*, not a deployment. Native integration paths
// stay available, but still enforce their normal credentials/settings checks.
export function writableMainReleaseProfile(topology=releaseTopology(),{ordinaryDrawer=false}={}){
 if(typeof ordinaryDrawer!=='boolean')fail('DRAWER_FLAG')
 const base=topology.main
 if(!base||topology.mainExistingName!=='uptilldawn-main'||topology.mainOrigin!==MAIN_ORIGIN||
    base.services||base.vars?.SUPABASE_URL!==MAIN_QA_DATABASE||
    !base.vars.SUPABASE_ANON_KEY?.startsWith('sb_publishable_')||
    base.vars.UPT_MIGRATION_NATIVE_AUTH_ENABLED!=='true'||
    base.vars.UPT_MIGRATION_RUNTIME_TARGET!=='main-standalone'||
    base.vars.UPT_MIGRATION_ALLOW_WRITES!=='false'||
    base.vars.UPT_MIGRATION_INACTIVE_PREVIEW_READ_ONLY!==undefined||Object.keys(base.vars).some(pilot))fail('PROFILE_SCOPE')
 const config={...base,name:topology.mainExistingName,workers_dev:true,preview_urls:false,
  vars:{...base.vars,UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_OAUTH_ENABLED:'true',
   UPT_MIGRATION_SCANNING_ENABLED:'true',UPT_MIGRATION_EMAIL_CALLBACK_READY:'false',UPT_MAIN_OWN_REGISTER_ENABLED:'true',
   UPT_MAIN_ORDINARY_DRAWER_CLOSEOUT:ordinaryDrawer?'true':'false'}}
 // Alternate-origin callbacks remain forbidden; canonical Main callbacks work
 // without this flag. No auth bridge to the previous Main is allowed.
 const scope=nativeRuntimeScope(config.vars)
 if(!scope?.standalone||scope.requestOrigin!==MAIN_ORIGIN||scope.appOrigin!==MAIN_ORIGIN)fail('RUNTIME_SCOPE')
 return {config,buildEnv:{
  VITE_SUPABASE_URL:config.vars.SUPABASE_URL,VITE_SUPABASE_ANON_KEY:config.vars.SUPABASE_ANON_KEY,
  VITE_MIGRATION_ALLOW_WRITES:config.vars.UPT_MIGRATION_ALLOW_WRITES,
  VITE_MIGRATION_SCANNING_ENABLED:config.vars.UPT_MIGRATION_SCANNING_ENABLED,
  VITE_ORDINARY_DRAWER_CLOSEOUT:ordinaryDrawer?'1':'0',
  VITE_STAFF_REGISTER_UI:'0',VITE_ORDINARY_STAFF_REGISTER_UI:'1',VITE_STAFF_REGISTER_REHEARSAL:'0',VITE_REGISTER_CLOSEOUT_REHEARSAL:'0'
 }}
}

// A local-only bundle for rehearsing browser assets and the Worker together.
// It cannot be accepted by the ordinary Main publisher and knows no pilot
// actor, event or database entitlement. Those exist only in the fixture.
export function disposableMainRegisterProfile(){
 const baseline=writableMainReleaseProfile()
 const key='sb_publishable_signed_register_fixture'
 const config={...baseline.config,name:'uptilldawn-main-register-disposable',workers_dev:false,
  vars:{...baseline.config.vars,SUPABASE_ANON_KEY:key,UPT_MAIN_OWN_REGISTER_ENABLED:'false'}}
 return {config,buildEnv:{...baseline.buildEnv,VITE_SUPABASE_ANON_KEY:key,VITE_STAFF_REGISTER_UI:'1',VITE_ORDINARY_STAFF_REGISTER_UI:'0',VITE_REGISTER_CLOSEOUT_REHEARSAL:'1'}}
}

// Separate exact Staff-only test artifact for the scoped rollout path.
// Like the combined fixture, it has a nonworking public key and no grants.
export function staffOnlyMainTrialDryRunProfile(){
 const baseline=disposableMainRegisterProfile()
 return {config:{...baseline.config,name:'uptilldawn-main-staff-trial-dry-run'},
  buildEnv:{...baseline.buildEnv,VITE_REGISTER_CLOSEOUT_REHEARSAL:'0'}}
}

// Comparing names and types does not read or export existing secret values.
export function verifyWritableMainBindings({previous,candidate,profile=writableMainReleaseProfile(),secretNames=[],makerVars={}}){
 const old=indexReleaseBindings(previous),next=indexReleaseBindings(candidate)
 const secrets=checkedSecretNames(secretNames)
 const managed=checkedMakerVars(makerVars,secrets)
 rejectPilot(old,'LIVE_STAFF_REGISTER_PILOT')
 rejectPilot(next,'CANDIDATE_STAFF_REGISTER_PILOT')
 for(const name of excluded){
  if(next.has(name))fail('LEGACY_OR_READ_ONLY_BINDING')
 }
 for(const [name,text] of Object.entries({...profile.config.vars,...managed})){
  const entry=next.get(name)
  if(entry?.type!=='plain_text'||entry.text!==text)fail('RUNTIME_VARIABLE_MISMATCH')
 }
 for(const name of secrets)if(next.get(name)?.type!=='secret_text')fail('MISSING_OPTIONAL_SECRET')
 for(const [name,entry] of old){
  if(excluded.has(name)||Object.hasOwn(profile.config.vars,name)||secrets.has(name)||Object.hasOwn(managed,name))continue
  const retained=next.get(name)
  if(retained?.type!==entry.type)fail('CONFIG_NOT_RETAINED')
  if((entry.type==='plain_text'||entry.type==='json')&&
     (entry.type==='plain_text'?retained.text!==entry.text:JSON.stringify(retained.json)!==JSON.stringify(entry.json)))fail('CONFIG_NOT_RETAINED')
 }
 return true
}
