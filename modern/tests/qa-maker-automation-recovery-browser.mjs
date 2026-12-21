/** Loopback only: no signed sessions, providers, or production/QA database writes. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const locales={
 nl:['Inschakelen','Uitschakelen','Automatiseringen opnieuw ophalen','Wijziging niet bevestigd. Controleer eerst de actuele status.','Automatisering opgeslagen.'],
 fr:['Activer','Désactiver','Recharger les automatisations','Modification non confirmée. Vérifiez d’abord le statut actuel.','Automatisation enregistrée.'],
 en:['Enable','Disable','Reload automations','Change not confirmed. Check the current status first.','Automation saved.'],
 de:['Aktivieren','Deaktivieren','Automatisierungen neu laden','Änderung nicht bestätigt. Bitte zuerst den aktuellen Status prüfen.','Automatisierung gespeichert.'],
}
const statusCopies={
 nl:['Bewerken via AI','Controlestatus niet beschikbaar','Nog geen geslaagde controle geregistreerd'],
 fr:['Modifier avec l’IA','Statut du contrôle indisponible','Aucun contrôle réussi enregistré'],
 en:['Edit with AI','Check status unavailable','No successful check recorded yet'],
 de:['Mit KI bearbeiten','Prüfstatus nicht verfügbar','Noch keine erfolgreiche Prüfung erfasst'],
}
let javascript
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end(javascript)}
 else if(req.url?.startsWith('/api/')){res.writeHead(502);res.end()}
 else{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')}
})
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)})
const origin=`http://127.0.0.1:${server.address().port}`
let browser
try{
 const plan=browserEvidencePlan({root,fixture:'maker-automation-recovery',tracked:['components/god-mode/god-automation-builder.tsx'],bundleUrl:origin+'/fixture.js'})
 const bundle=await build({...plan.buildOptions,absWorkingDir:root,alias:{'@':root},stdin:{contents:`
 import React from 'react'
 import {createRoot} from 'react-dom/client'
 import {GodAutomationBuilder} from './components/god-mode/god-automation-builder'
 createRoot(document.querySelector('#root')).render(<GodAutomationBuilder onPrepareAi={()=>{throw Error('unused')}}/>)
 `,loader:'tsx',resolveDir:root},jsx:'automatic',bundle:true,write:false})
 javascript=bundle.outputFiles.find(file=>!file.path.endsWith('.map')).text
 const evidence=plan.track(bundle.outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [language,[enable,disable,retry,uncertain,saved]] of Object.entries(locales)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale:language,viewport:mobile?{width:390,height:844}:{width:1320,height:920},isMobile:mobile,hasTouch:mobile})
   const logs=[]
   page.on('pageerror',err=>logs.push(err.message))
   const sequence=[]
   let readCount=0,writeCount=0,enabled=false
   const rule={automation_key:'event_close_ready',label:'Fixture rule',description:'Synthetic',last_run_at:null}
   await page.route('**/api/god/automation-rules',async route=>{
    const req=route.request()
    if(req.method()==='GET'){
     sequence.push('GET')
     if(++readCount===1)return route.fulfill({json:{rules:[{...rule,enabled:'false'}]}})
     return route.fulfill({json:{rules:[{...rule,enabled}]}})
    }
    const change=req.postDataJSON()
    assert.deepEqual(change,{automation_key:rule.automation_key,enabled:!enabled})
    sequence.push('POST')
    enabled=change.enabled
    if(++writeCount===1)return route.fulfill({json:{}})
    return route.fulfill({json:{ok:true}})
   })
   await evidence?.start(page)
   await page.goto(origin+'/')
   const button=name=>page.getByRole('button',{name,exact:true})
   const [edit,unknown,unchecked]=statusCopies[language]
   const card=page.locator('article').filter({hasText:'Fixture rule'})
   await button(retry).waitFor()
   assert.equal(await button(enable).count(),0)
   await button(retry).click()
   await button(enable).waitFor()
   assert.equal(await button(edit).isEnabled(),true)
   await button(enable).evaluate(el=>{el.click();el.click()})
   await page.getByText(uncertain,{exact:true}).waitFor()
   assert.equal(await button(enable).isDisabled(),true)
   assert.equal(await button(edit).isDisabled(),true)
   await card.getByText(unknown,{exact:true}).waitFor()
   assert.equal(await card.getByText(unchecked,{exact:true}).count(),0)
   assert.equal(await button(disable).count(),0)
   assert.equal(await page.getByText(saved,{exact:true}).count(),0)
   await button(retry).click()
   await button(disable).waitFor()
   await card.getByText(unchecked,{exact:true}).waitFor()
   assert.equal(await button(edit).isEnabled(),true)
   assert.equal(await card.getByText(unknown,{exact:true}).count(),0)
   assert.deepEqual(sequence,['GET','GET','POST','GET'])
   await button(disable).click()
   await page.getByText(saved,{exact:true}).waitFor()
   await button(enable).waitFor()
   assert.deepEqual(sequence,['GET','GET','POST','GET','POST'])
   assert.deepEqual(logs,[])
   assert.equal(page.url(),origin+'/')
   await evidence?.finish(page)
   await page.close()
   console.log(`PASS Maker automation local recovery: ${language} ${mobile?'mobile':'desktop'}`)
  }
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
