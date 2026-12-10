import {execFileSync} from 'node:child_process'
import {lstatSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {relative,resolve} from 'node:path'
import {disposableMainRegisterProfile,staffOnlyMainTrialDryRunProfile,writableMainReleaseProfile} from './main-writable-release-profile.mjs'
import {assertMainDrawerSchema,mainDrawerReleaseRequested} from './main-ordinary-drawer-release.mjs'
import {scopedMainStaffTrialProfile} from './main-staff-trial-stage.mjs'
import {sha256Bytes,parseMainStandaloneAssetEvidence} from './main-standalone-asset-evidence.mjs'

const modern=resolve(import.meta.dirname,'..')
const root=resolve(modern,'..')
const args=process.argv.slice(2)
const disposable=args.length===1&&args[0]==='--disposable-register'
const staffPilot=args.length===1&&args[0]==='--staff-pilot-dry-run'
const scoped=args.length===2&&args[0]==='--scoped-staff-pilot-prepare'
const fixture=disposable||staffPilot||scoped
if(args.length&&!fixture)throw Error('MAIN_WRITABLE_WRONG_ARGUMENTS')
const output=resolve(root,scoped?'test-results/main-scoped-staff-trial':staffPilot?'test-results/main-staff-trial-dry-run':
 disposable?'test-results/main-disposable-register':'test-results/main-writable-release')
const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
if(!/^[a-f0-9]{40}$/.test(sha)||process.env.QA_VALIDATED_SHA!==sha)throw Error('MAIN_WRITABLE_WRONG_SHA')
if((fixture||process.env.GITHUB_ACTIONS==='true')&&
   execFileSync('git',['status','--porcelain','--untracked-files=no'],{cwd:root,encoding:'utf8'}).trim())
 throw Error('MAIN_WRITABLE_DIRTY_CHECKOUT')
const profile=scoped?scopedMainStaffTrialProfile(JSON.parse(readFileSync(args[1],'utf8'))):staffPilot?staffOnlyMainTrialDryRunProfile():disposable?disposableMainRegisterProfile():writableMainReleaseProfile(undefined,{ordinaryDrawer:mainDrawerReleaseRequested(process.env)})
const {config,buildEnv}=profile
if(!fixture)await assertMainDrawerSchema(profile)
const withoutCloudCredentials=Object.fromEntries(Object.entries(process.env)
 .filter(([name])=>!name.startsWith('VITE_')&&!name.startsWith('CLOUDFLARE_')&&name!=='CF_API_TOKEN'))
const env={...withoutCloudCredentials,...buildEnv,WRANGLER_SEND_METRICS:'false'}
const tmp=mkdtempSync(resolve(modern,'.wrangler-standalone-writable-'))
const dist=fixture?resolve(output,'assets'):resolve(modern,'dist')
function assets(dir){
 return readdirSync(dir).sort().flatMap(name=>{
  const path=resolve(dir,name),stat=lstatSync(path)
  if(stat.isDirectory())return assets(path)
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('MAIN_WRITABLE_ASSET_TYPE')
  return [[relative(dist,path),sha256Bytes(readFileSync(path))]]
 })
}
try{
 // The practice build never overwrites the ordinary publishable dist or
 // release receipt, even if they already exist in the same checkout.
 execFileSync('npm',['run','build',...(fixture?['--','--outDir',dist,'--emptyOutDir']:[])],{cwd:modern,env,stdio:'inherit',timeout:240000})
 const file=resolve(tmp,'wrangler.json')
 const entry=resolve(modern,config.main)
 const concrete={...config,main:entry,assets:{...config.assets,directory:dist}}
 writeFileSync(file,JSON.stringify(concrete),{mode:0o600})
 execFileSync(process.execPath,[resolve(modern,'node_modules/wrangler/bin/wrangler.js'),
  'deploy','--dry-run','--config',file,'--outdir',resolve(tmp,'bundle')],{cwd:modern,env,stdio:'inherit',timeout:90000})
 const worker=readFileSync(resolve(tmp,'bundle/worker.js'))
 const manifest=assets(dist), assetsSha256=sha256Bytes(JSON.stringify(manifest))
 if(worker.length<1024||!manifest.some(([f])=>f==='index.html')||
    !parseMainStandaloneAssetEvidence(manifest,assetsSha256))throw Error('MAIN_WRITABLE_ARTIFACT_INVALID')
 mkdirSync(output,{recursive:true})
 const receipt={validatedSha:sha,worker:config.name,standalone:true,writes:true,dryRunOnly:true,
  ...(disposable?{disposableRegister:true}:{}),
  ...(staffPilot?{staffPilotDryRun:true,deploymentAllowed:false}:{}),
  ...(scoped?{staffTrialScoped:true,deploymentAllowed:false,buildEnvSha256:sha256Bytes(JSON.stringify(buildEnv)),tree:execFileSync('git',['rev-parse','HEAD^{tree}'],{cwd:root,encoding:'utf8'}).trim()}:{}),
  versionUploaded:false,trafficChanged:false,configSha256:sha256Bytes(JSON.stringify(config)),
  workerSha256:sha256Bytes(worker),assetsSha256,assetCount:manifest.length}
 writeFileSync(resolve(output,'worker.js'),worker,{mode:0o600})
 writeFileSync(resolve(output,'receipt.json'),JSON.stringify({...receipt,assetManifest:manifest},null,2)+'\n',{mode:0o600})
 console.log('MAIN_WRITABLE_RELEASE_BUILD '+JSON.stringify(receipt))
}finally{rmSync(tmp,{recursive:true,force:true})}
