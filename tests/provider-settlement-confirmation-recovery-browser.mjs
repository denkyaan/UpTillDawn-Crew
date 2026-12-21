import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const bank='10000000-0000-4000-8000-000000000001',entry='10000000-0000-4000-8000-000000000002'
const event='10000000-0000-4000-8000-000000000003',receipt='10000000-0000-4000-8000-000000000004'
const note='Fictieve controle',resource='/api/administration/provider-settlements'
const copy={
 nl:['Vernieuwen','Definitief koppelen (Admin)','Koppelingsstatus controleren','Opslaan is niet bevestigd. Controleer de koppelingsstatus; er wordt niets opnieuw verstuurd.','De bankbijschrijving staat nog open. Controleer de selectie vóór je opnieuw bevestigt.','Deze bankbijschrijving is al gekoppeld. Bekijk de historiek.','Uitbetaling geregistreerd zonder dubbel boeken.'],
 fr:['Actualiser','Rapprochement définitif (Admin)','Vérifier le rapprochement','Enregistrement non confirmé. Vérifiez le statut ; aucune relance automatique.','Le crédit est encore disponible. Revérifiez la sélection avant de confirmer à nouveau.','Ce crédit bancaire est déjà rapproché. Consultez l’historique.','Rapprochement enregistré sans double comptabilisation.'],
 en:['Refresh data','Approve final match (Admin)','Check match status','Saving was not confirmed. Check the match status; nothing will be sent again automatically.','The bank credit is still available. Review the selection before confirming again.','This bank credit is already matched. Check the history.','Settlement recorded without duplicate posting.'],
 de:['Aktualisieren','Endgültig abgleichen (Admin)','Abgleichstatus prüfen','Speichern nicht bestätigt. Prüfe den Abgleichstatus; nichts wird automatisch erneut gesendet.','Die Bankgutschrift ist noch verfügbar. Prüfe die Auswahl vor einer erneuten Freigabe.','Diese Bankgutschrift ist bereits abgeglichen. Prüfe den Verlauf.','Auszahlung ohne Doppelbuchung abgeglichen.'],
}
const changedCopy={
 nl:'De selectie of je rechten zijn gewijzigd. Controleer het actuele register.',
 fr:'La sélection ou vos droits ont changé. Vérifiez le registre à jour.',
 en:'The selection or your permissions have changed. Check the current register.',
 de:'Die Auswahl oder deine Berechtigung hat sich geändert. Prüfe das aktuelle Register.',
}
let javascript
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(javascript)}
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root:process.cwd(),fixture:'provider-settlement-confirmation-recovery',bundleUrl:origin+'/fixture.js',
 tracked:['components/administration/provider-bank-settlement-workspace.tsx','lib/administration/provider-bank-settlement.ts','lib/request-deadline.ts']})
