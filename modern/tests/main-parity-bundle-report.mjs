import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {validLocalizedEvidence} from './localized-browser-suite.mjs'
import {validPackedRegisterEvidence} from './packed-staff-register-evidence.mjs'

const localChecks={
 allSignedTransport:'PARITY_ACTIONS',
 databaseAlignmentRollback:'PARITY_ALIGNMENT',
 isolatedReleaseRehearsal:'PARITY_REHEARSAL',
 expandedScreensAndNavigation:'PARITY_SCREENS',
 roleLoginAndRecovery:'PARITY_AUTH_PROVIDERS',
 standaloneBrowserAndOfflineFixture:'PARITY_STANDALONE',
 isolatedDatabaseDestroyed:'PARITY_DESTROY',
}
const allowedOutcomes=new Set(['success','failure','cancelled','skipped'])
export function assembleMainParityBundle({sha,run,attempt,outcomes}) {
 if(!/^[a-f0-9]{40}$/.test(sha)||!/^\d{1,18}$/.test(run)||!/^\d{1,4}$/.test(attempt))
  throw Error('MAIN_PARITY_BUNDLE_UNBOUND')
 const local=Object.fromEntries(Object.entries(localChecks).map(([name,key])=>
  [name,allowedOutcomes.has(outcomes[key])?outcomes[key]:'not-observed']))
 const hosted={
  privateBrowserRoleMatrix:'separate-hosted-evidence-required',
  persistedRoleOperations:'separate-hosted-evidence-required',
  realDeliveryAndEligibleProviderSandboxes:'separate-hosted-evidence-required',
  exactMainCandidateAndRestorableVersion:'separate-hosted-evidence-required',
 }
 return {version:1,scope:'local-disposable-acceptance-only',sha,run,attempt,local,hosted,
  isolatedBundlePassed:Object.values(local).every(x=>x==='success'),mainCutoverAllowed:false}
}
export function includeExactCandidateEvidence(report,files){
 const fresh=(artifact,scope)=>artifact?.validatedSha===report.sha&&artifact.runId===report.run&&
  artifact.runAttempt===report.attempt&&artifact.scope===scope
 const clean=(artifact,scope)=>fresh(artifact,scope)&&Array.isArray(artifact.failures)&&artifact.failures.length===0
 const {actions,auth,browser,screens,rehearsal,localized,packedRegister}=files
 const packedRegisterRequired=files.packedRegisterRequired===true
 const packedOk=!packedRegisterRequired||files.packedRegisterOutcome==='success'&&validPackedRegisterEvidence(packedRegister,report)
 const localizedRequired=files.localizedRequired===true
 const actionScope='disposable-loopback-native-handlers-with-signed-users'
 const positive=clean(actions,actionScope)&&Array.isArray(actions.operations)
  ?new Set(actions.operations.filter(x=>x.outcome==='positive'&&x.persistenceVerified===true&&typeof x.id==='string').map(x=>x.id)).size:null
 const authOk=clean(auth,'local-original-next-vs-generated-and-standalone-worker-auth')
 const browserOk=clean(browser,'local-chromium-compiled-workerd-with-disposable-supabase')
 const screensOk=clean(screens,'local-next-vite-browser-with-native-read-adapter')
 const rehearsalOk=clean(rehearsal,'disposable-loopback')
 const localizedOk=!localizedRequired||files.localizedOutcome==='success'&&validLocalizedEvidence(localized,report)
 return {...report,isolatedBundlePassed:report.isolatedBundlePassed&&localizedOk&&packedOk,hosted:{...report.hosted,realDeliveryAndEligibleProviderSandboxes:'external-app-integrations-excluded'},
 excludedFromCutover:['external-integrations-including-documenso'],exactCandidate:{
  positiveWrites:{verified:positive,total:163},
  localizedBrowserControls:localizedRequired?localizedOk:'not-required-by-this-job',
  packedRegisterWorkerd:packedRegisterRequired?packedOk:'not-required-by-this-job',
  browserComparisons:screensOk?{passed:screens.passed,expected:screens.expected}:null,
  signupAndApproval:authOk&&auth.signupApproval?.length===2,
  recovery:authOk&&auth.recoveryCallbacks?.length===2,
  standaloneAdminAndMaker:authOk&&auth.standalone?.roles?.some(x=>x.role==='head-admin'&&x.outcome==='pass'&&x.owner===false)===true&&
   auth.standalone?.roles?.some(x=>x.role==='maker'&&x.outcome==='pass'&&x.owner===true)===true&&auth.standalone?.godModeEnteredAndRevoked===true,
  offlineReplay:fresh(browser,'local-chromium-compiled-workerd-with-disposable-supabase')&&browser.offlineChatReplayVerified===true,
  assignedResponsible:browserOk&&browser.assignedResponsibleOriginal===true&&browser.assignedResponsibleCleanup===true&&
   ['responsible-assigned-desktop','responsible-assigned-mobile'].every(role=>browser.roles?.some(x=>x.role===role&&x.assignedWorkplace===true)),
  writableBrowserDraft:browserOk&&browser.writableBrowserDraft===true,
  transactionalRollback:rehearsalOk&&rehearsal.checks?.transactionRollback?.originalRowHashRestored===true,
  temporaryDatabaseDestroyed:report.local.isolatedDatabaseDestroyed==='success',
 },notEstablishedByThisRun:[
  'writable-standalone-cloudflare-with-existing-main-config',
  'complete-internal-workflows-on-the-final-cloud-build',
  'real-first-party-registration-and-recovery-delivery-if-needed',
  'real-device-pwa-offline-and-peak-load',
  'restore-proof-and-smoke-on-the-exact-final-candidate',
 ],mainCutoverAllowed:false}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
 let report=assembleMainParityBundle({sha,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,outcomes:process.env})
 const dir=fileURLToPath(new URL('../../test-results/phase-two-three-local-native/',import.meta.url))
 if(process.env.COMPLETE_MAIN_BUNDLE==='1'){
  const readFile=name=>{try{return JSON.parse(readFileSync(dir+'/'+name+'.json','utf8'))}catch{return null}}
  const actions=readFile('report'),screens=readFile('browser-parity')
  report=includeExactCandidateEvidence(report,{actions,auth:readFile('native-auth-parity'),
   browser:readFile('standalone-browser'),screens,rehearsal:readFile('release-rehearsal'),
   localized:readFile('localized-browser-suites'),localizedRequired:process.env.PARITY_LOCALIZED_REQUIRED==='1',
   localizedOutcome:process.env.PARITY_LOCALIZED_OUTCOME,
   packedRegister:readFile('packed-staff-register'),packedRegisterRequired:process.env.PARITY_PACKED_REGISTER_REQUIRED==='1',
   packedRegisterOutcome:process.env.PARITY_PACKED_REGISTER_OUTCOME})
  const {buildAppWideInventory}=await import('./app-wide-coverage-inventory.mjs')
  const inventory=buildAppWideInventory({binding:report,actions,screens,transport:readFile('all-actions')})
  const {buildControlLedger}=await import('../../scripts/qa-control-ledger.mjs')
  const controls=buildControlLedger({binding:{
   validatedSha:sha,runId:process.env.GITHUB_RUN_ID,runAttempt:process.env.GITHUB_RUN_ATTEMPT,
  },screens,actionMatrix:actions,interactive:readFile('browser-controls')})
  mkdirSync(dir,{recursive:true})
  writeFileSync(dir+'/app-wide-coverage.json',JSON.stringify(inventory,null,2)+'\n')
  writeFileSync(dir+'/control-ledger.json',JSON.stringify(controls,null,2)+'\n')
  // Counts distinguish direct clicks from page views/server action proof.
  // Never interpret these counts as complete interactive or release readiness.
  const verifiedOfficeLinks=new Set(controls.routes.flatMap(route=>route.executed
   .filter(row=>row.role==='head_admin'&&row.effect==='navigation'&&route.route.startsWith('/portals/administration'))
   .map(row=>row.instance)))
  const expectedOfficeLinks=['live-operations','events','tasks','briefings','platform','approvals','accounts','event-row']
  const missingOfficeLinks=expectedOfficeLinks.filter(instance=>!verifiedOfficeLinks.has(instance))
  console.log('APP_WIDE_CONTROL_EVIDENCE '+JSON.stringify({counts:controls.counts,artifacts:controls.artifactStatus,missingOfficeLinks}))
  if(missingOfficeLinks.length)process.exitCode=1
  console.log('APP_WIDE_COVERAGE '+JSON.stringify({counts:inventory.counts,browserGaps:inventory.pagesWithoutBoundBrowserObservation.length,
   positiveActionGaps:inventory.actionsWithoutBoundPersistence.length,transportBound:inventory.transportArtifactObserved}))
  if(inventory.apiManifestGaps.length||inventory.undeclaredApiIds.length||inventory.apiMethods.some(api=>api.implementation==='missing'))
   process.exitCode=1
 }
 mkdirSync(dir,{recursive:true})
 writeFileSync(dir+'/main-parity-bundle.json',JSON.stringify(report,null,2)+'\n')
 console.log('MAIN_PARITY_BUNDLE '+JSON.stringify(report))
 const candidate=report.exactCandidate
 if(!report.isolatedBundlePassed||candidate&&(!candidate.positiveWrites.verified||!candidate.browserComparisons||
  ['signupAndApproval','recovery','standaloneAdminAndMaker','offlineReplay','assignedResponsible','transactionalRollback',
   'temporaryDatabaseDestroyed'].some(k=>candidate[k]!==true)))process.exitCode=1
}
