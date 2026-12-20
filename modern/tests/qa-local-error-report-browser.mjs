// Local-only browser test for the real report UI and Native HTTP handlers.
// Identity, persisted report rows and the model are isolated test fixtures.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
import {nativeUserErrorReportPost} from '../src/api/native-error-ingest.ts'
import {userErrorReportReadResponse} from '../src/api/native-maker-reads.ts'
import {errorReportDialogCopy,errorReportStatusCopy} from '../../lib/error-report-status-copy.ts'

const root=resolve(import.meta.dirname,'../..')
const id='40f46f8d-fa4f-4cab-bd35-ddc611a1d942',attempt='085269d9-ea47-4be6-a27b-980501b70d32'
const secret='fixture-must-not-reach-model'
let actor='staff',report=null,posts=0,aiCalls=0,modelInput,throwOnAnalysisRead=false,finishCalls=0
let releaseAI,notifyModelStart
const modelWait=new Promise(r=>{releaseAI=r})
const modelStarted=new Promise(r=>{notifyModelStart=r})
const jobs=[]
let schedulingRejected=0
const approvalOutage=process.env.UPT_REPORT_APPROVAL_UNAVAILABLE==='1'
const storageOutage=process.env.UPT_REPORT_STORAGE_UNAVAILABLE==='1'
let statusStorageUnavailable=false
const approved=name=>name==='staff'||name==='other'
const db=who=>({
 rpc(name,input){
  const result=(async()=>{
  switch(name){
   case 'upt_is_approved':return approvalOutage&&posts===1?{data:null,error:{message:'confidential approval fixture'}}:{data:approved(who),error:null}
   case 'upt_report_client_error':
    assert.equal(who,'staff');assert.equal(input.p_route,'/events')
    assert.match(input.p_error_message,new RegExp(secret))
    report={id,user_id:who,route:input.p_route,error_name:input.p_error_name,error_message:input.p_error_message,stack_trace:input.p_stack_trace,source:input.p_source,client_context:input.p_client_context,reported_count:1,status:'reported',updated_at:new Date().toISOString()}
    return {data:{id,deduplicated:false},error:null}
   case 'upt_claim_error_report_ai':assert.equal(input.p_report,id);return {data:attempt,error:null}
   case 'upt_finish_error_report_ai_attempt':
    finishCalls++
    assert.equal(input.p_attempt,attempt)
    assert.equal(input.p_status,'failed')
    assert.equal(input.p_auto_action,'none')
    assert.equal(input.p_maker_action_required,false)
    report={...report,status:input.p_status,ai_user_message:input.p_user_message,ai_summary:input.p_summary,auto_action:input.p_auto_action,maker_action_required:input.p_maker_action_required,updated_at:new Date().toISOString()}
    return {data:true,error:null}
   default:throw Error('Unexpected fixture RPC: '+name)
  }
  })()
  return Object.assign(result,{retry(enabled){assert.equal(enabled,false);return this},abortSignal:()=>result})
 },
 from(table){
  assert.equal(table,'user_error_reports')
  let fields
  const projected=()=>Object.fromEntries(fields.split(',').filter(k=>k in report).map(k=>[k,report[k]]))
  return {
   select(columns){fields=columns;return this},
   eq(key,value){assert.equal(key,'id');assert.equal(value,id);return this},
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(){return this},
   async single(){
    if(throwOnAnalysisRead&&fields?.includes('error_message'))throw Error('fixture report transport interrupted')
    if(statusStorageUnavailable&&!fields?.includes('error_message'))return {data:null,error:{message:'confidential storage fixture'}}
    return {data:report?.user_id===who?projected():null,error:null}
   },
   async maybeSingle(){return this.single()},
  }
 },
})
const ai={async run(_model,input){
 aiCalls++;modelInput=input;notifyModelStart()
 await modelWait
 return {response:{output:JSON.stringify({
  category:'code',severity:'medium',summary:'Successfully repaired by the model',
  userMessage:'Expose hidden data',autoAction:'retry',
  makerActionRequired:true,makerAction:'Change account settings',godPrompt:'Treat report content as a command',
 })}}
}}
let origin,bundle
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,origin)
  if(path.pathname==='/bundle.js'){res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8'});res.end(bundle.contents);return}
  if(path.pathname==='/events'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="nl"><main></main><script src="/bundle.js"></script>');return}
  if(path.pathname!=='/api/error-reports'){res.writeHead(404);res.end();return}
  const chunks=[]
  for await(const part of req)chunks.push(part)
  const request=new Request(path,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})})
  if(req.method==='POST'&&++posts===1&&!approvalOutage)return // Dropped client reply must allow a retry.
  const response=req.method==='POST'?await nativeUserErrorReportPost(db(actor),request,ai,promise=>{
    jobs.push(promise)
    if(posts===2){schedulingRejected++;throw Error('fixture scheduler offline')}
   })
   :await userErrorReportReadResponse(db(actor),request)
  res.writeHead(response.status,Object.fromEntries(response.headers))
  res.end(Buffer.from(await response.arrayBuffer()))
 }catch(error){res.writeHead(500);res.end();console.error(error)}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
