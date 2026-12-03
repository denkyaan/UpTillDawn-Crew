import {execFileSync} from 'node:child_process'
import {inspectMainRollbackTarget,inspectTemporaryMainTarget} from '../../scripts/main-rollback-target.mjs'
import {writableMainReleaseProfile,verifyWritableMainBindings} from './main-writable-release-profile.mjs'

const oldMain='uptilldawn-main'
const temporary='uptilldawn-modern-main'
const requireMatch=(x,code)=>{if(!x)throw Error('MAIN_RETIRE_'+code)}
const same=(a,b)=>a.versionId===b.versionId&&a.deploymentId===b.deploymentId&&a.scriptEtag===b.scriptEtag
const ready='UPT_MIGRATION_EMAIL_CALLBACK_READY'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

async function retire(){
 const {GITHUB_EVENT_NAME:event,GITHUB_REF:ref,GITHUB_REPOSITORY:repo,GITHUB_SHA:sha,
  CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=process.env
 requireMatch(event==='push'&&ref==='refs/heads/main'&&repo==='denkyaan/UpTillDawn-Crew'&&
  /^[a-f0-9]{40}$/.test(sha??'')&&/^[a-f0-9]{32}$/i.test(account??'')&&
  typeof token==='string'&&token.length>15&&!/[\s\x00-\x1f\x7f]/.test(token),'SCOPE')
 function requireCurrentMain(){
  const checkout=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
  const upstream=execFileSync('gh',['api','/repos/denkyaan/UpTillDawn-Crew/git/ref/heads/main','--jq','.object.sha'],{encoding:'utf8'}).trim()
  requireMatch(checkout===sha&&upstream===sha,'MAIN_ADVANCED')
 }
 requireCurrentMain()
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers'
 const tempPath='/scripts/'+temporary
 const mainPath='/scripts/'+oldMain
 async function control(path,method='GET'){
  return fetch(endpoint+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
 }
 async function metadata(path,step){
  const res=await control(path)
  requireMatch(res.ok,step+'_HTTP_'+res.status)
  const data=await res.json()
  requireMatch(data?.success===true,step+'_REFUSED')
  return data
 }
 const options={account,token}
 const main=await inspectMainRollbackTarget(options)
 const tmp=await inspectTemporaryMainTarget(options)
 const {result:live}=await metadata(mainPath+'/versions/'+main.versionId,'MAIN_PROFILE')
 const {result:history}=await metadata(mainPath+'/deployments','MAIN_HISTORY')
 requireMatch(history?.deployments?.[0]?.id===main.deploymentId,'MAIN_HISTORY_DRIFT')
 const previous=history.deployments?.[1]?.versions
 requireMatch(Array.isArray(previous)&&previous.length===1&&previous[0].percentage===100&&
  uuid.test(previous[0].version_id??'')&&previous[0].version_id!==main.versionId,'ROLLBACK_UNVERIFIED')
 const {result:prior}=await metadata(mainPath+'/versions/'+previous[0].version_id,'ROLLBACK')
 requireMatch(prior?.id===previous[0].version_id&&prior.resources?.script.handlers?.includes('fetch'),'ROLLBACK_UNVERIFIED')
 const liveBindings=live.resources?.bindings
 const priorBindings=prior.resources?.bindings
 verifyWritableMainBindings({previous:priorBindings,candidate:liveBindings})
 const refersToTemporary=x=>JSON.stringify(x)?.includes(temporary)
 requireMatch(!liveBindings.some(refersToTemporary)&&!priorBindings.some(refersToTemporary),'MAIN_DEPENDS_ON_TEMPORARY')
 requireMatch(!priorBindings.some(b=>b.name===ready&&(b.type!=='plain_text'||b.text!=='false')),'TEMPORARY_MAIL_CALLBACK_POSSIBLE')
 const {result:tm}=await metadata(tempPath+'/versions/'+tmp.versionId,'TEMPORARY_VERSION')
 let bindings=tm.resources?.bindings
 const handlers=tm.resources?.script.handlers
 requireMatch(Array.isArray(handlers)&&handlers.includes('fetch'),'TEMPORARY_NO_FETCH_HANDLER')
 if(!Array.isArray(bindings)){
  // Some old uploads expose bindings only in settings. That view is safe
  // to use only when the latest uploaded version is also the active one.
  const {result:versions}=await metadata(tempPath+'/versions','TEMPORARY_VERSIONS')
  const latest=(Array.isArray(versions)?versions:versions?.items)?.[0]
  requireMatch(latest?.id===tmp.versionId,'TEMPORARY_ACTIVE_BINDINGS_UNAVAILABLE')
  const {result:settings}=await metadata(tempPath+'/settings','TEMPORARY_SETTINGS')
  bindings=settings?.bindings
 }
 requireMatch(Array.isArray(bindings),'TEMPORARY_ACTIVE_BINDINGS_UNAVAILABLE')
 // A Worker framework exposes router methods on its default export. Those
 // are not event entrypoints. Only actual runtime events may imply sources.
 const nonHttpEvents=new Set(['queue','email','tail','trace','alarm','connect',
  'webSocketMessage','webSocketClose','webSocketError','test'])
 const observed=handlers.filter(x=>nonHttpEvents.has(x))
 console.log('MAIN_RETIRE_RUNTIME_SUMMARY '+JSON.stringify({
  handlerCount:handlers.length,nonHttpEvents:observed,bindingCount:bindings.length
 }))
 requireMatch(observed.length===0,'TEMPORARY_HAS_NON_HTTP_TRIGGER')
 const vars=Object.fromEntries(bindings.filter(x=>x.type==='plain_text').map(x=>[x.name,x.text]))
 requireMatch(vars.UPT_MIGRATION_RUNTIME_TARGET==='main-qa'&&vars.UPT_MIGRATION_ALLOW_WRITES==='false'&&
  vars.SUPABASE_URL===writableMainReleaseProfile().config.vars.SUPABASE_URL&&
  vars.UPT_MIGRATION_NATIVE_AUTH_ENABLED==='false','TEMPORARY_NOT_READONLY_QA')
 const allowedText=new Set(['SUPABASE_URL','SUPABASE_ANON_KEY','UPT_MIGRATION_RUNTIME_TARGET',
  'UPT_MIGRATION_NATIVE_AUTH_ENABLED','UPT_MIGRATION_ALLOW_WRITES','UPT_MIGRATION_SCANNING_ENABLED',
  'UPT_MIGRATION_OAUTH_ENABLED',ready])
 requireMatch(bindings.every(b=>
  (b.type==='plain_text'&&allowedText.has(b.name))||
  (b.type==='ai'&&b.name==='AI')||(b.type==='assets'&&b.name==='ASSETS')||
  (b.type==='service'&&b.name==='MAIN_AUTH_RUNTIME'&&b.service===oldMain)),'TEMPORARY_HAS_UNKNOWN_BINDINGS')
 requireMatch([vars.UPT_MIGRATION_SCANNING_ENABLED,vars.UPT_MIGRATION_OAUTH_ENABLED,vars[ready]]
  .every(v=>v===undefined||v==='false'),'TEMPORARY_HAS_ACTIVE_INTEGRATION')
 const [{result:secrets},{result:triggers},{result:domains},{result:subdomain}]=await Promise.all([
  metadata(tempPath+'/secrets','TEMPORARY_SECRETS'),metadata(tempPath+'/schedules','TEMPORARY_SCHEDULES'),
  metadata('/domains?service='+temporary,'TEMPORARY_DOMAINS'),metadata(tempPath+'/subdomain','TEMPORARY_SUBDOMAIN')
 ])
 requireMatch(Array.isArray(secrets)&&secrets.length===0,'TEMPORARY_HAS_SECRETS')
 requireMatch(Array.isArray(triggers?.schedules)&&triggers.schedules.length===0,'TEMPORARY_HAS_SCHEDULES')
 requireMatch(Array.isArray(domains)&&domains.length===0,'TEMPORARY_HAS_DOMAINS')
 requireMatch(subdomain?.previews_enabled===false,'TEMPORARY_HAS_PREVIEWS')
 requireMatch(same(main,await inspectMainRollbackTarget({...options,expectedVersion:main.versionId})),'MAIN_DRIFT')
 requireMatch(same(tmp,await inspectTemporaryMainTarget({...options,expectedVersion:tmp.versionId})),'TEMPORARY_DRIFT')
 requireCurrentMain()
 // Default Cloudflare dependency protection remains enabled. Never force.
 const removed=await control(tempPath,'DELETE')
 requireMatch(removed.ok,'DELETE_HTTP_'+removed.status)
 let absent=false
 for(let i=0;i<5;i++){
  const res=await control(tempPath+'/settings')
  if(res.status===404){absent=true;break}
  if(i<4)await new Promise(resolve=>setTimeout(resolve,2000))
 }
 requireMatch(absent,'DELETE_UNCONFIRMED')
 requireMatch(same(main,await inspectMainRollbackTarget({...options,expectedVersion:main.versionId})),'MAIN_DRIFT_AFTER_DELETE')
 console.log('MAIN_TEMPORARY_RETIRED '+JSON.stringify({temporaryAppDeleted:true,mainUnchanged:true,priorVersionRetained:true,productionTouched:false,databaseTouched:false}))
}

try{await retire()}catch(error){
 console.error(/^MAIN_(RETIRE|ROLLBACK|WRITABLE_RELEASE)_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'MAIN_RETIRE_UNCONFIRMED')
 process.exitCode=1
}
