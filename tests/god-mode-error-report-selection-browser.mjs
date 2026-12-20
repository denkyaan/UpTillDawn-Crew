import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const port=39596,origin='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'maker-incident-closure-status',
 tracked:['components/god-mode/god-studio.tsx','lib/request-deadline.ts'],bundleUrl:origin+'/fixture.js'})


const {outputFiles}=await build({
 outfile:'fixture.js',...plan.buildOptions,minify:true,
 stdin:{sourcefile:'god-incident-selection-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {GodStudio} from './components/god-mode/god-studio'
  createRoot(document.querySelector('main')).render(<GodStudio/>)
 `},
 define:{'process.env.NEXT_PUBLIC_SUPABASE_URL':'"http://127.0.0.1:54321"','process.env.NODE_ENV':'"development"'},
 bundle:true,jsx:'automatic',write:false,
 plugins:[{name:'isolate-unrelated-maker-panels',setup(builder){
  const paths=/^(next\/dynamic|\.\/(god-mode-editor|god-visual-builder|god-automation-builder|god-data-editor|maker-overview|maker-logs|code-editor))$/
  builder.onResolve({filter:paths},args=>({path:args.path,namespace:'unused-panel'}))
  builder.onLoad({filter:/.*/,namespace:'unused-panel'},args=>({contents:args.path==='next/dynamic'?'export default ()=>()=>null':'export default function Placeholder(){return null}; export {Placeholder as GodModeEditor, Placeholder as GodVisualBuilder, Placeholder as GodAutomationBuilder, Placeholder as GodDataEditor, Placeholder as GodSqlEditor, Placeholder as MakerOverview, Placeholder as MakerLogs};',loader:'js'}))
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const ids=['40f46f8d-fa4f-4cab-bd35-ddc611a1d942','085269d9-ea47-4be6-a27b-980501b70d32']
const reports=ids.map((id,i)=>({
 id,route:'/fixture/'+i,error_name:'Incident '+String.fromCharCode(65+i),error_message:'synthetic only '+i,
 status:'needs_maker',reported_count:1,last_reported_at:'2026-01-01T00:00:00Z',created_at:'2026-01-01T00:00:00Z',
}))
let posts=[],closed=[],readMode='ok',closureMode='ok',reportReads=0,exactReads=[]
const beforeTimeout=process.env.UPT_GOD_INCIDENT_TIMEOUT_BEFORE==='1'
const listOnly=process.env.UPT_GOD_INCIDENT_LIST_ONLY==='1'
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 const json=(value,code=200)=>{res.statusCode=code;res.setHeader('content-type','application/json');return res.end(JSON.stringify(value))}
 if(url.pathname==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 if(url.pathname==='/api/god/sql')return json({connected:false})
 if(url.pathname==='/api/god/source'){
  if(url.searchParams.get('purpose')==='proposal'){
   assert.equal(url.searchParams.get('ref'),'a'.repeat(40))
   if(url.searchParams.get('action')==='file'){
    assert.equal(url.searchParams.get('path'),'components/fixture-proposal.tsx')
    return json({content:'export const fixtureValue = 1'})
   }
  }
  return json({head:'a'.repeat(40),files:[],connected:true,credentialStored:true,managedReadStatus:'not-configured'})
 }
 if(url.pathname==='/api/god/error-reports'&&req.method==='GET'){
  if(url.searchParams.has('id')){
   const id=url.searchParams.get('id')
   assert.ok(ids.includes(id))
   exactReads.push(id)
   if (readMode==='down'||readMode==='exact-down')return json({error:'fixture exact unavailable'},503)
   if (readMode==='closed')return json({report:null})
   if (readMode==='mismatch')return json({report:reports[1]})
   if (readMode==='slow')await new Promise(r=>setTimeout(r,700))
   return json({report:reports.find(report=>report.id===id)})
  }
  reportReads++
  if(readMode==='down')return json({error:'fixture list unavailable'},503)
  if(readMode==='invalid-list')return json({reports:[{...reports[1],ai_summary:{unexpected:true}}]})
  return json({reports:['closed','old','exact-down','mismatch','slow'].includes(readMode)?[reports[1]]:reports})
 }
 if(req.method==='POST'&&url.pathname==='/api/god/error-reports'){
  const chunks=[]
  for await(const part of req)chunks.push(part)
  const request=JSON.parse(Buffer.concat(chunks).toString())
  closed.push(request)
  if(closureMode==='hung')return
  const result={ok:true,reportId:request.reportId,evidence:{runId:42,sha:'a'.repeat(40),environment:'main'}}
  if(closureMode==='conflict')return json({error:'Exact state was changed in the fixture.',code:'maker_report_changed'},409)
  if(closureMode==='wrong-report')return json({...result,reportId:ids[1]})
  readMode='down' // Exact closure succeeded; a subsequent listing read fails.
  return json(result)
 }
 if(req.method==='POST'&&url.pathname==='/api/god/text-execution'){
  const chunks=[]
  for await(const part of req)chunks.push(part)
  posts.push(JSON.parse(Buffer.concat(chunks).toString()))
  return json({base:'a'.repeat(40),selectedFiles:['components/fixture-proposal.tsx'],
   title:'Fixture only',answer:'No action outside fixture',sourceSelection:'Exact synthetic source',
   changes:[{path:'components/fixture-proposal.tsx',content:'export const fixtureValue = 2'}]})
 }
 if(url.pathname.startsWith('/api/'))return json({error:'unexpected fixture route'},404)
 const locale=['nl','en','fr','de'].includes(url.searchParams.get('locale'))?url.searchParams.get('locale'):'nl'
 res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.process={env:{}}</script><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const recovery={nl:'AI & herstel',en:'AI & recovery',fr:'IA & réparation',de:'KI & Reparatur'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of Object.keys(recovery))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:960},hasTouch:mobile,isMobile:mobile})
  await page.addInitScript(()=>{
   const real=window.setTimeout.bind(window)
   window.setTimeout=(fn,ms,...args)=>real(fn,ms===20000?1150:ms,...args)
  })
  if(mobile)await page.addInitScript(()=>{
   Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
   Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
  })
  page.setDefaultTimeout(5000)
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  await evidence?.start(page)
  const tap=target=>mobile?target.tap():target.click()
  const visit=async mode=>{readMode=mode;await page.goto(origin+'/?locale='+locale+'&error-report='+ids[0])}
  const ui={
   nl:{linked:'Foutrapport gekoppeld: ',prepare:'AI OPLOSSEN',detach:'Loskoppelen',verify:'HERSTEL CONTROLEREN',sha:'Gedeployde commit-SHA',note:'Reproductie- en herstelbewijs',confirm:'BEVESTIG GECONTROLEERD HERSTEL',closed:'Herstel bevestigd met deploymentbewijs (#42). Het rapport is afgesloten.',unavailable:/Foutrapporten zijn tijdelijk niet beschikbaar/,status:'MAKERACTIE'},
   en:{linked:'Linked error report: ',prepare:'PREPARE AI FIX',detach:'Unlink',verify:'VERIFY THE FIX',sha:'Deployed commit SHA',note:'Evidence of the error and the fix',confirm:'CONFIRM VERIFIED FIX',closed:'Fix confirmed by deployment evidence (#42). The report is closed.',unavailable:/Error reports are temporarily unavailable/,status:'MAKER ACTION'},
   fr:{linked:'Signalement lié : ',prepare:'PRÉPARER UNE CORRECTION PAR IA',detach:'Dissocier',verify:'VÉRIFIER LA CORRECTION',sha:'SHA du commit déployé',note:'Preuve de l’erreur et de sa correction',confirm:'CONFIRMER LA CORRECTION VÉRIFIÉE',closed:'Correction confirmée par le déploiement (nº 42). Le signalement est clôturé.',unavailable:/Les signalements sont temporairement indisponibles/,status:'ACTION DU CRÉATEUR'},
   de:{linked:'Verknüpfter Fehlerbericht: ',prepare:'KI-KORREKTUR VORBEREITEN',detach:'Verknüpfung lösen',verify:'KORREKTUR PRÜFEN',sha:'SHA des bereitgestellten Commits',note:'Nachweis des Fehlers und der Korrektur',confirm:'GEPRÜFTE KORREKTUR BESTÄTIGEN',closed:'Korrektur durch Deployment-Nachweis bestätigt (#42). Der Bericht ist abgeschlossen.',unavailable:/Fehlerberichte sind vorübergehend nicht verfügbar/,status:'DEINE AKTION'},
  }[locale]
  const link=id=>page.getByText(ui.linked+id.slice(0,8),{exact:true})
  const [promptName,executeName]={
   nl:['AI tekstuitvoering opdracht','AI OPDRACHT UITVOEREN'],en:['AI change request','Run AI request'],
   fr:['Demande de modification pour l’IA','Exécuter la demande IA'],de:['KI-Änderungsauftrag','KI-Auftrag ausführen'],
  }[locale]
  const prompt=page.getByRole('textbox',{name:promptName})
  const refresh=async()=>{
   const before=reportReads
   const refreshName={nl:'Vernieuwen',en:'Refresh',fr:'Actualiser',de:'Aktualisieren'}[locale]
   const refreshButton=page.getByRole('button',{name:refreshName,exact:true})
   await tap(refreshButton)
   await page.waitForFunction(name=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent===name)?.disabled,refreshName)
   assert.equal(reportReads,before+1)
  }
  const copy={
   nl:['Het gekoppelde foutrapport is niet meer open in deze omgeving.','Het gekoppelde foutrapport kon niet worden gecontroleerd. Kies Vernieuwen om het opnieuw te proberen.'],
   en:['The linked incident is no longer open in this environment.','The linked incident could not be checked. Select Refresh to try again.'],
   fr:['Le signalement lié n’est plus ouvert dans cet environnement.','Le signalement lié n’a pas pu être vérifié. Sélectionnez Actualiser pour réessayer.'],
   de:['Der verknüpfte Fehlerbericht ist in dieser Umgebung nicht mehr offen.','Der verknüpfte Fehlerbericht konnte nicht geprüft werden. Wähle Aktualisieren, um es erneut zu versuchen.'],
  }[locale]
  if(listOnly){
   const initialWrites=posts.length+closed.length
   await visit('ok')
   const first=page.getByRole('article').filter({hasText:'Incident A'})
   const second=page.getByRole('article').filter({hasText:'Incident B'})
   await first.waitFor()
   await second.waitFor()
   const url=page.url()
   readMode='invalid-list'
   await refresh()
   const issue=page.getByRole('alert').filter({hasText:/dit betekent niet dat alle fouten|all errors|toutes les erreurs|alle Fehler/i})
   await issue.waitFor()
   assert.equal(await first.count(),1)
   assert.equal(await second.count(),1)
   assert.equal(page.url(),url)
   readMode='ok'
   await refresh()
   await issue.waitFor({state:'detached'})
   assert.equal(posts.length+closed.length,initialWrites)
   await evidence?.finish(page)
   await page.close()
   console.log('PASS invalid report list preserves verified reports and retries read-only',locale,mobile?'mobile':'desktop')
   continue
  }
  await visit('slow')
  await prompt.fill('A deliberate unrelated draft before the exact response')
  await refresh()
  assert.equal(await prompt.inputValue(),'A deliberate unrelated draft before the exact response')
  assert.equal(await link(ids[0]).count(),0)
  if(beforeTimeout){
   await visit('ok')
   const panel=page.getByRole('article').filter({hasText:'Incident A'})
   await tap(panel.getByRole('button',{name:ui.verify,exact:true}))
   await panel.getByRole('textbox',{name:ui.sha}).fill('a'.repeat(40))
   await panel.getByRole('textbox',{name:ui.note}).fill('Fixture proof that is long enough to approve by hand.')
   const confirm=panel.getByRole('button',{name:ui.confirm,exact:true})
   closureMode='hung'
   const prior=closed.length
   await tap(confirm)
   await page.waitForTimeout(1450)
   assert.equal(closed.length,prior+1)
   assert.equal(await confirm.isDisabled(),true)
   assert.equal(await panel.locator('[data-incident-closure-status]').count(),0)
   await evidence?.finish(page)
   await page.close()
   console.log('Reproduced: missing closure response leaves the studio busy',locale,mobile?'mobile':'desktop')
   continue
  }
  await visit('mismatch')
  await page.getByText(copy[1],{exact:true}).waitFor()
  assert.equal(await link(ids[1]).count(),0)
  readMode='old'
  await refresh()

  await link(ids[0]).waitFor()
  assert.match(await prompt.inputValue(),/synthetic only 0/)
  await page.getByRole('article').filter({hasText:'Incident A'}).getByText(ui.status,{exact:true}).waitFor()
  assert.equal(await page.getByRole('article').filter({hasText:'Incident A'}).count(),1)
  await tap(page.getByRole('article').filter({hasText:'Incident B'}).getByRole('button',{name:ui.prepare,exact:true}))
  await link(ids[1]).waitFor()
  await prompt.fill('Explicit direction about incident B only')
  const beforeSelectionRefresh=exactReads.length
  await refresh()
  assert.deepEqual(exactReads.slice(beforeSelectionRefresh),[ids[1]],'refresh only verifies the manually selected incident')
  assert.equal(await link(ids[0]).count(),0,'refresh must not rebind the prompt to the stale notification link')
  await link(ids[1]).waitFor()
  readMode='exact-down'
  const beforeUnavailable=exactReads.length
  await refresh()
  assert.deepEqual(exactReads.slice(beforeUnavailable),[ids[1]])
  await page.getByText(copy[1],{exact:true}).waitFor()
  await link(ids[1]).waitFor()
  assert.equal(await prompt.inputValue(),'Explicit direction about incident B only')
  const execute=page.getByRole('button',{name:executeName,exact:true})
  assert.equal(await execute.isDisabled(),true,'Do not submit an AI proposal with an unchecked existing incident')
  await prompt.fill('Edited draft still awaiting verified incident B')
  assert.equal(await execute.isDisabled(),true,'Editing a draft cannot verify its linked incident')
  await page.getByText(copy[1],{exact:true}).waitFor()
  await prompt.fill('Explicit direction about incident B only')
  readMode='closed'
  await refresh()
  await page.getByText(copy[0],{exact:true}).waitFor()
  assert.equal(await execute.isDisabled(),true,'A closed report cannot silently become an unlinked proposal')
  assert.equal(await prompt.inputValue(),'Explicit direction about incident B only')
  await link(ids[1]).waitFor()
  readMode='old'
  await refresh()
  assert.equal(await page.getByText(copy[1],{exact:true}).count(),0)
  const before=posts.length
  await tap(page.getByRole('button',{name:executeName,exact:true}))
  await page.getByText('Fixture only',{exact:true}).waitFor()
  assert.deepEqual(posts.slice(before),[{message:'Explicit direction about incident B only',errorReportId:ids[1]}])
  await tap(page.getByRole('button',{name:ui.detach,exact:true}))
  const afterDetach=exactReads.length
  await refresh()
  assert.equal(exactReads.length,afterDetach,'an explicitly disconnected incident is not verified again')
  assert.equal(await link(ids[0]).count()+await link(ids[1]).count(),0,'an explicitly disconnected incident stays disconnected')
  await visit('closed')
  await page.getByText(copy[0],{exact:true}).waitFor()
  await page.getByRole('article').filter({hasText:'Incident B'}).waitFor()
  assert.equal(await link(ids[0]).count(),0,'a closed incident is not auto-linked')
  await visit('down')
  await page.getByText(ui.unavailable).waitFor()
  readMode='ok'
  await refresh()
  await link(ids[0]).waitFor()
  await tap(page.getByRole('article').filter({hasText:'Incident A'}).getByRole('button',{name:ui.verify,exact:true}))
  await page.getByRole('textbox',{name:ui.sha}).fill('a'.repeat(40))
  const note='Local fixture: visibly repeated and checked the exact original path.'
  await page.getByRole('textbox',{name:ui.note}).fill(note)
  const message={
   nl:'De afsluiting is niet bevestigd. Controleer eerst de afsluitstatus.',
   en:'Closure is not confirmed. Check the closure status first.',
   fr:'La clôture n’est pas confirmée. Vérifiez d’abord son statut.',
   de:'Der Abschluss ist nicht bestätigt. Prüfe zuerst den Abschlussstatus.',
  }[locale]
  const confirm=page.getByRole('button',{name:ui.confirm,exact:true})
  const status=page.locator('[data-incident-closure-status]')
  const labels={
   nl:['Afsluitstatus controleren','Het rapport is nog open. Je kunt het herstel opnieuw bevestigen.','Het rapport is niet meer open. De vorige afsluiting is niet bevestigd.'],
   en:['Check closure status','The report is still open. You can confirm the fix again.','The report is no longer open. The previous closure was not confirmed.'],
   fr:['Vérifier le statut de clôture','Le signalement est toujours ouvert. Vous pouvez confirmer à nouveau la correction.','Le signalement n’est plus ouvert. La clôture précédente n’a pas été confirmée.'],
   de:['Abschlussstatus prüfen','Der Bericht ist noch offen. Du kannst die Korrektur erneut bestätigen.','Der Bericht ist nicht mehr offen. Der frühere Abschluss wurde nicht bestätigt.'],
  }[locale]
  for(const mode of ['conflict','wrong-report','hung']){
   closureMode=mode
   const prior=closed.length
   await tap(page.getByRole('button',{name:ui.confirm,exact:true}))
   await page.getByText(message,{exact:true}).waitFor()
   assert.equal(await page.getByRole('article').filter({hasText:'Incident A'}).count(),1)
   assert.equal(await page.getByRole('textbox',{name:ui.note}).inputValue(),note)
   assert.equal(await link(ids[0]).count(),1)
   assert.equal(closed.length,prior+1,'an unconfirmed closure is not retried automatically')
   assert.equal(await confirm.isDisabled(),true)
   assert.equal(await status.textContent(),labels[0])
   readMode='mismatch'
   const first=exactReads.length
   await tap(status)
   await page.getByText(message,{exact:true}).waitFor()
   assert.deepEqual(exactReads.slice(first),[ids[0]])
   assert.equal(await confirm.isDisabled(),true,'a different report cannot unlock closure')
   readMode='ok'
   await tap(status)
   await page.getByText(labels[1],{exact:true}).waitFor()
   assert.equal(await confirm.isEnabled(),true)
   assert.equal(await page.getByRole('textbox',{name:ui.note}).inputValue(),note)
   assert.equal(closed.length,prior+1,'status verification is read-only')
  }
  closureMode='wrong-report'
  const priorMissing=closed.length
  await tap(confirm)
  await status.waitFor()
  readMode='closed'
  await tap(status)
  await page.getByText(labels[2],{exact:true}).waitFor()
  assert.equal(await page.getByRole('article').filter({hasText:'Incident A'}).count(),0)
  assert.equal(closed.length,priorMissing+1,'an absent report never issues another closure request')
  await visit('ok')
  await link(ids[0]).waitFor()
  await tap(page.getByRole('article').filter({hasText:'Incident A'}).getByRole('button',{name:ui.verify,exact:true}))
  await page.getByRole('textbox',{name:ui.sha}).fill('a'.repeat(40))
  await page.getByRole('textbox',{name:ui.note}).fill(note)
  closureMode='ok'
  const priorClosed=closed.length
  await tap(page.getByRole('button',{name:ui.confirm,exact:true}))
  await page.getByText(ui.closed,{exact:true}).waitFor()
  await page.getByText(ui.unavailable).waitFor()
  assert.equal(await page.getByRole('article').filter({hasText:'Incident A'}).count(),0)
  assert.equal(await link(ids[0]).count(),0)
  assert.deepEqual(closed.slice(priorClosed),[{action:'resolve',reportId:ids[0],sha:'a'.repeat(40),note}])
  await evidence?.finish(page)
  await page.close()
  console.log('PASS God Mode incident context survives refresh, explicit unlink and status retry',locale,mobile?'mobile':'desktop')
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
