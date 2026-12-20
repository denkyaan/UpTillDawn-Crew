// These fixtures use synthetic profiles, loopback and transport stubs only.
import {spawn,execFileSync} from 'node:child_process'
import {constants} from 'node:fs'
import {access,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const files=[
  'modern/tests/qa-office-event-dossier-browser.mjs',
  'modern/tests/qa-sales-filter-retry-browser.mjs',
  'modern/tests/qa-sales-ledger-timeout-browser.mjs',
  'modern/tests/qa-sales-price-workplace-browser.mjs',
  'modern/tests/qa-sales-exact-event-browser.mjs',
  'modern/tests/qa-role-navigation-languages-browser.mjs',
  'modern/tests/qa-topbar-localization-browser.mjs',
  'modern/tests/qa-platform-automation-badge-browser.mjs',
  'modern/tests/qa-platform-overview-recovery-browser.mjs',
  'modern/tests/qa-protected-route-timeout-browser.mjs',
  'modern/tests/qa-main-route-recovery-browser.mjs',
  'modern/tests/qa-startup-recovery-browser.mjs',
  'modern/tests/qa-locale-preference-storage-browser.mjs',
  'modern/tests/qa-account-recovery-browser.mjs',
  'modern/tests/qa-auth-profile-switch-browser.mjs',
  'modern/tests/qa-pending-approval-recovery-browser.mjs',
  'modern/tests/qa-notification-dismiss-keyboard-browser.mjs',
  'modern/tests/qa-notification-inbox-recovery-browser.mjs',
  'modern/tests/qa-office-document-scope-browser.mjs',
  'modern/tests/qa-event-document-link-deadline-browser.mjs',
  'modern/tests/qa-inventory-document-deadline-browser.mjs',
  'modern/tests/qa-catalog-sync-retry-browser.mjs',
  'tests/provider-mapping-recovery-browser.mjs',
  'tests/mapped-ticket-import-recovery-browser.mjs',
  'tests/bank-statement-refresh-recovery-browser.mjs',
  'tests/provider-settlement-confirmation-recovery-browser.mjs',
  'tests/provider-transaction-independence-browser.mjs',
  'tests/address-lookup-browser.mjs',
  'modern/tests/qa-driver-transport-form-browser.mjs',
  'modern/tests/qa-driver-active-shift-browser.mjs',
  'modern/tests/qa-shift-change-localized-browser.mjs',
  'tests/shift-request-form-recovery-browser.mjs',
  'modern/tests/qa-workplace-shift-read-recovery-browser.mjs',
  'modern/tests/qa-operations-read-recovery-browser.mjs',
  'modern/tests/qa-platform-belgian-maintenance-browser.mjs',
  'modern/tests/qa-chat-route-recovery-browser.mjs',
  'modern/tests/qa-chat-receipts-browser.mjs',
  'modern/tests/qa-chat-send-lock-browser.mjs',
  'modern/tests/qa-private-chat-retry-browser.mjs',
  'modern/tests/qa-address-keyboard-submit-browser.mjs',
  'modern/tests/qa-pwa-install-fallback-browser.mjs',
  'modern/tests/qa-push-worker-recovery-browser.mjs',
  'modern/tests/qa-push-prompt-recovery-browser.mjs',
  'modern/tests/qa-staff-event-capacity-browser.mjs',
  'modern/tests/qa-staff-document-retry-browser.mjs',
  'modern/tests/qa-backstage-independent-flags-browser.mjs',
  'modern/tests/qa-office-transient-access-browser.mjs',
  'modern/tests/qa-office-help-browser.mjs',
  'modern/tests/qa-general-help-navigation-browser.mjs',
  'modern/tests/qa-timesheet-event-scope-browser.mjs',
  'modern/tests/qa-time-records-pagination-browser.mjs',
  'modern/tests/qa-audit-log-recovery-browser.mjs',
  'modern/tests/qa-admin-rosters-timesheets-browser.mjs',
  'modern/tests/qa-admin-finance-workspace-browser.mjs',
  'modern/tests/qa-finance-local-ocr-timeout-browser.mjs',
  'modern/tests/qa-banking-provider-report-recovery-browser.mjs',
  'modern/tests/qa-admin-logistics-permits-browser.mjs',
  'modern/tests/qa-early-start-review-recovery-browser.mjs',
  'modern/tests/qa-staff-task-target-browser.mjs',
  'modern/tests/qa-crew-action-recovery-browser.mjs',
  'modern/tests/qa-crew-directory-recovery-browser.mjs',
  'modern/tests/qa-personnel-approvals-read-browser.mjs',
  'modern/tests/qa-office-personnel-deadline-browser.mjs',
  'modern/tests/qa-own-profile-save-browser.mjs',
  'modern/tests/qa-onboarding-effective-state-browser.mjs',
  'modern/tests/qa-guestlist-event-scope-browser.mjs',
  'modern/tests/qa-guestlist-import-form-browser.mjs',
  'modern/tests/qa-briefing-event-scope-browser.mjs',
  'modern/tests/qa-briefing-local-media-browser.mjs',
  'modern/tests/qa-incident-dossier-browser.mjs',
  'modern/tests/qa-incident-read-recovery-browser.mjs',
  'modern/tests/qa-incident-location-recovery-browser.mjs',
  'modern/tests/qa-incident-queue-write-recovery-browser.mjs',
  'modern/tests/qa-emergency-number-browser.mjs',
  'modern/tests/qa-register-event-scope-browser.mjs',
  'modern/tests/qa-register-catalogue-cancel-browser.mjs',
  'modern/tests/qa-promotion-evidence-review-browser.mjs',
  'modern/tests/qa-staff-token-limit-browser.mjs',
  'modern/tests/qa-staff-earlier-receipt-retry-browser.mjs',
  'tests/global-register-template-browser.mjs',
  'modern/tests/qa-register-correction-summary-browser.mjs',
  'modern/tests/qa-office-work-queue-browser.mjs',
  'modern/tests/qa-office-event-list-recovery-browser.mjs',
  'modern/tests/qa-event-manager-read-recovery-browser.mjs',
  'modern/tests/qa-role-and-promotion-read-recovery-browser.mjs',
  'modern/tests/qa-qr-routed-recovery-browser.mjs',
  'modern/tests/qa-event-manager-staffing-recovery-browser.mjs',
  'modern/tests/qa-office-overview-retry-browser.mjs',
  'modern/tests/qa-personnel-role-revision-browser.mjs',
  'modern/tests/qa-office-invoice-page-scope-browser.mjs',
  'modern/tests/qa-inventory-batch-recovery-browser.mjs',
  'modern/tests/qa-admin-checklist-register-links-browser.mjs',
  'tests/admin-event-lifecycle-receipt-browser.mjs',
  'modern/tests/qa-administration-older-draft-browser.mjs',
  'modern/tests/qa-administration-field-hints-browser.mjs',
  'modern/tests/qa-counterparty-recovery-browser.mjs',
  'modern/tests/qa-administration-artist-time-browser.mjs',
  'modern/tests/qa-artist-booking-catalogue-browser.mjs',
  'modern/tests/qa-date-language-recovery-browser.mjs',
  'modern/tests/qa-office-contract-roster-browser.mjs',
  'modern/tests/qa-admin-artist-workspace-browser.mjs',
  'modern/tests/qa-promotion-assignment-scope-browser.mjs',
  'modern/tests/qa-promotion-restriction-timeout-browser.mjs',
  'modern/tests/qa-promotion-reference-catalogue-browser.mjs',
  'modern/tests/qa-promotion-review-pages-browser.mjs',
  'modern/tests/qa-promotion-signing-recovery-browser.mjs',
  'modern/tests/qa-office-automations-recovery-browser.mjs',
  'modern/tests/qa-promotion-restriction-recovery-browser.mjs',
  'modern/tests/qa-sync-discard-browser.mjs',
  'modern/tests/qa-local-error-report-browser.mjs',
  'modern/tests/qa-maker-overview-evidence-browser.mjs',
  'modern/tests/qa-god-visual-frame-text-browser.mjs',
  'modern/tests/qa-god-visual-role-recovery-browser.mjs',
  'tests/god-mode-cross-environment-incident-browser.mjs',
  'modern/tests/qa-chromium-zero-hit-browser.mjs',
  'modern/tests/qa-offline-shell-actions-browser.mjs',
  'modern/tests/qa-offline-language-browser.mjs',
  'modern/tests/qa-offline-work-clock-browser.mjs',
  'modern/tests/qa-offline-urgent-receipt-browser.mjs',
  'modern/tests/qa-offline-worker-cache-refresh-browser.mjs',
  'modern/tests/qa-local-weeztix-camera.mjs',
  'modern/tests/qa-weeztix-event-options-browser.mjs',
  'modern/tests/qa-entrance-camera-start-recovery-browser.mjs',
  'modern/tests/qa-entrance-camera-draft-browser.mjs',
]
const portGroups={
  'qa-backstage-independent-flags-browser.mjs':'55467',
  'qa-office-transient-access-browser.mjs':'55320',
  'qa-register-event-scope-browser.mjs':'55320',
  'qa-office-overview-retry-browser.mjs':'55415',
  'qa-office-work-queue-browser.mjs':'55414',
  'qa-office-document-scope-browser.mjs':'55415',
  'qa-notification-inbox-recovery-browser.mjs':'55441',
  'qa-admin-artist-workspace-browser.mjs':'55431',
  'qa-administration-older-draft-browser.mjs':'55431',
}
const key=file=>file.split('/').at(-1)
const notificationFixture='modern/tests/qa-notification-inbox-recovery-browser.mjs'
const targeted=[
 {id:'workplace-shift-edit-receipt',file:'modern/tests/qa-workplace-shift-read-recovery-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_SHIFT_EDIT_ONLY:'1'}},
 {id:'backstage-guestlist-live-field-recovery',file:'modern/tests/qa-backstage-independent-flags-browser.mjs',portGroup:'55467',
  fixtureEnv:{UPT_BACKSTAGE_UNEXPECTED_RECEIPT:'1'}},
 {id:'notification-single-read-staff-and-promotion',file:notificationFixture,portGroup:'55441',
  fixtureEnv:{UPT_INBOX_SINGLE_READ:'1',UPT_INBOX_ADMINISTRATION:'0'}},
 {id:'notification-single-read-administration',file:notificationFixture,portGroup:'55443',
  fixtureEnv:{UPT_INBOX_SINGLE_READ:'1',UPT_INBOX_ADMINISTRATION:'1'}},
 {id:'god-proposal-source-recovery',file:'modern/tests/qa-god-linked-proposal-recovery-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_GOD_PROPOSAL_SOURCE_RECOVERY:'1'}},
 {id:'platform-qr-form-recovery',file:'modern/tests/qa-platform-assets-pagination-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_PLATFORM_QR_FORM_ONLY:'1'}},
 {id:'platform-configuration-version-confirmation',file:'modern/tests/qa-platform-assets-pagination-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_PLATFORM_SNAPSHOT_ONLY:'1'}},
 {id:'office-invoice-invalid-settlement',file:'modern/tests/qa-admin-finance-workspace-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_FINANCE_INVALID_SETTLEMENT_ONLY:'1'}},
 {id:'office-invoice-csv-same-request-recovery',file:'modern/tests/qa-office-invoice-page-scope-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_INVOICE_IMPORT_ONLY:'1'}},
 {id:'office-invoice-detail-deadline',file:'modern/tests/qa-office-invoice-page-scope-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_INVOICE_DETAIL_DEADLINE_ONLY:'1'}},
 {id:'office-invoice-peppol-read-deadline',file:'modern/tests/qa-office-invoice-page-scope-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_PEPPOL_PAGE_READ_ONLY:'1'}},
 {id:'artist-agreement-draft-transport-recovery',file:'modern/tests/qa-admin-artist-workspace-browser.mjs',portGroup:'55431',
  fixtureEnv:{UPT_AGREEMENT_DRAFT_RECOVERY_ONLY:'1',UPT_AGREEMENT_STALLED_TRANSPORT:'1'}},
 {id:'artist-communication-confirmed-reminder-recovery',file:'modern/tests/qa-admin-artist-workspace-browser.mjs',portGroup:'55431',
  fixtureEnv:{UPT_ARTIST_REMINDER_RECEIPT_ONLY:'1'}},
 {id:'artist-booking-read-recovery',file:'modern/tests/qa-admin-artist-workspace-browser.mjs',portGroup:'55431',
  fixtureEnv:{UPT_ARTIST_BOOKING_READ_ONLY:'1'}},
 {id:'artist-booking-options-recovery',file:'modern/tests/qa-admin-artist-workspace-browser.mjs',portGroup:'55431',
  fixtureEnv:{UPT_ARTIST_OPTIONS_ONLY:'1'}},
 {id:'invoice-register-stalled-read',file:'modern/tests/qa-invoice-register-recovery-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_INVOICE_REGISTER_STALL_ONLY:'1'}},
 {id:'office-payment-summary-recovery',file:'modern/tests/qa-banking-provider-report-recovery-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_BANK_PAYMENT_SUMMARY_ONLY:'1'}},
 {id:'office-admin-ai-access-recovery',file:'modern/tests/qa-booking-proposal-recovery-browser.mjs',portGroup:null,
  fixtureEnv:{UPT_OFFICE_ADMIN_AI_ACCESS_ONLY:'1'}},
 {id:'office-work-queue-stalled-reads',file:'modern/tests/qa-office-work-queue-browser.mjs',portGroup:'55414',
  fixtureEnv:{UPT_WORK_QUEUE_STALLED_READS_ONLY:'1'}},
 {id:'office-event-draft-read-recovery',file:'modern/tests/qa-administration-older-draft-browser.mjs',portGroup:'55431',
  fixtureEnv:{UPT_EVENT_REGISTER_RECOVERY_ONLY:'1'}},
 {id:'office-signing-readiness-recovery',file:'modern/tests/qa-office-signing-status-browser.mjs',portGroup:'55429',
  fixtureEnv:{UPT_AGREEMENT_PROVIDER_CHECK_ONLY:'1'}},
]
export const localizedBrowserSuites=Object.freeze([
 ...files.map(file=>({id:key(file),file,portGroup:portGroups[key(file)]??null})),
 ...targeted.map(suite=>({...suite,fixtureEnv:Object.freeze(suite.fixtureEnv)})),
].map(suite=>Object.freeze(suite)))
const salesId='qa-sales-filter-retry-browser.mjs'
const documentId='qa-office-document-scope-browser.mjs'
const operationsId='qa-operations-read-recovery-browser.mjs'
export const localizedSalesLocales=Object.freeze(['nl','en','fr','de'])
const byLocale=new Map([[salesId,55326],[documentId,55620],[operationsId,55790]])
export function localizedBrowserShardLocales(id){return byLocale.has(id)?localizedSalesLocales:[]}
const shardsFor=id=>localizedBrowserShardLocales(id).map((locale,index)=>({
 locale,portGroup:String(byLocale.get(id)+index),id:id+'/'+locale,parentId:id,
}))
const scope='disposable-localized-browser-controls'
const bound=(sha,run,attempt)=>/^[a-f0-9]{40}$/.test(sha)&&/^[1-9]\d{0,17}$/.test(run)&&/^[1-9]\d{0,3}$/.test(attempt)

export async function collectChecks(suites,parallel,execute){
 if(!Number.isInteger(parallel)||parallel<1||parallel>4||new Set(suites.map(s=>s.id)).size!==suites.length)
  throw Error('LOCALIZED_BROWSER_SCHEDULER')
 const waiting=[...suites],running=new Map(),ports=new Set(),results=[]
 while(waiting.length||running.size){
  while(running.size<parallel){
   const index=waiting.findIndex(s=>!s.portGroup||!ports.has(s.portGroup))
   if(index<0)break
   const [suite]=waiting.splice(index,1)
   if(suite.portGroup)ports.add(suite.portGroup)
   const start=performance.now()
   running.set(suite.id,Promise.resolve().then(()=>execute(suite)).then(
    status=>({suite,status:status==='pass'?'pass':status==='timeout'?'timeout':'fail',durationMs:Math.round(performance.now()-start)}),
    ()=>({suite,status:'fail',durationMs:Math.round(performance.now()-start)}),
   ))
  }
  const {suite,status,durationMs}=await Promise.race(running.values())
  running.delete(suite.id)
  if(suite.portGroup)ports.delete(suite.portGroup)
  results.push({id:suite.id,status,durationMs})
  console.log('LOCAL_BROWSER_SUITE',suite.id,status,durationMs+'ms')
 }
 return results.sort((a,b)=>a.id.localeCompare(b.id,'en'))
}

export async function collectLocalizedBrowserSuites(parallel,execute=executeSuite){
 const plan=localizedBrowserSuites.flatMap(suite=>byLocale.has(suite.id)
  ?shardsFor(suite.id).map(shard=>({...suite,...shard})): [suite])
 const result=await collectChecks(plan,parallel,execute)
 const byId=new Map(result.map(row=>[row.id,row]))
 return localizedBrowserSuites.map(suite=>{
  if(!byLocale.has(suite.id))return byId.get(suite.id)
  const shards=shardsFor(suite.id).map(({id,locale})=>{
   const {status,durationMs}=byId.get(id)
   return {locale,status,durationMs}
  })
  const status=shards.every(row=>row.status==='pass')?'pass':shards.some(row=>row.status==='timeout')?'timeout':'fail'
  return {id:suite.id,status,durationMs:Math.max(...shards.map(row=>row.durationMs)),shards}
 }).sort((a,b)=>a.id.localeCompare(b.id,'en'))
}

const passed=row=>row?.status==='pass'&&Number.isSafeInteger(row?.durationMs)&&row.durationMs>=0
export function validLocalizedEvidence(value,{sha,run,attempt}){
 if(!bound(sha,run,attempt)||value?.version!==1||value.scope!==scope||
    value.validatedSha!==sha||value.compiledSha!==sha||value.runId!==run||value.runAttempt!==attempt||
    !Array.isArray(value.suites)||value.suites.length!==localizedBrowserSuites.length)return false
 const expected=new Set(localizedBrowserSuites.map(s=>s.id))
 return value.suites.every(row=>{
  if(!passed(row)||!expected.delete(row.id))return false
  if(!byLocale.has(row.id))return true
  const locales=new Set(localizedBrowserShardLocales(row.id))
  return Array.isArray(row.shards)&&row.shards.length===locales.size&&
   row.shards.every(shard=>passed(shard)&&locales.delete(shard.locale))
 })
}

// Print only fixed names/outcomes and a source line when we can identify it.
const suiteTimeout=suite=>suite.id==='qa-office-event-dossier-browser.mjs'?660_000:suite.parentId===salesId?540_000:300_000
export function executeSuite(suite,timeoutMs=suiteTimeout(suite)){
 return new Promise(resolve=>{
  let stderr='',stdout='',timedOut=false,forceStop
  const env={...process.env,...suite.fixtureEnv}
  if(suite.parentId===salesId){
   delete env.UPT_SALES_EXPORT_BROWSER_ONLY
   env.UPT_SALES_SCOPE_BROWSER_LOCALE=suite.locale
   env.UPT_SALES_SCOPE_BROWSER_PORT=suite.portGroup
  }else if(suite.parentId===documentId){
   delete env.UPT_DOCUMENT_EVENT_CATALOGUE_ONLY
   env.UPT_DOCUMENT_SCOPE_BROWSER_LOCALE=suite.locale
   env.UPT_DOCUMENT_SCOPE_BROWSER_PORT=suite.portGroup
  }else if(suite.parentId===operationsId){
   env.UPT_OPERATIONS_LOCALE=suite.locale
  }
  const child=spawn(process.execPath,[suite.file],{env,stdio:['ignore',suite.locale?'pipe':'ignore','pipe']})
  const observed=new Set()
  let lastStage='not-started'
  child.stdout?.setEncoding('utf8')
  child.stdout?.on('data',data=>{
   const lines=(stdout+data).split('\n')
   stdout=lines.pop().slice(-1024)
   for(const line of lines){
    if(suite.parentId===documentId){
     const result=/^PASS Document denial, scoped read recovery and Admin inventory filters\/pagination: (nl|en|fr|de) (desktop|mobile)$/.exec(line)
     if(result&&result[1]===suite.locale){
      lastStage=result.slice(1).join(':')
      observed.add(result[2])
      console.log('LOCAL_BROWSER_STAGE',suite.id,lastStage)
     }
     continue
    }
    if(suite.parentId===operationsId){
     const result=/^PASS work hours and shift handover recover on same route (nl|en|fr|de) (desktop|mobile)$/.exec(line)
     if(result&&result[1]===suite.locale){
      lastStage=result.slice(1).join(':')
      observed.add(result[2])
      console.log('LOCAL_BROWSER_STAGE',suite.id,lastStage)
     }
     continue
    }
    const stage=/^LOCAL_SALES_CASE (nl|en|fr|de) (desktop|mobile) (admin|office) (start|download|price-list|register-balance|review-closure|pass)$/.exec(line)
    if(!stage||stage[1]!==suite.locale)continue
    lastStage=stage.slice(1).join(':')
    if(stage[4]==='pass')observed.add(stage[2]+':'+stage[3])
    console.log('LOCAL_BROWSER_STAGE',suite.id,lastStage)
   }
  })
  const deadline=setTimeout(()=>{
   timedOut=true
   child.kill('SIGTERM')
   forceStop=setTimeout(()=>child.kill('SIGKILL'),3000)
  },timeoutMs)
  const clearDeadline=()=>{clearTimeout(deadline);clearTimeout(forceStop)}
  child.stderr.setEncoding('utf8')
  child.stderr.on('data',data=>{stderr=(stderr+data).slice(-4096)})
  child.on('error',()=>{clearDeadline();resolve('fail')})
  child.on('close',code=>{
   clearDeadline()
   if(code!==0){
    const stack=stderr.split('\n').find(line=>line.includes(suite.file+':'))
    const position=stack?.match(/:(\d+):(\d+)\)?$/)
    const reason=timedOut?'suite-timeout':/EADDRINUSE/.test(stderr)?'port-in-use':/Executable doesn.t exist/.test(stderr)?'browser-unavailable':
     /TimeoutError/.test(stderr)?'browser-timeout':/AssertionError/.test(stderr)?'assertion':'unclassified'
    console.log('LOCAL_BROWSER_FAILURE',suite.id,reason,position?position[1]+':'+position[2]:'no-source-line',
     ...(suite.locale?[lastStage]:[]))
   }
   const expected=suite.parentId===documentId||suite.parentId===operationsId?2:suite.parentId===salesId?4:0
   const complete=observed.size===expected
   if(code===0&&!complete)console.log('LOCAL_BROWSER_FAILURE',suite.id,'missing-shard-evidence',lastStage)
   resolve(timedOut?'timeout':code===0&&complete?'pass':'fail')
  })
 })
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
 const run=process.env.GITHUB_RUN_ID,attempt=process.env.GITHUB_RUN_ATTEMPT
 const parallel=Number(process.env.UPT_LOCAL_BROWSER_SUITE_JOBS??4)
 if(process.argv.length!==2||!bound(sha,run,attempt)||process.env.GITHUB_SHA!==sha||
    process.env.BOT_SUPABASE_URL!=='http://127.0.0.1:54321'||process.env.UPT_UI_FIXTURE_DB_ORIGIN!==process.env.BOT_SUPABASE_URL)
  throw Error('LOCALIZED_BROWSER_REHEARSAL_SCOPE')
 const dist=process.env.QA_OFFICE_STATIC_ROOT
 if(!dist||!dist.startsWith('/')||
    (await readFile(join(dist,'.upt-fixture-build-sha'),'utf8')).trim()!==sha)
  throw Error('LOCALIZED_BROWSER_WRONG_BUILD')
 if(process.env.CHROMIUM_PATH)await access(process.env.CHROMIUM_PATH,constants.X_OK)
 const suites=await collectLocalizedBrowserSuites(parallel)
 const record={version:1,scope,validatedSha:sha,compiledSha:sha,runId:run,runAttempt:attempt,suites}
 const dir=new URL('../../test-results/phase-two-three-local-native/',import.meta.url)
 await mkdir(dir,{recursive:true})
 await writeFile(new URL('localized-browser-suites.json',dir),JSON.stringify(record,null,2)+'\n',{mode:0o600,flag:'wx'})
 if(!validLocalizedEvidence(record,{sha,run,attempt}))process.exitCode=1
}
