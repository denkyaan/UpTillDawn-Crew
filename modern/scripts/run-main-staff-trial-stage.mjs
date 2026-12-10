import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {assertScopedTrialRunner,createScopedTrialCloudOps,scopedStaffTrialAssetMap} from './main-staff-trial-cloud.mjs'
import {makeClosedMainTrialFixtureReader} from './main-staff-trial-fixture-reader.mjs'
import {stageScopedMainStaffTrial} from './main-staff-trial-stage.mjs'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const modern=resolve(import.meta.dirname,'..'),root=resolve(modern,'..')
const fail=code=>{throw Error('MAIN_STAFF_TRIAL_RUN_'+code)}
const d=process.env
let tmp
try{
 const commit=d.GITHUB_SHA
 assertScopedTrialRunner({env:d,commit})
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:8000}).trim()
 if(git('rev-parse','HEAD')!==commit)fail('CHECKOUT')
 const tree=git('rev-parse','HEAD^{tree}')
 if(!/^[a-f0-9]{40}$/.test(tree))fail('TREE')
 const supplied=JSON.parse(d.MAIN_STAFF_TRIAL_SCOPE??'null')
 const fields=['event','actor','tokensDesk','barDesk','merchDesk','qaTag','startsAt','endsAt']
 if(!supplied||Object.keys(supplied).length!==fields.length||!fields.every(key=>typeof supplied[key]==='string'))fail('SCOPE_FORMAT')
 const scope={...supplied,target:'main-standalone',origin:MAIN_ORIGIN,database:MAIN_QA_DATABASE,
  actorRole:'staff',eventName:'UPT-QA-REGISTER-'+supplied.event}
 if(typeof d.MAIN_STAFF_TRIAL_DB_ROOT_PEM!=='string'||!d.MAIN_STAFF_TRIAL_DB_ROOT_PEM.includes('-----BEGIN CERTIFICATE-----'))fail('READER_CA')
 tmp=mkdtempSync(resolve(modern,'.staff-trial-prep-'))
 const certificate=resolve(tmp,'root-ca.pem'),scopeFile=resolve(tmp,'scope.json')
 writeFileSync(certificate,d.MAIN_STAFF_TRIAL_DB_ROOT_PEM,{mode:0o600})
 writeFileSync(scopeFile,JSON.stringify(scope),{mode:0o600})
 const readClosedFixture=makeClosedMainTrialFixtureReader({env:{...d,MAIN_STAFF_TRIAL_DB_ROOT_CERT:certificate},commit,scope})
 const ops=createScopedTrialCloudOps({env:d,sourceSha:commit,readClosedFixture})
 const baseline=await ops.readCurrent()
 await readClosedFixture()
 // Do not leak credentials to npm, Vite or the bundle compiler.
 execFileSync(process.execPath,[resolve(modern,'scripts/build-main-writable-release.mjs'),'--scoped-staff-pilot-prepare',scopeFile],
  {cwd:root,encoding:'utf8',timeout:300000,maxBuffer:4*1024*1024,env:{PATH:d.PATH,HOME:d.HOME,CI:'true',
   GITHUB_ACTIONS:'true',QA_VALIDATED_SHA:commit,WRANGLER_SEND_METRICS:'false'}})
 const folder=resolve(root,'test-results/main-scoped-staff-trial')
 const artifact={receipt:JSON.parse(readFileSync(resolve(folder,'receipt.json'),'utf8')),
  bundle:readFileSync(resolve(folder,'worker.js')),assets:scopedStaffTrialAssetMap(resolve(folder,'assets'))}
 const result=await stageScopedMainStaffTrial({source:{commit,tree,ref:'refs/heads/main',reviewed:true},scope,baseline,artifact},ops)
 if(result.trafficChanged!==false||result.trialActivated!==false||result.productionTouched!==false)fail('INACTIVE')
 console.log('MAIN_STAFF_TRIAL_VERSION_STAGED '+JSON.stringify({commit,versionUploaded:true,trafficChanged:false,
  trialActivated:false,productionTouched:false,priorVersionRetained:true}))
}catch(error){
 console.error(/^MAIN_(STAFF_TRIAL|ROLLBACK|WRITABLE|INACTIVE_UPLOAD)_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'MAIN_STAFF_TRIAL_RUN_UNCONFIRMED')
 process.exitCode=1
}finally{if(tmp)rmSync(tmp,{recursive:true,force:true})}
