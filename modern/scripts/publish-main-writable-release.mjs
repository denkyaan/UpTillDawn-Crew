import {execFileSync} from 'node:child_process'
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {relative,resolve} from 'node:path'
import {inspectMainRollbackTarget} from '../../scripts/main-rollback-target.mjs'
import {sha256Bytes,parseMainStandaloneAssetEvidence} from './main-standalone-asset-evidence.mjs'
import {parseVersionUpload,verifyUploadArtifact} from './main-standalone-upload-only.mjs'
import {planWritableMainVars,writableMainReleaseProfile,verifyWritableMainBindings} from './main-writable-release-profile.mjs'

import {assertMainDrawerSchema,mainDrawerReleaseRequested} from './main-ordinary-drawer-release.mjs'
import {mainMakerGitHubInputs,mainMakerGitHubRelease,verifyMainMakerGitHubRead} from './main-managed-github-release.mjs'

const modern=resolve(import.meta.dirname,'..')
const root=resolve(modern,'..')
const output=resolve(root,'test-results/main-writable-release')
const dist=resolve(modern,'dist')
const requireMatch=(ok,code)=>{if(!ok)throw Error('MAIN_WRITABLE_PUBLISH_'+code)}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const alignment=(before,after)=>before.versionId===after.versionId&&before.deploymentId===after.deploymentId&&before.scriptEtag===after.scriptEtag

