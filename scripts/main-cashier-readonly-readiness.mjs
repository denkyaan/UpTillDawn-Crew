import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {inspectMainRollbackTarget} from './main-rollback-target.mjs'

const shaPattern=/^[a-f0-9]{40}$/
const scopeMarker='[main-audit-standalone-readonly] [main-cashier-readiness] '
const mainScript='uptilldawn-main'
const requireMatch=(truth,code)=>{if(!truth)throw new Error('MAIN_CASHIER_READINESS_'+code)}

export async function inspectCashierReadiness({ref,repo,sha,event,subject,readHead,readCloud}){
 requireMatch(ref==='refs/heads/main'&&repo==='denkyaan/UpTillDawn-Crew'&&event==='workflow_run'&&
  shaPattern.test(sha??'')&&typeof subject==='string'&&subject.startsWith(scopeMarker),'SCOPE')
 const checkHead=async()=>{
  const head=await readHead()
  requireMatch(head.local===sha&&head.remote===sha,'SOURCE_DRIFT')
 }
 await checkHead()
 const worker=await readCloud()
 requireMatch(worker?.worker===mainScript&&worker.readOnly===true&&worker.percentage===100&&
  worker.activeVersionIdentified===true&&worker.versionMetadataVerified===true&&worker.productionTouched===false,'VERSION')
 await checkHead()
 // Only attach a non-secret verdict, not account IDs, tokens, binding
 // values, version metadata, DB data, provisions or activation proof.
 return {sha,mainRollbackTargetVerified:true,versionChanged:false,productionTouched:false,trialActivated:false}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const cwd=fileURLToPath(new URL('../',import.meta.url))
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8',timeout:8000}).trim()
  const sha=process.env.QA_VALIDATED_SHA
  const proof=await inspectCashierReadiness({
   ref:process.env.GITHUB_REF,repo:process.env.GITHUB_REPOSITORY,sha,event:process.env.GITHUB_EVENT_NAME,
   subject:git('log','-1','--format=%s'),
   readHead:()=>({local:git('rev-parse','HEAD'),remote:execFileSync('gh',
    ['api','/repos/denkyaan/UpTillDawn-Crew/git/ref/heads/main','--jq','.object.sha'],
    {cwd,encoding:'utf8',timeout:8000}).trim()}),
   readCloud:()=>inspectMainRollbackTarget({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN}),
  })
  console.log('MAIN_CASHIER_READINESS '+JSON.stringify(proof))
 }catch(error){
  console.error(/^MAIN_(CASHIER_READINESS|ROLLBACK)_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'MAIN_CASHIER_READINESS_UNCONFIRMED')
  process.exitCode=1
 }
}
