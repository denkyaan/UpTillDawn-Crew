import {execFileSync} from 'node:child_process'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {inspectMainRollbackTarget,inspectTemporaryMainTarget} from './main-rollback-target.mjs'

const same=(a,b)=>a?.worker===b?.worker&&a?.deploymentId===b?.deploymentId&&
 a?.versionId===b?.versionId&&a?.percentage===100&&b?.percentage===100&&a?.scriptEtag===b?.scriptEtag
export function validateUnchangedCutoverTargets(before,after,drill){
 const bound=['validatedSha','runId','attempt'].every(k=>before?.[k]===after?.[k])
 if(!bound||before.main?.worker!=='uptilldawn-main'||before.temporary?.worker!=='uptilldawn-modern-main'||
    !same(before.main,after.main)||!same(before.temporary,after.temporary))
  throw Error('MAIN_CUTOVER_PREFLIGHT_TARGET_CHANGED')
 if(drill?.scope!=='private-unrouted-inert-cloudflare-worker'||
    drill.runId!==before.runId||drill.attempt!==before.attempt||
    drill.privateExposureVerified!==true||drill.fixtureRemoved!==true||drill.versionRollbackVerified!==true||
    drill.traffic100PercentPriorVersion!==true||drill.mainRollbackRehearsed!==false)
  throw Error('MAIN_CUTOVER_PREFLIGHT_DRILL_MISSING')
 return {validatedSha:before.validatedSha,runId:before.runId,attempt:before.attempt,
  exactMainPreviousVersionIdentified:true,exactTemporaryVersionIdentified:true,
  bothActiveWorkerVersionsUnchanged:true,privateFixtureRollbackVerified:true,privateFixtureRemoved:true,
  mainRollbackRehearsed:false,physicalDatabaseRestoreVerified:false,mainCutoverAllowed:false,productionTouched:false}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const {GITHUB_EVENT_NAME:event,GITHUB_REF:ref,GITHUB_REPOSITORY:repo,
   QA_VALIDATED_SHA:validatedSha,GITHUB_RUN_ID:runId,GITHUB_RUN_ATTEMPT:attempt,
   CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=process.env
  const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
  if(event!=='workflow_run'||ref!=='refs/heads/main'||repo!=='denkyaan/UpTillDawn-Crew'||
     !/^[a-f0-9]{40}$/.test(validatedSha??'')||validatedSha!==sha||
     !/^\d{1,15}$/.test(runId??'')||!/^\d{1,4}$/.test(attempt??''))
   throw Error('MAIN_CUTOVER_PREFLIGHT_SCOPE')
  const dir=new URL('../test-results/main-cutover-cloud-preflight/',import.meta.url)
  const prior=new URL('before.json',dir)
  const stage=process.argv[2]
  if(stage!=='before'&&stage!=='after')throw Error('MAIN_CUTOVER_PREFLIGHT_STAGE')
  const options={account,token}
  const [main,temporary]=await Promise.all([inspectMainRollbackTarget(options),inspectTemporaryMainTarget(options)])
  const observed={validatedSha,runId,attempt,main,temporary}
  await mkdir(dir,{recursive:true})
  if(stage==='before'){
   await writeFile(prior,JSON.stringify(observed,null,2)+'\n',{mode:0o600,flag:'wx'})
   console.log('MAIN_CUTOVER_PREFLIGHT_BOTH_TARGETS_IDENTIFIED')
  }else{
   const before=JSON.parse(await readFile(prior,'utf8'))
   const drill=JSON.parse(await readFile(new URL('../test-results/main-private-rollback-drill/result.json',import.meta.url),'utf8'))
   const result=validateUnchangedCutoverTargets(before,observed,drill)
   await writeFile(new URL('result.json',dir),JSON.stringify(result,null,2)+'\n',{mode:0o600,flag:'wx'})
   console.log('MAIN_CUTOVER_CLOUD_PREFLIGHT '+JSON.stringify(result))
  }
 }catch(error){
  console.error(/^MAIN_(?:CUTOVER_PREFLIGHT|ROLLBACK)_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'MAIN_CUTOVER_PREFLIGHT_FAILED')
  process.exitCode=1
 }
}
