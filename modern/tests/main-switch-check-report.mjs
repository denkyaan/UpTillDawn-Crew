import {execFileSync} from 'node:child_process'
import {appendFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'

const scope='local-disposable-acceptance-only'
const clean=artifact=>Array.isArray(artifact?.failures)&&artifact.failures.length===0
const exactRole=(items,role,check)=>Array.isArray(items)&&items.filter(x=>x.role===role).length===1&&items.some(x=>x.role===role&&check(x))
const exactAuth=(items)=>exactRole(items,'head-admin',x=>x.outcome==='pass'&&x.owner===false)&&
 exactRole(items,'maker',x=>x.outcome==='pass'&&x.owner===true)
const exactBrowser=(items,role)=>exactRole(items,role,x=>x.nativeAuth===true&&x.signedRead===true&&x.refreshPreserved===true)
const pass=(ok,proof,remaining)=>({status:ok?'passed':'not-proven',scope,proof,remaining})

export function assembleMainSwitchChecks({sha,run,attempt,outcomes,evidence}){
 if(!/^[a-f0-9]{40}$/.test(sha)||!/^\d{1,18}$/.test(run)||!/^\d{1,4}$/.test(attempt))
  throw Error('MAIN_SWITCH_CHECKS_UNBOUND')
 const exact=(artifact,expectedScope)=>artifact?.validatedSha===sha&&artifact.runId===run&&
  artifact.runAttempt===attempt&&artifact.scope===expectedScope&&clean(artifact)
 const {browser,auth,release,alignment}=evidence
 const browserBound=outcomes.browser==='success'&&exact(browser,'local-chromium-compiled-workerd-with-disposable-supabase')&&
  browser.bundleBooted===true&&browser.externalRequestsSent===0&&browser.unexpectedWorkerDestinations===0
 const localOffline=browserBound&&browser.offlineChatReplayVerified===true
 const localPrivileged=browserBound&&outcomes.auth==='success'&&
  exact(auth,'local-original-next-vs-generated-and-standalone-worker-auth')&&auth.deployedWorkerVerified===false&&exactAuth(auth.roles)&&exactAuth(auth.standalone?.roles)&&
  auth.standalone?.godModeEnteredAndRevoked===true&&exactBrowser(browser.roles,'admin')&&exactBrowser(browser.roles,'maker')
 const rows=release?.checks?.transactionRollback
 const localRollback=outcomes.release==='success'&&outcomes.alignment==='success'&&
  exact(release,'disposable-loopback')&&exact(alignment,'disposable-replay-only')&&alignment.liveDatabaseChanged===false&&
  rows?.changedInsideTransaction===true&&rows.originalRowHashRestored===true&&
  rows.physicalDatabaseRestore===false&&rows.workerRollback===false&&
  ['main','production'].every(key=>alignment.environments?.[key]?.outcome==='pass'&&
   alignment.environments[key].transactionRolledBack===true&&alignment.environments[key].liveVerified===false)
 const checks={
  offline:pass(localOffline,'Actual browser queue synchronized once after reconnect in a disposable database.',
   'Signed replay on the real Main test database remains unverified.'),
  adminMaker:pass(localPrivileged,'Signed Head Admin/Maker sessions, browser reopen, God Mode entry and revocation.',
   'Deployed authorized privileged roles remain unverified.'),
  rollback:pass(localRollback,'Isolated schema/transaction rollback and restoration of the original fixture row.',
   'No live Worker version rollback or physical database restore was exercised.'),
 }
 const databaseDestroyed=outcomes.destroy==='success'
 return {version:1,scope,sha,run,attempt,checks,databaseDestroyed,
  isolatedBundlePassed:databaseDestroyed&&Object.values(checks).every(x=>x.status==='passed'),
  mainCutoverAllowed:false,productionTouched:false}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
 const dir=fileURLToPath(new URL('../../test-results/phase-two-three-local-native/',import.meta.url))
 const read=name=>{try{return JSON.parse(readFileSync(dir+name+'.json','utf8'))}catch{return null}}
 const env=process.env
 const report=assembleMainSwitchChecks({sha,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,
  outcomes:{browser:env.SWITCH_BROWSER,auth:env.SWITCH_AUTH,release:env.SWITCH_RELEASE,
   alignment:env.SWITCH_ALIGNMENT,destroy:env.SWITCH_DESTROY},
  evidence:{browser:read('standalone-browser'),auth:read('native-auth-parity'),
   release:read('release-rehearsal'),alignment:read('alignment-rehearsal')}})
 mkdirSync(dir,{recursive:true})
 writeFileSync(dir+'main-switch-checks.json',JSON.stringify(report,null,2)+'\n')
 console.log('MAIN_SWITCH_CHECKS '+JSON.stringify(report))
 if(env.GITHUB_STEP_SUMMARY){
  const labels={offline:'Offline synchronisatie',adminMaker:'Admin / Maker',rollback:'Terugval'}
  appendFileSync(env.GITHUB_STEP_SUMMARY,'## Gezamenlijke Main-controle\n\n'+
   Object.entries(report.checks).map(([key,result])=>'- **'+labels[key]+'**: '+result.status+
    ' (geïsoleerd). '+result.remaining).join('\n')+
   '\n\nDatabase-opruiming: '+(report.databaseDestroyed?'bevestigd':'onbevestigd')+
   '. Deze controle geeft geen toestemming om de live Main-app om te schakelen.\n')
 }
 if(!report.isolatedBundlePassed)process.exitCode=1
}