async function publish(){
 const {GITHUB_EVENT_NAME:event,GITHUB_REF:ref,GITHUB_REPOSITORY:repo,QA_VALIDATED_SHA:sha,
  CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=process.env
 requireMatch((event==='workflow_run'||(event==='push'&&process.env.GITHUB_SHA===sha))&&ref==='refs/heads/main'&&repo==='denkyaan/UpTillDawn-Crew'&&
  /^[a-f0-9]{40}$/.test(sha??'')&&/^[a-f0-9]{32}$/i.test(account??'')&&
  typeof token==='string'&&token.length>15&&!/[\s\x00-\x1f\x7f]/.test(token),'SCOPE')
 function requireCurrentMain(){
  const checkout=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
  const upstream=execFileSync('gh',['api','/repos/denkyaan/UpTillDawn-Crew/git/ref/heads/main','--jq','.object.sha'],{encoding:'utf8'}).trim()
  requireMatch(checkout===sha&&upstream===sha,'MAIN_ADVANCED')
 }
 requireCurrentMain()
 const profile=writableMainReleaseProfile(undefined,{ordinaryDrawer:mainDrawerReleaseRequested(process.env)})
 const {config}=profile
 const receipt=JSON.parse(readFileSync(resolve(output,'receipt.json'),'utf8'))
 requireMatch(receipt?.disposableRegister===undefined&&receipt?.staffPilotDryRun===undefined&&receipt?.staffTrialScoped===undefined&&receipt?.validatedSha===sha&&receipt.worker===config.name&&receipt.writes===true&&receipt.dryRunOnly===true&&
  receipt.versionUploaded===false&&receipt.trafficChanged===false&&receipt.configSha256===sha256Bytes(JSON.stringify(config))&&
  parseMainStandaloneAssetEvidence(receipt.assetManifest,receipt.assetsSha256),'ARTIFACT')
 const workerBytes=readFileSync(resolve(output,'worker.js'))
 function walk(dir){
  return readdirSync(dir).flatMap(name=>{
   const path=resolve(dir,name),stat=lstatSync(path)
   requireMatch(stat.isFile()||stat.isDirectory(),'ASSET_TYPE')
   return stat.isDirectory()?walk(path):[[relative(dist,path),sha256Bytes(readFileSync(path))]]
  })
 }
 verifyUploadArtifact({candidate:{assetManifest:receipt.assetManifest,assetsSha256:receipt.assetsSha256,bundleSha256:receipt.workerSha256}},
  new Map(walk(dist)),workerBytes)
 // Never change cloud traffic until the exact Main database can serve the
 // ordinary cashier contract. This anon boolean does not touch app records.
 const schemaResponse=await fetch(config.vars.SUPABASE_URL+'/rest/v1/rpc/upt_ordinary_staff_cashier_ready',{
  method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),headers:{apikey:config.vars.SUPABASE_ANON_KEY,Accept:'application/json'},
 })
 requireMatch(schemaResponse.ok&&await schemaResponse.json()===true,'CASHIER_SCHEMA')
 await assertMainDrawerSchema(profile)
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/uptilldawn-main'
 async function control(path,body){
  const res=await fetch(endpoint+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined})
  requireMatch(res.ok,'CONTROL_PLANE_HTTP_'+res.status)
  const data=await res.json()
  requireMatch(data?.success===true,'CONTROL_PLANE_REFUSED')
  return data.result
 }
 const baseline=await inspectMainRollbackTarget({account,token})
 const prior=await control('/versions/'+baseline.versionId)
 // The app build never gets a provider key. Only the server-side version
 // upload can set it, together with the exact code; no separate secret deploy.
 const geoKey=process.env.MAIN_GEOAPIFY_API_KEY?.trim()||''
 const maker=mainMakerGitHubRelease(process.env)
 const makerVars=maker?{MAKER_GITHUB_ENVIRONMENT:'main',MAKER_GITHUB_APP_ID:maker.appId,MAKER_GITHUB_INSTALLATION_ID:maker.installationId}:{}
 const runtimeSecrets={...(geoKey?{GEOAPIFY_API_KEY:geoKey}:{}),...(maker?{MAKER_GITHUB_PRIVATE_KEY:maker.privateKey}:{})}
 const secretNames=Object.keys(runtimeSecrets)
 if(maker){
  await verifyMainMakerGitHubRead(maker,sha)
  console.log('MAIN_MAKER_GITHUB_READ_VERIFIED')
 }
 requireMatch(!geoKey||geoKey.length<=512&&!/[\s\x00-\x1f\x7f]/.test(geoKey),'GEOAPIFY_SECRET_FORMAT')
 // Keep the live version's settings rather than inheriting the most recent
 // inactive upload, which may include the rehearsal-only read barrier.
 const rolloutVars=planWritableMainVars(prior.resources?.bindings,profile,secretNames,makerVars)

 const subdomain=await control('/subdomain')
 requireMatch(subdomain?.enabled===true&&subdomain.previews_enabled===false,'PUBLIC_ROUTE_STATE')
 let versionId
 const tmp=mkdtempSync(resolve(modern,'.wrangler-standalone-publishing-'))
 try{
  const bundle=resolve(tmp,'bundle')
  mkdirSync(bundle,{mode:0o700})
  const entry=resolve(bundle,'worker.js')
  writeFileSync(entry,workerBytes,{mode:0o600})
  const configPath=resolve(tmp,'wrangler.json')
  const wranglerOutput=resolve(tmp,'wrangler.jsonl')
  const secretsPath=resolve(tmp,'runtime-secrets.json')
  if(secretNames.length)writeFileSync(secretsPath,JSON.stringify(runtimeSecrets),{mode:0o600})
  const {$schema,...rest}=config
  writeFileSync(configPath,JSON.stringify({...rest,main:entry,vars:{...rolloutVars,...rest.vars},keep_vars:false,assets:{...rest.assets,directory:dist}}),{mode:0o600})
  requireCurrentMain()
  execFileSync(process.execPath,[resolve(modern,'node_modules/wrangler/bin/wrangler.js'),'versions','upload','--config',configPath,
   ...(secretNames.length?['--secrets-file',secretsPath]:[]),
   '--no-bundle','--tag','main-writable-'+sha.slice(0,12)],{cwd:modern,encoding:'utf8',timeout:150000,
   maxBuffer:4*1024*1024,env:{...Object.fromEntries(Object.entries(process.env).filter(([name])=>name!=='MAIN_GEOAPIFY_API_KEY'&&!mainMakerGitHubInputs.includes(name))),
    CI:'true',WRANGLER_SEND_METRICS:'false',WRANGLER_OUTPUT_FILE_PATH:wranglerOutput}})
  versionId=parseVersionUpload(readFileSync(wranglerOutput,'utf8'),config.name)
 }finally{rmSync(tmp,{recursive:true,force:true})}
 requireMatch(uuid.test(versionId)&&versionId!==baseline.versionId,'NEW_VERSION')
 const candidate=await control('/versions/'+versionId)
 requireMatch(candidate?.id===versionId&&candidate.resources?.script.handlers?.includes('fetch')&&
  candidate.resources?.script_runtime?.compatibility_date?.slice(0,10)===config.compatibility_date,'VERSION_METADATA')
 verifyWritableMainBindings({previous:prior.resources?.bindings,candidate:candidate.resources?.bindings,profile,secretNames,makerVars})
 requireMatch(alignment(baseline,await inspectMainRollbackTarget({account,token,expectedVersion:baseline.versionId})),'ACTIVE_VERSION_DRIFT')
 const prepublishSubdomain=await control('/subdomain')
 requireMatch(prepublishSubdomain?.enabled===subdomain.enabled&&prepublishSubdomain?.previews_enabled===subdomain.previews_enabled,'ROUTE_DRIFT')
 console.log('MAIN_WRITABLE_VERSION_STAGED '+JSON.stringify({sha,bindingsRetained:true,priorVersionRetained:true,trafficChanged:false}))
 await assertMainDrawerSchema(profile)
 requireCurrentMain()
 // Exactly one write to the deployment endpoint. Never upload via wrangler deploy,
 // delete apps, or modify databases. Read actual state after ambiguous responses.
 let deployProblem
 try{await control('/deployments',{strategy:'percentage',versions:[{version_id:versionId,percentage:100}]})}
 catch(error){deployProblem=error}
 let active
 for(let attempt=0;attempt<5;attempt++){
  try{active=await inspectMainRollbackTarget({account,token,expectedVersion:versionId});break}
  catch{if(attempt<4)await new Promise(resolve=>setTimeout(resolve,2000))}
 }
 if(!active&&deployProblem)throw deployProblem
 requireMatch(active?.versionId===versionId&&active.percentage===100,'ACTIVE_VERSION_UNCONFIRMED')
 requireMatch((await control('/versions/'+baseline.versionId))?.id===baseline.versionId,'ROLLBACK_VERSION_UNCONFIRMED')
 console.log('MAIN_WRITABLE_DEPLOYED '+JSON.stringify({sha,standalone:true,writes:true,traffic:100,priorVersionRetained:true,temporaryAppDeleted:false,productionTouched:false}))
}
try{await publish()}catch(error){
 console.error(/^MAIN_(WRITABLE|ROLLBACK|INACTIVE_UPLOAD)_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'MAIN_WRITABLE_PUBLISH_UNCONFIRMED')
 process.exitCode=1
}
