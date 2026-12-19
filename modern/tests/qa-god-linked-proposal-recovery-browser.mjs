import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599'
const id='33333333-3333-4333-8333-333333333333'
const href=origin+'/god-mode?error-report='+id
const stamp='2026-01-01T10:00:00Z'
const incident={id,status:'needs_maker',route:'/admin',error_message:'Fixture error',
 created_at:stamp,last_reported_at:stamp,reported_count:1}
const base='a'.repeat(40)
const file='components/fixture.tsx'
const {outputFiles:[bundle]}=await build({absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodStudio} from './components/god-mode/god-studio'
 createRoot(document.querySelector('main')).render(<GodStudio/>)
 `},define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_SUPABASE_URL':'"https://npbjrtiolqperdgljnhi.supabase.co"'}})
const sourceRecovery=process.env.UPT_GOD_PROPOSAL_SOURCE_RECOVERY==='1'
const executionUnconfirmed={
 nl:'De AI-opdracht is niet bevestigd.',fr:'La demande IA n’a pas été confirmée.',
 en:'The AI request was not confirmed.',de:'Der KI-Auftrag wurde nicht bestätigt.',
}
const retrySourceCopy={nl:'Broncontext opnieuw ophalen',fr:'Recharger le contexte source',en:'Reload source context',de:'Quellkontext erneut laden'}
const words={
 nl:['AI tekstuitvoering opdracht','AI OPDRACHT UITVOEREN','Vernieuwen','Het gekoppelde foutrapport kon niet worden gecontroleerd.'],
 fr:['Demande de modification pour l’IA','Exécuter la demande IA','Actualiser','Le signalement lié n’a pas pu être vérifié.'],
 en:['AI change request','Run AI request','Refresh','The linked incident could not be checked.'],
 de:['KI-Änderungsauftrag','KI-Auftrag ausführen','Aktualisieren','Der verknüpfte Fehlerbericht konnte nicht geprüft werden.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-background-networking']})
try{
 for(const [locale,[label,run,refresh,unavailable]] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   let submits=0,detailReads=0,sourceReads=0
   let heldSource,heldExecution
   const other=[]
   if(sourceRecovery)await page.addInitScript(()=>{
    const normal=window.setTimeout.bind(window)
    window.setTimeout=(callback,delay,...args)=>normal(callback,delay===120000?1600:delay===12000?850:delay,...args)
   })
   const prompt='Fixture: adjust the event title'
   await page.route('**/*',r=>{
    const url=new URL(r.request().url()),method=r.request().method(),action=url.searchParams.get('action')
    if(url.href===origin+'/bundle.js')return r.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url.href===href)return r.fulfill({contentType:'text/html',body:`<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>window.process={env:{NODE_ENV:"production"}}</script><script src="/bundle.js"></script></html>`})
    if(url.origin===origin&&url.pathname==='/api/god/text-execution'&&method==='POST'){
     assert.deepEqual(r.request().postDataJSON(),{message:prompt,errorReportId:id})
     if(++submits===1){
      if(sourceRecovery)return new Promise(resolve=>{heldExecution=()=>r.abort().catch(()=>{}).finally(resolve)})
      return r.fulfill({status:503,json:{code:'incident_status_unconfirmed',error:'Fixture failure'}})
     }
     if(sourceRecovery&&submits===2)return r.fulfill({json:{base,changes:[null],selectedFiles:[file]}})
     return r.fulfill({json:{base,title:'Confirmed synthetic draft',answer:'Not published.',
      changes:[{path:file,content:'export const title = "New"'}],selectedFiles:[file],sourceSelection:'Fixture context'}})
    }
    if(url.origin===origin&&method==='GET'){
     if(url.pathname==='/api/god/error-reports'){
      if(!url.searchParams.has('id'))return r.fulfill({json:{reports:[incident]}})
      assert.equal(url.searchParams.get('id'),id)
      detailReads++
      if(detailReads===2)return r.fulfill({status:503,json:{error:'Fixture read failure'}})
      return r.fulfill({json:{report:{...incident,status:submits>1?'maker_working':'needs_maker'}}})
     }
     if(url.pathname==='/api/god/sql')return r.fulfill({json:{environment:'main',connected:true}})
     if(url.pathname==='/api/god/overview')return r.fulfill({json:{environment:'main'}})
     if(url.pathname==='/api/god/source'){
      if(action==='connection-status')return r.fulfill({json:{credentialStored:true,managedReadStatus:'configured'}})
      if(url.searchParams.get('purpose')==='proposal'){
       sourceReads++
       assert.equal(url.searchParams.get('ref'),base)
       if(action==='file'){
        if(sourceRecovery&&sourceReads===1)return new Promise(resolve=>{heldSource=()=>r.abort().catch(()=>{}).finally(resolve)})
        if(sourceRecovery&&sourceReads===2)return r.fulfill({json:{content:null}})
        assert.equal(url.searchParams.get('path'),file)
        return r.fulfill({json:{content:'export const title = "Old"'}})
       }
      }
      return r.fulfill({json:{head:base,files:[{path:file}],connected:true,managedReadConnected:true}})
     }
     if(url.pathname==='/favicon.ico')return r.fulfill({status:204})
    }
    other.push([method,url.href]);return r.abort()
   })
   const tap=target=>mobile?target.tap():target.click()
   await page.goto(href)
   const editor=page.getByRole('textbox',{name:label,exact:true})
   await page.waitForFunction(label=>Array.from(document.querySelectorAll('textarea')).some(
    el=>el.getAttribute('aria-label')===label&&el.value.includes('Fixture error')),label)
   await editor.fill(prompt)
   const execute=page.getByRole('button',{name:run,exact:true})
   await tap(execute)
   const alert=page.getByRole('alert').filter({hasText:unavailable})
   await alert.waitFor()
   if(sourceRecovery){
    assert.ok(heldExecution)
    await page.getByText(executionUnconfirmed[locale],{exact:false}).waitFor()
    await heldExecution()
   }
   assert.equal(await editor.inputValue(),prompt)
   assert.equal(await execute.isDisabled(),true)
   assert.equal(sourceReads,0)
   const check=page.getByRole('button',{name:refresh,exact:true})
   await tap(check)
   await check.waitFor()
   await page.waitForFunction(label=>Array.from(document.querySelectorAll('button')).some(
    button=>button.textContent===label&&!button.disabled),refresh)
   assert.equal(detailReads,2)
   assert.equal(await execute.isDisabled(),true)
   assert.equal(submits,1)
   await tap(check)
   await alert.waitFor({state:'hidden'})
   assert.equal(await editor.inputValue(),prompt)
   assert.equal(detailReads,3)
   assert.equal(submits,1,'Refresh is read-only')
   await tap(execute)
   if(sourceRecovery){
    await alert.waitFor()
    await page.getByText(executionUnconfirmed[locale],{exact:false}).waitFor()
    assert.equal(sourceReads,0,'A malformed HTTP success must not start a source read')
    assert.equal(submits,2)
    assert.equal(await execute.isDisabled(),true)
    assert.equal(await editor.inputValue(),prompt)
    await tap(check)
    await alert.waitFor({state:'hidden'})
    assert.equal(detailReads,4)
    assert.equal(submits,2,'Confirming linked status does not replay the AI request')
    await tap(execute)
    const recover=page.getByRole('button',{name:retrySourceCopy[locale],exact:true})
    await recover.waitFor()
    assert.equal(submits,3)
    assert.equal(sourceReads,1,'No source tree may start after the deadline')
    assert.ok(heldSource)
    await heldSource()
    assert.equal(await execute.isDisabled(),true)
    assert.equal(await editor.inputValue(),prompt)
    assert.equal(await page.getByText('Confirmed synthetic draft',{exact:true}).count(),0)
    await tap(recover)
    await page.waitForFunction(label=>Array.from(document.querySelectorAll('button')).some(
     button=>button.textContent===label&&!button.disabled),retrySourceCopy[locale])
    assert.equal(sourceReads,2,'Invalid file contents may not promote the draft')
    assert.equal(submits,3)
    await tap(recover)
   }
   await page.getByText('Confirmed synthetic draft',{exact:true}).waitFor()
   assert.equal(submits,sourceRecovery?3:2)
   assert.equal(sourceReads,sourceRecovery?4:2)
   assert.equal(detailReads,sourceRecovery?5:4)
   assert.equal(page.url(),href)
   assert.deepEqual(other,[])
   console.log(sourceRecovery?'PASS: linked Maker timeout, malformed receipt and source retry without replay':'PASS: linked Maker prompt retained, confirmation retried by read only',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser.close()}
