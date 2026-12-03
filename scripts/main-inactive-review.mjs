import {execFileSync} from 'node:child_process'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {inspectMainRollbackTarget,inspectTemporaryMainTarget} from './main-rollback-target.mjs'

const sha=/^[a-f0-9]{40}$/
const hash=/^[a-f0-9]{64}$/
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const check=(condition,step)=>{if(!condition)throw Error('MAIN_INACTIVE_REVIEW_'+step)}
const exactTarget=(a,b,name)=>a?.worker===name&&b?.worker===name&&a.percentage===100&&b.percentage===100&&
 uuid.test(a.versionId??'')&&a.versionId===b.versionId&&uuid.test(a.deploymentId??'')&&a.deploymentId===b.deploymentId&&
 hash.test(a.scriptEtag??'')&&a.scriptEtag===b.scriptEtag&&a.versionMetadataVerified===true&&b.versionMetadataVerified===true

// Exact version/deployment IDs never leave the ephemeral runner.
export function redactInactiveReview(before,after,receipt){
 const scope=['validatedSha','runId','runAttempt']
 check(sha.test(before?.validatedSha??'')&&scope.every(k=>before?.[k]===after?.[k]&&before?.[k]===receipt?.[k]),'RUN')
 check(exactTarget(before.main,after.main,'uptilldawn-main')&&
  exactTarget(before.temporary,after.temporary,'uptilldawn-modern-main'),'ACTIVE_TARGET_CHANGED')
 check(receipt.worker===before.main.worker&&receipt.legacyVersionId===before.main.versionId&&
  receipt.activeDeploymentId===before.main.deploymentId&&uuid.test(receipt.candidateVersionId??'')&&
  receipt.candidateVersionId!==before.main.versionId&&hash.test(receipt.cloudVersionHash??'')&&
  receipt.versionUploaded===true&&receipt.publicPreviewEnabled===false&&receipt.attached===false&&
  receipt.trafficChanged===false&&receipt.allowCutover===false&&receipt.productionTouched===false,'UNVERIFIED_INACTIVE_RECEIPT')
 return {validatedSha:before.validatedSha,runId:before.runId,runAttempt:before.runAttempt,
  standaloneReadOnlyCandidateRetained:true,existingMainRollbackVersionVerified:true,
  existingAndTemporaryMainActiveVersionsUnchanged:true,publicPreviewEnabled:false,candidateAttached:false,
  trafficChanged:false,mainRollbackRehearsed:false,physicalDatabaseRestoreVerified:false,
  mainCutoverAllowed:false,productionTouched:false}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const {GITHUB_REPOSITORY:repo,GITHUB_REF:ref,GITHUB_EVENT_NAME:event,GITHUB_RUN_ID:runId,
   GITHUB_RUN_ATTEMPT:runAttempt,QA_VALIDATED_SHA:validatedSha,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=process.env
  const root=new URL('../',import.meta.url)
  const stage=process.argv[2]
  check((stage==='before'||stage==='after')&&repo==='denkyaan/UpTillDawn-Crew'&&ref==='refs/heads/main'&&event==='workflow_run'&&
   sha.test(validatedSha??'')&&/^\d{1,15}$/.test(runId??'')&&/^\d{1,4}$/.test(runAttempt??'')&&
   execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()===validatedSha,'EXACT_WORKFLOW')
  const directory=new URL('test-results/main-inactive-review/',root)
  const privateTargetDir=new URL('test-results/main-rollback-target/',root)
  const targetFile=new URL('target.json',privateTargetDir)
  const baseline=new URL('before-private.json',directory)
  const read=async file=>JSON.parse(await readFile(file,'utf8'))
  const options={account,token}
  const [main,temporary]=await Promise.all([inspectMainRollbackTarget(options),inspectTemporaryMainTarget(options)])
  const current={validatedSha,runId,runAttempt,main,temporary}
  await mkdir(directory,{recursive:true})
  const save=(file,data)=>writeFile(file,JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx'})
  if(stage==='before'){
   await mkdir(privateTargetDir,{recursive:true})
   await save(targetFile,{validatedSha,runId,runAttempt,...main})
   await save(baseline,current)
   console.log('MAIN_INACTIVE_REVIEW_BASELINE_VERIFIED')
  }else{
   const before=await read(baseline)
   check(exactTarget(before.main,current.main,'uptilldawn-main')&&
    exactTarget(before.temporary,current.temporary,'uptilldawn-modern-main'),'ACTIVE_TARGET_CHANGED')
   console.log('MAIN_INACTIVE_REVIEW_ACTIVE_TARGETS_UNCHANGED')
   const receipt=await read(new URL('test-results/main-readonly-comparison/upload-receipt.json',root))
   const result=redactInactiveReview(before,current,receipt)
   await save(new URL('result.json',directory),result)
   console.log('MAIN_INACTIVE_REVIEW_EVIDENCE '+JSON.stringify(result))
  }
 }catch(error){
  console.error(/^MAIN_(?:INACTIVE_REVIEW|ROLLBACK)_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'MAIN_INACTIVE_REVIEW_FAILED')
  process.exitCode=1
 }
}
