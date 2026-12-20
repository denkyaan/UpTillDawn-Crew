import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39603',bundleUrl=origin+'/crew.js'
const assignment='481eb92d-b2e3-4248-8cd5-5f009e89e5d9'
const plan=browserEvidencePlan({root,fixture:'crew-action-recovery',bundleUrl,tracked:[
 'components/crew/task-controls.tsx','components/crew/incident-controls.tsx','lib/crew-task-copy.ts',
]})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,jsx:'automatic',bundle:true,write:false,
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {TaskControls} from './components/crew/task-controls'
 import {taskStatusLabel} from './lib/crew-task-copy'
 import {IncidentControls} from './components/crew/incident-controls'
 function App() {
  const locale=new URL(location.href).searchParams.get('locale')
  const [confirmed,confirm]=useState(new URL(location.href).searchParams.has('confirmed'))
  const [status,setStatus]=useState('open')
  const [resolved,setResolved]=useState(false)
  window.refresh=()=>{
   window.refreshCount++
   if(window.holdIncidentRefresh)return
   if(window.last==='upt_acknowledge_incident')setStatus('acknowledged')
   if(window.last==='upt_resolve_incident')setResolved(true)
  }
  return <><section data-task><output>{taskStatusLabel(locale,'IN PROGRESS')}</output><TaskControls id="${assignment}" userId="actor-fixture"
   locale={locale} confirmed={confirmed} onSaved={()=>confirm(true)}/></section>
   <section data-incident><IncidentControls id="incident-fixture" status={status} resolved={resolved} locale={locale}/></section></>
 }
 createRoot(document.querySelector('main')).render(<App/>)
 `},plugins:[{name:'fixture-boundaries',setup(b){
  b.onResolve({filter:/^(next\/navigation|@\/lib\/crew-queue|@\/lib\/supabase\/crew-client)$/},args=>({path:args.path,namespace:'crew-fixture'}))
  b.onLoad({filter:/.*/,namespace:'crew-fixture'},({path})=>({contents:path==='next/navigation'?
   'export const useRouter=()=>({refresh:()=>window.refresh()})':path==='@/lib/crew-queue'?
   'export const enqueue=async(...args)=>{window.queued.push(args)}':`
   export const createClient=()=>({rpc:(name,args)=>{
    const run=async()=>{
     window.calls.push({name,args})
     if(window.behavior==='reject')throw Error('fixture transport stopped')
     if(window.behavior==='hold')await new Promise(r=>{window.release=r})
     if(window.behavior==='error')return {status:403,error:{code:'42501',message:'fixture denied'}}
     if(window.behavior==='unknown')return {status:503,error:{message:'fixture unconfirmed'}}
     if(window.behavior==='malformed')return {status:200,error:null,data:{id:'unrelated-fixture'}}
     window.last=name;return name==='upt_confirm_task_assignment'||name==='upt_update_task_status'?
      {status:200,error:null,data:args.p_assignment}:{status:204,error:null,data:null}
    }
    const request={then(resolve,reject){return run().then(resolve,reject)},abortSignal(signal){window.lastSignal=signal;return request},retry(enabled){if(enabled!==false)throw Error('Fixture write must not retry');return request}}
    return request
   }})
   `}))
 }}],define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const labels={
 nl:['TAAK BEVESTIGEN','Bevestiging kon niet worden opgeslagen.','BEZIG','VOLTOOID','Wijziging kon niet worden bewaard.','ERKENNEN','OPGELOST','Incident erkend.','Opgelost','Actie kon niet worden bevestigd.'],
 en:['CONFIRM TASK','Could not confirm the task.','IN PROGRESS','COMPLETED','Could not save the change.','ACKNOWLEDGE','MARK RESOLVED','Incident acknowledged.','Resolved','Could not confirm the action.'],
 fr:['CONFIRMER LA TÂCHE','Impossible de confirmer la tâche.','EN COURS','TERMINÉE','Impossible d’enregistrer la modification.','ACCUSER RÉCEPTION','MARQUER COMME RÉSOLU','Réception de l’incident confirmée.','Résolu','Impossible de confirmer l’action.'],
 de:['AUFGABE BESTÄTIGEN','Die Aufgabe konnte nicht bestätigt werden.','IN ARBEIT','ABGESCHLOSSEN','Änderung konnte nicht gespeichert werden.','BESTÄTIGEN','ALS GELÖST MARKIEREN','Vorfall bestätigt.','Gelöst','Die Aktion konnte nicht bestätigt werden.'],
}
const taskReceiptOnly=process.env.UPT_TASK_RECEIPT_ONLY==='1'
const incidentStaleOnly=process.env.UPT_INCIDENT_STALE_REFRESH_ONLY==='1'
const receiptOnly=process.env.UPT_INCIDENT_RECEIPT_ONLY==='1'
const priorIncidentDeadline=process.env.UPT_INCIDENT_DEADLINE_BEFORE==='1',onlyIncidentDeadline=process.env.UPT_INCIDENT_DEADLINE_ONLY==='1'||priorIncidentDeadline
const incidentDeadlineCopy={
 nl:['Actie niet bevestigd. Controleer eerst de status.','Status controleren'],
 en:['Action not confirmed. Check the status first.','Check status'],
 fr:['Action non confirmée. Vérifiez d’abord le statut.','Vérifier le statut'],
 de:['Aktion nicht bestätigt. Prüfe zuerst den Status.','Status prüfen'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[confirm,confirmError,inProgress,completed,statusError,acknowledge,resolveIncident,acknowledged,resolved,incidentError]] of Object.entries(labels)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:850},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await page.route('**/*',r=>{
     const url=r.request().url()
     if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
     if(url===origin+'/fixture?locale='+locale||url===origin+'/fixture?locale='+locale+'&confirmed=1')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/crew.js"></script>'})
     return r.abort()
    })
    await page.addInitScript(()=>{
     window.calls=[];window.queued=[];window.refreshCount=0;window.online=true
     Object.defineProperty(navigator,'onLine',{get:()=>window.online})
    })
    await evidence?.start(page)
    await page.goto(origin+'/fixture?locale='+locale)
    const task=page.locator('[data-task]'),incident=page.locator('[data-incident]')
    const taskButton=task.getByRole('button',{name:confirm,exact:true})
    const incidentButton=incident.getByRole('button',{name:acknowledge,exact:true})
    const resolveButton=incident.getByRole('button',{name:resolveIncident,exact:true})
    const completedButton=task.getByRole('button',{name:completed,exact:true})
    const progressButton=task.getByRole('button',{name:inProgress,exact:true})
    const tap=target=>mobile?target.tap():target.click()
    const alert=(root,text)=>root.getByRole('alert').getByText(text,{exact:true})
    const stage=value=>page.evaluate(value=>{window.behavior=value},value)
    const calls=()=>page.evaluate(()=>window.calls)
    const onceWhilePending=async (target,before)=>{
     await stage('hold')
     await target.evaluate(btn=>{btn.click();btn.click()})
     await page.waitForFunction(()=>typeof window.release==='function')
     assert.equal(await target.isDisabled(),true)
     assert.equal((await calls()).length,before+1)
     await page.evaluate(()=>{const release=window.release;delete window.release;release()})
    }

    const checkIncidentDeadline=async()=>{
     await page.clock.install()
     await stage('hold')
     await tap(incidentButton)
     await page.waitForFunction(()=>window.calls.length===1)
     await page.clock.fastForward(11_000)
     if(priorIncidentDeadline){
      assert.equal(await incidentButton.isDisabled(),true)
      assert.equal(await incident.locator('[data-incident-action-recheck]').count(),0)
      console.log('Reproduced incident stuck without a retry route after deadline',locale,mobile?'mobile':'desktop')
      return
     }
     const [message,checkLabel]=incidentDeadlineCopy[locale]
     await alert(incident,message).waitFor()
     const check=incident.getByRole('link',{name:checkLabel,exact:true})
     await check.waitFor()
     assert.equal(await incidentButton.isDisabled(),true)
     assert.equal(await resolveButton.isDisabled(),true)
     assert.equal(await page.evaluate(()=>window.lastSignal.aborted),true)
     await page.evaluate(()=>{const release=window.release;delete window.release;release()})
     assert.equal(await page.evaluate(()=>window.refreshCount),0,'late acknowledgement must not change displayed state')
     assert.equal((await calls()).length,1)
     await tap(check)
     await incidentButton.waitFor()
     assert.equal(await incidentButton.isEnabled(),true)
     assert.equal((await calls()).length,0,'checking the current page never resends an incident action')
     await stage('unknown')
     await tap(resolveButton)
     await alert(incident,message).waitFor()
     assert.equal(await incidentButton.isDisabled(),true)
     assert.equal(await resolveButton.isDisabled(),true)
     assert.equal((await calls()).length,1)
     assert.equal(await page.evaluate(()=>window.refreshCount),0)
     await tap(check)
     await incidentButton.waitFor()
     assert.equal((await calls()).length,0)
     console.log('PASS incident deadline offers read-only recheck',locale,mobile?'mobile':'desktop')
    }
    const checkIncidentReceipt=async()=>{
     const [message,checkLabel]=incidentDeadlineCopy[locale]
     const currentUrl=page.url()
     for(const behavior of ['malformed','reject']){
      await stage(behavior)
      await tap(incidentButton)
      await alert(incident,message).waitFor({timeout:2000})
      assert.equal(await incidentButton.isDisabled(),true)
      assert.equal(await resolveButton.isDisabled(),true)
      assert.equal((await calls()).length,1)
      assert.equal(await page.evaluate(()=>window.refreshCount),0)
      await tap(incident.getByRole('link',{name:checkLabel,exact:true}))
      await incidentButton.waitFor()
      assert.equal((await calls()).length,0)
      assert.equal(page.url(),currentUrl)
     }
    }
    const checkTaskReceipt=async()=>{
     const [message,checkLabel]=({
      nl:['Taakwijziging niet bevestigd. Controleer eerst de status.','Status controleren'],
      en:['Task change unconfirmed. Check its status first.','Check status'],
      fr:['Modification de la tâche non confirmée. Vérifiez d’abord son statut.','Vérifier le statut'],
      de:['Aufgabenänderung nicht bestätigt. Prüfe zuerst den Status.','Status prüfen'],
     })[locale]
     for(const confirmed of [false,true]){
      const currentUrl=origin+'/fixture?locale='+locale+(confirmed?'&confirmed=1':'')
      await page.goto(currentUrl)
      for(const behavior of ['malformed','reject',...(confirmed?['hold']:[])]){
       if(behavior==='hold')await page.clock.install()
       await stage(behavior)
       const target=confirmed?completedButton:taskButton
       await tap(target)
       if(behavior==='hold'){
        await page.waitForFunction(()=>typeof window.release==='function')
        await page.clock.fastForward(11_000)
       }
       await alert(task,message).waitFor({timeout:2000})
       assert.equal(await target.isDisabled(),true)
       if(behavior==='hold')await page.evaluate(()=>window.release())
       assert.equal((await calls()).length,1)
       assert.equal(await page.evaluate(()=>window.refreshCount),0)
       await tap(task.getByRole('link',{name:checkLabel,exact:true}))
       await target.waitFor()
       assert.equal((await calls()).length,0)
       assert.equal(page.url(),currentUrl)
      }
     }
    }
    if(taskReceiptOnly){await checkTaskReceipt();continue}
    const checkIncidentStaleRefresh=async()=>{
     await page.goto(origin+'/fixture?locale='+locale)
     await page.evaluate(()=>{window.holdIncidentRefresh=true})
     await incidentButton.waitFor()
     await stage('ok')
     await tap(incidentButton)
     await incident.getByRole('status').getByText(acknowledged,{exact:true}).waitFor()
     assert.equal(await incidentButton.count(),0,'a confirmed acknowledgement stays applied even when refresh is delayed')
     assert.equal(await resolveButton.isEnabled(),true)
     await stage('error')
     await tap(resolveButton)
     await alert(incident,incidentError).waitFor()
     assert.equal(await incidentButton.count(),0,'a rejected resolution must not restore acknowledgement')
     await stage('ok')
     await tap(resolveButton)
     await incident.getByText(resolved,{exact:true}).waitFor()
     assert.equal(await resolveButton.count(),0)
     assert.deepEqual((await calls()).map(x=>x.name),[
      'upt_acknowledge_incident','upt_resolve_incident','upt_resolve_incident',
     ])
     assert.equal(await page.evaluate(()=>window.refreshCount),2)
     console.log('PASS incident confirmation is not replayable during stale refresh',locale,mobile?'mobile':'desktop')
    }
    if(incidentStaleOnly){
     await checkIncidentStaleRefresh()
     await evidence?.finish(page)
     continue
    }
    if(receiptOnly){await checkIncidentReceipt();continue}
    if(onlyIncidentDeadline){await checkIncidentDeadline();continue}
    await taskButton.waitFor()
    assert.equal(await task.locator('output').textContent(),inProgress)
    await stage('error')
    await tap(taskButton)
    await alert(task,confirmError).waitFor()
    assert.equal(await taskButton.isEnabled(),true)
    assert.equal(await page.evaluate(()=>window.refreshCount),0)
    await onceWhilePending(taskButton,1)
    await completedButton.waitFor()
    assert.equal(await alert(task,confirmError).count(),0)
    await stage('error')
    await tap(progressButton)
    await alert(task,statusError).waitFor()
    assert.equal(await progressButton.isEnabled(),true)
    await stage('ok')
    await tap(progressButton)
    await alert(task,statusError).waitFor({state:'detached'})
    await page.waitForFunction(()=>window.refreshCount===2)
    await page.evaluate(()=>{window.online=false})
    await tap(completedButton)
    await page.waitForFunction(()=>window.refreshCount===3)
    assert.deepEqual(await page.evaluate(()=>window.queued),[['actor-fixture','task',{assignment_id:assignment,status:'COMPLETED'}]])
    assert.deepEqual(await calls(),[
     ...Array.from({length:2},()=>({name:'upt_confirm_task_assignment',args:{p_assignment:assignment}})),
     ...Array.from({length:2},()=>({name:'upt_update_task_status',args:{p_assignment:assignment,p_status:'IN PROGRESS'}})),
    ])

    await stage('error')
    await tap(incidentButton)
    await alert(incident,incidentError).waitFor()
    assert.equal(await incidentButton.isEnabled(),true)
    assert.equal(await resolveButton.isEnabled(),true)
    await onceWhilePending(incidentButton,5)
    await incident.getByRole('status').getByText(acknowledged,{exact:true}).waitFor()
    assert.equal(await incidentButton.count(),0)
    await stage('error')
    await tap(resolveButton)
    await alert(incident,incidentError).waitFor()
    assert.equal(await resolveButton.isEnabled(),true)
    await stage('ok')
    await tap(resolveButton)
    await incident.getByText(resolved,{exact:true}).waitFor()
    assert.equal(await resolveButton.count(),0)
    assert.deepEqual((await calls()).slice(4),[
     ...Array.from({length:2},()=>({name:'upt_acknowledge_incident',args:{p_incident:'incident-fixture'}})),
     ...Array.from({length:2},()=>({name:'upt_resolve_incident',args:{p_incident:'incident-fixture'}})),
    ])
    await page.reload({waitUntil:'domcontentloaded'})
    await incidentButton.waitFor()
    await checkIncidentDeadline()
    await checkIncidentReceipt()
    await checkTaskReceipt()
    await checkIncidentStaleRefresh()
    await evidence?.finish(page)
    console.log('PASS local task and incident action recovery',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }
 evidence?.write()
}finally{await browser.close()}