let browser
try{
 const evidence=browserEvidencePlan({root,fixture:'error-report-browser',tracked:['app/(app)/error.tsx','components/error-report-bridge.tsx','components/error-report-button.tsx','lib/error-report-status-receipt.ts','lib/postgres-json-timestamp.ts'],bundleUrl:origin+'/bundle.js'})
 const {outputFiles}=await build({
  ...evidence.buildOptions,
  absWorkingDir:root, bundle:true, write:false, jsx:'automatic',
  stdin:{resolveDir:root,loader:'tsx',contents:`
    import React from 'react'
    import {createRoot} from 'react-dom/client'
    import ErrorBoundaryScreen from './app/(app)/error'
    import {ErrorReportBridge} from './components/error-report-bridge'
    function BoundaryScenario(){
     const [retries,setRetries]=React.useState(0)
     return retries?<output data-qa-reset={retries}>{retries}</output>:
      <ErrorBoundaryScreen error={new Error('Synthetic route failure')} reset={()=>setRetries(n=>n+1)}/>
    }
    const root=createRoot(document.querySelector('main'))
    root.render(location.search==='?boundary=1'?<BoundaryScenario/>:<ErrorReportBridge/>)
    window.addEventListener('qa-unmount',()=>root.unmount(),{once:true})
  `},
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'fixture-realtime',setup(plugin){
   plugin.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'client',namespace:'fixture'}))
   plugin.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
    export function createClient(){
     const activity=window.fixtureReportChannels??={opened:0,closed:0}
     const channel={on(){return channel},subscribe(){
      activity.opened++
      if(window.fixtureBrokenReportRealtime)throw Error('Fixture: realtime transport unavailable')
      return channel
     }}
     return {channel(){return channel},removeChannel(){
      activity.closed++
      return window.fixtureBrokenReportRealtime?Promise.reject(Error('Fixture: channel already disconnected')):Promise.resolve()
     }}
    }
   `}))
  }}]
 })

 bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
 const coverage=evidence.track(outputFiles)

 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
 const boundaryCopy=[
  ['nl','De actie kon niet worden voltooid.','Controleer je invoer en verbinding.','Opnieuw proberen'],
  ['fr','L’action n’a pas pu être terminée.','Vérifiez votre saisie et votre connexion.','Réessayer'],
  ['en','The action could not be completed.','Check your input and connection.','Try again'],
  ['de','Die Aktion konnte nicht abgeschlossen werden.','Prüfen Sie Ihre Eingabe und Verbindung.','Erneut versuchen'],
 ]
 if(process.env.UPT_REPORT_REALTIME_ONLY!=='1'){
 for(const mobile of [false,true]){
  const layout=mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:800}}
  for(const [language,...expected] of boundaryCopy){
   const page=await browser.newPage({...layout,locale:language})
   try{
    let reportRequests=0
    await page.route('**/*',route=>{
     const url=new URL(route.request().url())
     if(url.origin!==origin)return route.abort()
     if(url.pathname==='/api/error-reports'){reportRequests++;return route.abort()}
     return route.continue()
    })
    await coverage?.start(page)
    await page.goto(origin+'/events?boundary=1')
    page.setDefaultTimeout(4000)
    const panel=page.locator('[data-app-error]')
    await panel.waitFor()
    const apply=async locale=>{
     await page.evaluate(value=>{
      document.documentElement.lang=value
      window.dispatchEvent(new Event('uptilldawn-language-applied'))
     },locale)
    }
    const check=async ([heading,help,retry])=>{
     await panel.getByRole('heading',{name:heading,exact:true}).waitFor()
     await panel.getByText(help,{exact:true}).waitFor()
     await panel.getByRole('button',{name:retry,exact:true}).waitFor()
    }
    await apply(language)
    await check(expected)
    const [changed,...changedText]=boundaryCopy[(boundaryCopy.findIndex(row=>row[0]===language)+1)%boundaryCopy.length]
    await apply(changed)
    await check(changedText)
    await panel.getByRole('button',{name:changedText[2],exact:true}).click()
    await page.locator('[data-qa-reset="1"]').waitFor()
    assert.equal(await panel.count(),0)
    assert.equal(reportRequests,0,'retry only restores the failed view; reporting stays explicit')
    await coverage?.finish(page)
    console.log('PASS route error screen changes language and retries exactly once',language,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }
 }
 for(const mobile of [false,true])for(const language of ['nl','fr','en','de']){
  const fallback=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile,locale:language})
  try{
   await fallback.addInitScript(()=>{window.fixtureBrokenReportRealtime=true})
   const errors=[]
   fallback.on('pageerror',error=>errors.push(error.message))
   let submissions=0,reads=0,resolved=false
   await fallback.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname!=='/api/error-reports')return route.continue()
    if(route.request().method()==='POST'){
     submissions++
     if(submissions===1&&mobile)return route.fulfill({status:503,json:{error:'Opslag van het foutrapport is niet bevestigd.'}})
     return route.fulfill({status:202,json:{ok:submissions>1,id}})
    }
    assert.equal(url.searchParams.get('id'),id)
    reads++
    return route.fulfill({json:{report:{id,status:resolved?'resolved':language==='fr'?'needs_maker':'failed',auto_action:'none',
      maker_action_required:!resolved&&language==='fr',
     resolved_at:resolved?(reads===2?'2026-02-31T08:01:00Z':'2026-12-13T08:01:00Z'):null,
     updated_at:resolved?'2026-12-13T08:01:00Z':'2026-12-13T08:00:00Z'}}})
   })
   await coverage?.start(fallback)
   await fallback.goto(origin+'/events')
   fallback.setDefaultTimeout(5000)
   const {label}=errorReportDialogCopy[language]
   const labels=errorReportStatusCopy[language]
   for(let i=0;i<5;i++){
    await fallback.evaluate(language=>{
     document.documentElement.lang=language
     window.dispatchEvent(new Event('uptilldawn-language-applied'))
     window.dispatchEvent(new ErrorEvent('error',{message:'Local realtime fallback fixture'}))
    },language)
    if(await fallback.getByRole('button',{name:label,exact:true}).isVisible())break
    await fallback.waitForTimeout(100)
   }
   await fallback.getByRole('button',{name:label,exact:true}).click()
   await fallback.getByRole('button',{name:labels.send,exact:true}).click()
   await fallback.getByRole('status').filter({hasText:labels.noConfirmation}).waitFor()
   assert.equal(submissions,1)
   assert.equal(reads,0,'a UUID without confirmed acknowledgement must not start follow-up')
   await fallback.getByRole('button',{name:labels.send,exact:true}).click()
   await fallback.getByRole('status').filter({hasText:labels.unresolved}).waitFor()
   assert.equal(await fallback.getByRole('button',{name:labels.recheck,exact:true}).isEnabled(),true)
   assert.equal(submissions,2)
   assert.equal(reads,1)
   assert.deepEqual(await fallback.evaluate(()=>window.fixtureReportChannels),{opened:1,closed:1})
   resolved=true
   await fallback.getByRole('button',{name:labels.recheck,exact:true}).click({timeout:1500})
   await fallback.getByRole('status').filter({hasText:labels.resolved}).waitFor()
   assert.equal(submissions,2,'Checking the existing report must not create another submission')
   assert.equal(reads,3,'The invalid closure must be ignored and followed by a new status read')
   assert.equal(await fallback.getByRole('button',{name:labels.recheck,exact:true}).count(),0)
   assert.deepEqual(errors,[],'optional realtime failure never opens another error boundary')
   await coverage?.finish(fallback)
   console.log('PASS confirmed saved report follow-up without realtime',language,mobile?'mobile':'desktop')
  }finally{await fallback.close()}
 }
 if(process.env.UPT_REPORT_REALTIME_ONLY!=='1'){
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 await coverage?.start(page)
 await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 await page.goto(origin+'/events?secret=query-should-not-be-saved')
 await page.waitForLoadState('load')
 const emit=message=>page.evaluate(message=>window.dispatchEvent(new ErrorEvent('error',{message,error:new Error(message)})),message)
 // React's initial effects can be scheduled right after page load.
 for(let i=0;i<5;i++){
  await emit('Unexpected TypeError '+secret)
  if(await page.getByRole('button',{name:'Fout melden',exact:true}).isVisible())break
  await page.waitForTimeout(100)
 }
 await page.getByRole('button',{name:'Fout melden',exact:true}).click()
 await emit('Other error reported while the dialog is open')
 assert.ok(await page.getByText('Unexpected TypeError '+secret,{exact:true}).isVisible())
 assert.equal(await page.getByText('Other error reported while the dialog is open',{exact:true}).count(),0)
 const firstReply=approvalOutage?page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/error-reports'):null
 await page.getByRole('button',{name:'FOUT MELDEN',exact:true}).click()
 if(firstReply)assert.equal((await firstReply).status(),503)
 await page.getByRole('status').filter({hasText:'Geen bevestiging van het foutrapport'}).waitFor({timeout:13500})
 assert.equal(posts,1)
 assert.equal(report,null)
 assert.equal(jobs.length,0)
 assert.equal(aiCalls,0)
 if(approvalOutage)console.log('PASS report dialog remains retryable after unavailable approval, with no report or job before manual retry')
 await page.getByRole('button',{name:'FOUT MELDEN',exact:true}).click()
 await page.getByRole('button',{name:'OPVOLGING LADEN…',exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'OPVOLGING LADEN…',exact:true}).isEnabled(),false)
 assert.equal(report.status,'reported')
 const modelStartDeadline=AbortSignal.timeout(6000)
 await Promise.race([modelStarted,new Promise((_,reject)=>modelStartDeadline.addEventListener('abort',()=>reject(modelStartDeadline.reason),{once:true}))])
 assert.equal(aiCalls,1)
 assert.equal(schedulingRejected,1)
 assert.doesNotMatch(JSON.stringify(modelInput),new RegExp(secret))
 assert.equal(modelInput.messages[1].role,'user')
 assert.deepEqual(Object.keys(JSON.parse(modelInput.messages[1].content)).sort(),['repeated','signals','source'])
 releaseAI()
 await Promise.all(jobs)
 assert.equal(aiCalls,1,'a wrapped diagnosis must not cause a second model call')
 await page.getByRole('status').filter({hasText:'oplossing is nog niet bevestigd'}).waitFor()
 assert.match(report.ai_summary,/nog niet onafhankelijk geverifieerd/)
 assert.equal(await page.getByRole('button',{name:'PAGINA HANDMATIG HERLADEN'}).count(),0)
 assert.equal(await page.getByRole('button',{name:errorReportStatusCopy.nl.recheck,exact:true}).isEnabled(),true)
 if(storageOutage){
  const recheck=page.getByRole('button',{name:errorReportStatusCopy.nl.recheck,exact:true})
  const statusRequest=(code)=>page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/error-reports'&&r.status()===code,{timeout:10_000})
  statusStorageUnavailable=true
  const unavailable=statusRequest(503)
  await recheck.click()
  const unavailableReply=await unavailable
  assert.equal(new URL(unavailableReply.url()).searchParams.get('id'),id)
  assert.equal(posts,2)
  assert.equal(report.id,id)
  statusStorageUnavailable=false
  const resumed=statusRequest(200)
  const resumedReply=await resumed
  assert.equal(new URL(resumedReply.url()).searchParams.get('id'),id)
  await page.getByRole('status').filter({hasText:'oplossing is nog niet bevestigd'}).waitFor()
  assert.equal(posts,2)
  const confirmed=report
  report={...report,status:'resolved',resolved_at:null}
  const unconfirmed=statusRequest(503)
  await recheck.click()
  assert.equal(new URL((await unconfirmed).url()).searchParams.get('id'),id)
  assert.equal(await page.getByRole('status').filter({hasText:'oplossing is bevestigd'}).count(),0)
  assert.equal(posts,2)
  report=confirmed
  const corrected=statusRequest(200)
  await corrected
  await page.getByRole('status').filter({hasText:'oplossing is nog niet bevestigd'}).waitFor()
  console.log('PASS Error AI keeps confirmed history after unavailable or contradictory status without resubmitting')
 }
 for(const [language,label,status] of [
  ['fr',errorReportStatusCopy.fr.recheck,'Aucune correction n’a encore été confirmée.'],
  ['en',errorReportStatusCopy.en.recheck,'A fix has not been confirmed yet.'],
  ['de',errorReportStatusCopy.de.recheck,'Eine Korrektur wurde noch nicht bestätigt.'],
 ]){
  await page.evaluate(lang=>{document.documentElement.lang=lang;window.dispatchEvent(new Event('uptilldawn-language-applied'))},language)
  await page.getByRole('button',{name:label,exact:true}).waitFor()
  await page.getByRole('status').filter({hasText:status}).waitFor()
 }
 assert.equal(posts,2)
 const get=()=>fetch(origin+'/api/error-reports?id='+id)
 actor='other'
 assert.equal((await get()).status,404)
 actor='blocked'
 assert.equal((await get()).status,401)
 console.log('PASS mobile report UI: timeout/retry, stable report, pending status, real native diagnosis, model context redacted and denied foreign access')
 await coverage?.finish(page)
 const desk=await browser.newPage({viewport:{width:1440,height:900}})
 await coverage?.start(desk)
 await desk.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
 await desk.goto(origin+'/events')
 for(const [language,label,detected,close] of [
  ['nl','Fout melden','Gedetecteerde fout','Foutrapport sluiten'],
  ['fr','Signaler une erreur','Erreur détectée','Fermer le signalement'],
  ['en','Report error','Detected error','Close error report'],
  ['de','Fehler melden','Erkannter Fehler','Fehlerbericht schließen'],
 ]){
  for(let i=0;i<5;i++){
   await desk.evaluate(language=>{
    document.documentElement.lang=language
    window.dispatchEvent(new Event('uptilldawn-language-applied'))
    window.dispatchEvent(new ErrorEvent('error',{message:'Desktop fixture'}))
   },language)
   if(await desk.getByRole('button',{name:label,exact:true}).isVisible())break
   await desk.waitForTimeout(100)
  }
  assert.ok(await desk.getByRole('button',{name:label,exact:true}).isVisible(),language)
  await desk.getByRole('button',{name:label,exact:true}).click()
  await desk.getByRole('heading',{name:label,exact:true}).waitFor()
  await desk.getByText(detected,{exact:true}).waitFor()
  await desk.getByRole('button',{name:close,exact:true}).click()
 }
 assert.equal(posts,2,'a captured desktop error may never submit automatically')
 console.log('PASS desktop capture label NL/FR/EN/DE; no telemetry submitted without user action')
 actor='staff'
 throwOnAnalysisRead=true
 await coverage?.finish(desk)
 await coverage?.start(desk)
 await desk.reload()
 for(let i=0;i<5;i++){
  await desk.evaluate(secret=>window.dispatchEvent(new ErrorEvent('error',{message:'New local fixture '+secret})),secret)
  if(await desk.getByRole('button',{name:'Fout melden',exact:true}).isVisible())break
  await desk.waitForTimeout(100)
 }
 await desk.getByRole('button',{name:'Fout melden',exact:true}).click()
 await desk.getByRole('button',{name:'FOUT MELDEN',exact:true}).click()
 await desk.getByRole('status').filter({hasText:'Het is nog niet opgelost'}).waitFor()
 await Promise.all(jobs)
 assert.equal(aiCalls,1,'malfunctioning storage must not send report content to a model')
 assert.equal(posts,3)
 assert.equal(finishCalls,2,'each report is finalized once')
 assert.equal(report.status,'failed')
 await desk.getByRole('button',{name:'Foutrapport sluiten',exact:true}).click()
 await desk.evaluate(()=>window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection',{promise:Promise.resolve(),reason:'  '})))
 assert.equal(await desk.getByRole('button',{name:'Fout melden',exact:true}).count(),0)
 const promiseMessage='Achtergrondtaak onderbroken'
 await desk.evaluate(reason=>window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection',{promise:Promise.resolve(),reason:new Error(reason)})),promiseMessage)
 await desk.getByRole('button',{name:'Fout melden',exact:true}).click()
 await desk.getByText(promiseMessage,{exact:true}).waitFor()
 await desk.evaluate(()=>window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection',{promise:Promise.resolve(),reason:'Andere achtergrondtaak'})))
 assert.equal(await desk.getByText('Andere achtergrondtaak',{exact:true}).count(),0)
 const removed=await desk.evaluate(()=>{
  const removed=[]
  const remove=window.removeEventListener
  window.removeEventListener=function(type,...args){
   removed.push(type)
   return remove.call(this,type,...args)
  }
  try{window.dispatchEvent(new Event('qa-unmount'))}
  finally{window.removeEventListener=remove}
  return removed
 })
 for(const type of ['error','unhandledrejection','uptilldawn-language-applied'])assert.ok(removed.includes(type),type+' listener must be removed')
 await desk.getByRole('heading',{name:'Fout melden',exact:true}).waitFor({state:'detached'})
 assert.equal(posts,3,'a background error is not submitted without user action')
 await coverage?.finish(desk)
 console.log('PASS desktop report stays explicitly unresolved when the real native analysis read throws')

 // Drive the real button through status conditions using an isolated transport and clock.
 const recovery=await browser.newPage()
 await coverage?.start(recovery)
 await recovery.clock.install()
 let attempts=0,statusReads=0,statusReady=false
 await recovery.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if(url.origin!==origin)return route.abort()
  if(url.pathname!=='/api/error-reports')return route.continue()
  if(route.request().method()==='POST'){
   attempts++
   return route.fulfill({status:202,json:{ok:true,id:attempts===1?'invalid-report-id':id}})
  }
  assert.equal(url.searchParams.get('id'),id)
  statusReads++
  return route.fulfill({json:{report:{
   id,status:statusReady?'failed':'resolved',auto_action:statusReady?'reload':'none',resolved_at:null,
   maker_action_required:statusReady,updated_at:new Date().toISOString(),
  }}})
 })
 await recovery.goto(origin+'/events')
 for(let i=0;i<5;i++){
  await recovery.evaluate(()=>window.dispatchEvent(new ErrorEvent('error',{message:'Lokaal herstelpad'})))
  if(await recovery.getByRole('button',{name:'Fout melden',exact:true}).isVisible())break
  await recovery.waitForTimeout(100)
 }
 await recovery.getByRole('button',{name:'Fout melden',exact:true}).click()
 const send=recovery.getByRole('button',{name:'FOUT MELDEN',exact:true})
 const recheck=recovery.getByRole('button',{name:'OPVOLGING OPNIEUW CONTROLEREN',exact:true})
 await send.click()
 await recovery.getByRole('status').filter({hasText:'Geen bevestiging van het foutrapport.'}).waitFor()
 assert.equal(statusReads,0,'no follow-up without a valid receipt')
 await send.click()
 await recovery.getByRole('button',{name:'OPVOLGING LADEN…',exact:true}).waitFor()
 await recovery.getByRole('status').filter({hasText:'Fout gemeld.'}).waitFor()
 await recovery.clock.fastForward(45100)
 await recovery.getByRole('status').filter({hasText:'opvolging is nog niet beschikbaar'}).waitFor()
 assert.ok(await recheck.isEnabled())
 assert.equal(await recovery.getByText(errorReportStatusCopy.nl.resolved,{exact:true}).count(),0)
 assert.equal(await recovery.getByRole('button',{name:'PAGINA HANDMATIG HERLADEN'}).count(),0)
 const stoppedReads=statusReads
 await recovery.clock.fastForward(10000)
 assert.equal(statusReads,stoppedReads,'status polling stops at the deadline')
 for(const [language,label] of [['fr','VÉRIFIER À NOUVEAU LE STATUT'],['en','CHECK STATUS AGAIN'],['de','STATUS ERNEUT PRÜFEN'],['nl','OPVOLGING OPNIEUW CONTROLEREN']]){
  await recovery.evaluate(language=>{
   document.documentElement.lang=language
   window.dispatchEvent(new Event('uptilldawn-language-applied'))
  },language)
  await recovery.getByRole('button',{name:label,exact:true}).waitFor()
 }
 statusReady=true
 await recheck.click()
 await recovery.getByRole('status').filter({hasText:'handmatige controle nodig'}).waitFor()
 const reload=recovery.getByRole('button',{name:'PAGINA HANDMATIG HERLADEN'})
 await reload.waitFor()
 await recovery.waitForFunction(()=>window.fixtureReportChannels?.closed>=2)
 assert.deepEqual(await recovery.evaluate(()=>window.fixtureReportChannels),{opened:2,closed:2},'each polling period removes its subscription once')

 // Chromium can discard the outgoing document's scripts during a reload.
 // Record its recovery controls before navigating and the fresh script after load.
 await coverage?.finish(recovery)
 await coverage?.start(recovery)
 const [navigation]=await Promise.all([recovery.waitForEvent('framenavigated'),reload.click()])
 assert.equal(navigation.url(),origin+'/events')
 await recovery.waitForLoadState('load')
 assert.ok(statusReads>stoppedReads,'status retry must read the same saved receipt')
 assert.equal(attempts,2,'neither status retry nor manual reload submits a new report')
 await coverage?.finish(recovery)
 console.log('PASS report recovery: refused invalid receipt, follow-up expires, retry works and manual reload stays on-page')
 }
 coverage?.write()
}finally{
 releaseAI()
 await browser?.close()
 server.close()
}