const bundle=await build({...plan.buildOptions,stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Workspace from './components/administration/provider-bank-settlement-workspace'
 createRoot(document.querySelector('main')).render(<Workspace locale={new URLSearchParams(location.search).get('locale')}/>)
`},jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}})
javascript=bundle.outputFiles.find(file=>!file.path.endsWith('.map')).contents
const evidence=plan.track(bundle.outputFiles)
const row={id:bank,booked_on:'2026-12-01',transaction_id:'Fixture credit',amount_cents:500,payment_reference:'Fixture only'}
const transaction={id:entry,event_id:event,provider:'eventix',status:'paid',amount_cents:500,transaction_id:'Fixture line'}
const history={id:receipt,bank_statement_id:bank,event_id:event,provider:'eventix',payout_cents:500,approved_at:'2026-12-02T09:00:00Z'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[refresh,approve,check,unknown,review,matched,saved]] of Object.entries(copy))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  page.setDefaultTimeout(5000)
  let reads=0,attempts=0,dialogs=0,mode='open'
  const pending=[]
  try{
   await evidence?.start(page)
   await page.clock.install()
   page.on('dialog',d=>{dialogs++;return d.accept()})
   await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method()
    if(url.origin!==origin)return r.abort()
    if(url.pathname!==resource)return r.continue()
    if(method==='GET'){
     reads++
     if(mode==='error')return r.fulfill({status:503})
     return r.fulfill({json:{canApprove:true,bankStatements:mode==='matched'?[]:[row],
      transactions:mode==='matched'?[]:mode==='ambiguous'?[{...transaction,amount_cents:900},transaction]:[transaction],settlements:mode==='matched'?[history]:[]}})
    }
    assert.equal(method,'POST')
    assert.deepEqual(r.request().postDataJSON(),{statementId:bank,transactionIds:[entry],feeCents:0,note})
    attempts++
    if(mode==='retry-fixture')return r.fulfill({status:503,json:{error:'unexpected_settlement_result'}})
    if(attempts===1){
     if(mobile)return r.fulfill({status:503,json:{error:'unexpected_settlement_result'}})
     await new Promise(resolve=>pending.push(resolve));return r.abort().catch(()=>{})
    }
    assert.equal(attempts,2)
    if(!mobile)return r.fulfill({json:{result:{id:receipt,eventId:event}}})
    mode='matched'
    return r.fulfill({json:{result:{id:receipt,provider:'eventix',eventId:event,providerNetCents:500,feeCents:0,payoutCents:500,transactions:1}}})
   })
   await page.goto(origin+'/?locale='+locale)
   const button=name=>page.getByRole('button',{name,exact:true})
   const approveButton=button(approve),dropdowns=page.getByRole('combobox'),memo=page.locator('textarea')
   const activate=target=>mobile?target.tap():target.click()
   const notice=message=>page.getByText(message,{exact:true})
   await dropdowns.first().selectOption(bank)
   await dropdowns.nth(1).selectOption('eventix|'+event)
   await page.getByLabel(/Fixture line/).check()
   await memo.fill(note)
   const sent=page.waitForRequest(req=>req.url()===origin+resource&&req.method()==='POST')
   await activate(approveButton);await sent
   if(!mobile){
    for(let i=0;i<100&&!pending.length;i++)await new Promise(resolve=>setTimeout(resolve,20))
    assert.equal(pending.length,1)
    await page.clock.fastForward(21_000)
   }
   await notice(unknown).waitFor()
   assert.equal(await approveButton.isDisabled(),true)
   assert.equal(await memo.isDisabled(),true)
   assert.equal(await button(check).isEnabled(),true)
   assert.equal(attempts,1);assert.equal(dialogs,1);assert.equal(reads,1)
   mode='error'
   await activate(button(check))
   await page.getByRole('alert').waitFor()
   await notice(unknown).waitFor()
   assert.equal(await approveButton.count(),0)
   mode='open'
   await activate(button(check))
   await notice(review).waitFor()
   assert.equal(await memo.inputValue(),note)
   assert.equal(await approveButton.isEnabled(),true)
   assert.equal(attempts,1);assert.equal(reads,3)
   await activate(approveButton)
   if(mobile){
    await notice(saved).waitFor()
    await button(refresh).and(page.locator('button:not([disabled])')).waitFor()
   }else{
    await notice(unknown).waitFor()
    assert.equal(await approveButton.isDisabled(),true)
    assert.equal(await notice(saved).count(),0)
    mode='matched'
    await activate(button(check))
    await notice(matched).waitFor()
    assert.equal(await notice(saved).count(),0,'historical match is not proof of this attempt')
   }
   assert.equal(attempts,2);assert.equal(dialogs,2);assert.equal(reads,4)
   assert.equal(await approveButton.count(),0)
   // A second isolated form receives two rows for its selected payment
   // after an uncertain write. It must not be offered as a verified retry.
   mode='retry-fixture'
   await page.reload()
   await dropdowns.first().selectOption(bank)
   await dropdowns.nth(1).selectOption('eventix|'+event)
   await page.getByLabel(/Fixture line/).check()
   await memo.fill(note)
   await activate(approveButton)
   await notice(unknown).waitFor()
   mode='ambiguous'
   await activate(button(check))
   await notice(changedCopy[locale]).waitFor()
   assert.equal(await notice(review).count(),0)
   assert.equal(await memo.inputValue(),'')
   assert.equal(await approveButton.isDisabled(),true)
   assert.equal(attempts,3)
   assert.equal(dialogs,3)
   assert.equal(reads,6)
   await evidence?.finish(page)
   console.log('PASS provider settlement recovery, exact receipt and no automatic write',locale,mobile?'mobile':'desktop')
  }finally{for(const resolve of pending)resolve();await page.close()}
 }
 evidence?.write()
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
