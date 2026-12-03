// Run only after "worker:standalone-check" (wrangler --dry-run).
// Attests the existing local artifact, never uploads or configures a Worker.
import {sha256Bytes as digest,parseMainStandaloneAssetEvidence} from './main-standalone-asset-evidence.mjs'
import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync,lstatSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve,relative} from 'node:path'
import {releaseTopology,assertRehearsalBuildScope} from './standalone-release-plan.mjs'
const modern=resolve(import.meta.dirname,'..')
const root=resolve(modern,'..')
const expected=process.env.QA_VALIDATED_SHA
if(!/^[a-f0-9]{40}$/.test(expected??'')||execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()!==expected)
 throw Error('MAIN_STANDALONE_BUILD_WRONG_SHA')
const profile=releaseTopology().main
assertRehearsalBuildScope(profile,process.env)
const resolvedConfig=JSON.parse(readFileSync(resolve(modern,'.wrangler-standalone-main-preflight.jsonc'),'utf8'))
if(JSON.stringify(profile)!==JSON.stringify(resolvedConfig))
 throw Error('MAIN_STANDALONE_BUILD_CONFIG_MISMATCH')
const dist=resolve(modern,'dist')
function assets(dir){
 return readdirSync(dir).sort().flatMap(name=>{
  const path=resolve(dir,name)
  const stat=lstatSync(path)
  if(stat.isDirectory())return assets(path)
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('MAIN_STANDALONE_BUILD_INVALID_ASSET')
  return [[relative(dist,path),digest(readFileSync(path))]]
 })
}
const files=assets(dist)
if(!files.some(([name])=>name==='index.html')||files.length<2)
 throw Error('MAIN_STANDALONE_BUILD_EMPTY_ASSET_TREE')
const worker=readFileSync(resolve(modern,'.wrangler-standalone-main-preflight/worker.js'))
if(worker.length<1024)throw Error('MAIN_STANDALONE_BUILD_EMPTY_WORKER')
const assetsSha256=digest(JSON.stringify(files))
if(!parseMainStandaloneAssetEvidence(files,assetsSha256))throw Error('MAIN_STANDALONE_BUILD_INVALID_ASSET_EVIDENCE')
const report={validatedSha:expected,runtimeTarget:'main-standalone',
 workerOrigin:releaseTopology().mainOrigin,projectUrl:profile.vars.SUPABASE_URL,legacyServiceBindings:0,
 publicWrites:false,oauth:false,scanning:false,emailCallbacks:false,dryRunOnly:true,published:false,
 bundleSha256:digest(worker),assetsSha256,assets:files.length}
const output=resolve(root,'test-results/modern-standalone-preflight')
mkdirSync(output,{recursive:true})
writeFileSync(resolve(output,'candidate-build.json'),JSON.stringify({...report,assetManifest:files},null,2)+'\n',{mode:0o600})
console.log(JSON.stringify(report))
