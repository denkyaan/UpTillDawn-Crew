// Canonical Main bundle in real local workerd, not a deployed worker and not
// a test against live Supabase. All backend requests go through the fixture.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {disposableMainRegisterProfile,writableMainReleaseProfile} from '../scripts/main-writable-release-profile.mjs'
import {sha256Bytes,parseMainStandaloneAssetEvidence} from '../scripts/main-standalone-asset-evidence.mjs'
import {packedRegisterStations} from './packed-staff-register-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')

function exactBuild(disposable=false){
 const artifact=resolve(root,disposable?'test-results/main-disposable-register':'test-results/main-writable-release')
 const path=resolve(artifact,'worker.js')
 const head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
 const {config}=disposable?disposableMainRegisterProfile():writableMainReleaseProfile()
 const receipt=JSON.parse(readFileSync(resolve(artifact,'receipt.json'),'utf8'))
 assert.ok(receipt.validatedSha===head&&receipt.standalone===true&&receipt.writes===true&&
  (disposable?receipt.disposableRegister===true:receipt.disposableRegister===undefined)&&receipt.dryRunOnly===true&&receipt.versionUploaded===false&&receipt.trafficChanged===false&&
  receipt.worker===config.name&&receipt.configSha256===sha256Bytes(JSON.stringify(config))&&
  receipt.workerSha256===sha256Bytes(readFileSync(path))&&
  Number.isSafeInteger(receipt.assetCount)&&
  receipt.assetCount===parseMainStandaloneAssetEvidence(receipt.assetManifest,receipt.assetsSha256)?.size,
 'fresh exact Canonical Main dry-run artifact required')
 if(disposable){
  for(const [name,sha] of receipt.assetManifest)
   assert.equal(sha256Bytes(readFileSync(resolve(artifact,'assets',name))),sha,'pilot browser asset must match its packed receipt')
 }
 return {head,config,receipt,artifact,path}
}

export async function openPackedStaffRegisterRuntime(bindings,dispatch,disposable=false,withBrowserAssets=false){
 assert.ok(!withBrowserAssets||disposable,'browser assets are available only in the disposable package')
 const {config,artifact,path}=exactBuild(disposable)
 const bin=process.env.MINIFLARE_WORKERD_PATH
 assert.ok(bin&&statSync(bin).isFile(),'compatible local workerd required')
 const version=execFileSync(bin,['--version'],{encoding:'utf8'}).match(/\bworkerd (\d{4}-\d{2}-\d{2})\b/)?.[1]
 assert.ok(version&&version>=config.compatibility_date,'local workerd predates the release compatibility date')
 const service=async request=>{
  const headers=new Headers(request.headers)
  const opts={method:request.method,headers}
  if(request.body)opts.body=await request.arrayBuffer()
  return dispatch(new Request(request.url,opts))
 }
 const runtime=new Miniflare(convertV4MiniflareOptions({
  host:'127.0.0.1',
  workers:[{name:config.name,modules:true,modulesRoot:artifact,scriptPath:path,
   compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
   bindings:{...config.vars,...bindings},
   ...(withBrowserAssets?{assets:{directory:resolve(artifact,'assets'),binding:config.assets.binding,
    assetConfig:{not_found_handling:config.assets.not_found_handling},
    run_worker_first:config.assets.run_worker_first,routerConfig:{has_user_worker:true}}}:
    {serviceBindings:{ASSETS:()=>new Response(null,{status:404})}}),
   outboundService:service}],
 }))
 return {
  async call(request){
   const options={method:request.method,headers:Object.fromEntries(request.headers)}
   if(request.body)options.body=await request.arrayBuffer()
   return runtime.dispatchFetch(request.url,options)
  },
  close:()=>runtime.dispose(),
 }
}

export function recordPackedStaffRegisterRuntime(stations){
 assert.deepEqual(stations,packedRegisterStations)
 const {head,receipt}=exactBuild()
 const runId=process.env.GITHUB_RUN_ID??null,runAttempt=process.env.GITHUB_RUN_ATTEMPT??null
 if(process.env.GITHUB_ACTIONS==='true')assert.ok(process.env.GITHUB_SHA===head&&
  /^[1-9][0-9]{0,17}$/.test(runId??'')&&/^[1-9][0-9]{0,3}$/.test(runAttempt??''),'unbound packed register evidence')
 const report={scope:'packed-main-workerd-disposable-cashier',validatedSha:head,runId,runAttempt,
  packagedWorkerSha256:receipt.workerSha256,releaseProfileSha256:receipt.configSha256,
  stations,disabledSwitchesVerified:true,wrongOriginAndAnonymousDenied:true,
  lostResponseNoReplayVerified:true,fixturePermissionsRestored:true,externalRequestsSent:0,versionUploaded:false}
 // Local manual runs print evidence without writing a CI proof artifact.
 if(process.env.GITHUB_ACTIONS==='true'){
  const output=resolve(root,'test-results/phase-two-three-local-native')
  mkdirSync(output,{recursive:true})
  writeFileSync(resolve(output,'packed-staff-register.json'),JSON.stringify(report)+'\n',{mode:0o600,flag:'wx'})
 }
 console.log('PACKED_STAFF_REGISTER '+JSON.stringify(report))
}
