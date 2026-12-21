import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const event='aaaabbbb-cccc-dddd-eeee-000000000001',id='aaaabbbb-cccc-dddd-eeee-000000000002'
const source='external_id,external_event_id,quantity,gross_amount,currency,sold_at\nTKT-001,LOCAL-SAMPLE,2,30.00,EUR,2026-10-30T20:00:00+01:00\n'
const compiled=await build({stdin:{sourcefile:'ticket-timeout-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import MappedTicketImportPreview from './components/administration/mapped-ticket-import-preview'
 createRoot(document.querySelector('main')).render(<MappedTicketImportPreview locale={new URLSearchParams(location.search).get("locale")} events={[{id:'${event}',name:'Fixture event'}]}/>)
`},jsx:'automatic',bundle:true,write:false,plugins:[{name:'fixture-navigation',setup(p){
 p.onResolve({filter:/^next\/navigation$/},a=>({path:a.path,namespace:'fixture'}))
 p.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const useRouter=()=>({refresh(){window.fixtureRefresh=(window.fixtureRefresh||0)+1}})'}))
}}]})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(compiled.outputFiles[0].contents)}
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const mappingOnly=process.env.UPT_TICKET_MAPPINGS_ONLY==='1'
const beforeMapping=process.env.UPT_TICKET_MAPPINGS_BEFORE==='1'
const labels={
 nl:['Koppelingen vernieuwen','Koppelingen konden niet worden geladen.','Koppelingen en verkoopoverzicht controleren','Import niet bevestigd. Controleer het verkoopoverzicht voordat je opnieuw importeert.','Opgeslagen: 0'],
 en:['Refresh mappings','Unable to load mappings.','Check mappings and sales report','Import not confirmed. Check the sales report before importing again.','Saved: 0'],
 fr:['Actualiser les associations','Impossible de charger les associations.','Vérifier les associations et le registre des ventes','Import non confirmé. Vérifiez le registre des ventes avant de réimporter.','Enregistrées: 0'],
 de:['Zuordnungen aktualisieren','Zuordnungen konnten nicht geladen werden.','Zuordnungen und Verkaufsbericht prüfen','Import nicht bestätigt. Prüfe den Verkaufsbericht, bevor du erneut importierst.','Gespeichert: 0'],
}
const reached=async read=>{
 for(let tries=0;tries<100;tries++){
  if(read())return
  await new Promise(resolve=>setTimeout(resolve,20))
 }
 throw Error('Expected synthetic request was not intercepted')
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[refresh,readFailed,checkReport,unconfirmed,saved]] of Object.entries(labels)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   page.setDefaultTimeout(5000)
   const pending=[]
   let reads=0,writes=0,externalId='LOCAL-SAMPLE',mappingStage='ready'
   try{
    await page.clock.install()
    await page.route('**/*',async r=>{
     const u=new URL(r.request().url()),method=r.request().method()
     if(u.origin!==origin)return r.abort()
     if(u.pathname==='/api/administration/provider-mappings'&&method==='GET'){
      reads++
      if(mappingOnly){
       const mapping={id,provider:'eventix',event_id:event,external_event_id:externalId,enabled:true}
       const mappings=mappingStage==='malformed'?[null]:
        mappingStage==='duplicate'?[mapping,{...mapping,id:id.toUpperCase(),external_event_id:'OTHER'}]:
        mappingStage==='known-empty'?[{...mapping,enabled:false},{...mapping,id:event,provider:'eventpay'}]:[mapping]
       return r.fulfill({json:{mappings}})
      }
      if(reads===1){await new Promise(resolve=>pending.push(resolve));return r.fulfill({status:503}).catch(()=>{})}
      return r.fulfill({json:{mappings:[{id,provider:'eventix',event_id:event,external_event_id:externalId,enabled:true}]}})
     }
     if(u.pathname==='/api/administration/ticketing/import'&&method==='POST'){
      const req=r.request()
      const fields=await new Response(req.postDataBuffer(),{headers:{'content-type':req.headers()['content-type']}}).formData()
      assert.equal(fields.get('eventId'),event);assert.equal(fields.get('mappingId'),id)
      assert.equal(fields.get('source'),'eventix');assert.equal(fields.get('externalEventId'),'LOCAL-SAMPLE')
      assert.equal(await fields.get('file').text(),source)
      writes++
      if(mappingOnly)return r.fulfill({json:{result:writes===1?{inserted:1,skipped:0}:{id,inserted:0,skipped:1}}})
      if(writes===1){await new Promise(resolve=>pending.push(resolve));return r.fulfill({status:503}).catch(()=>{})}
      assert.equal(writes,2,'only an explicit new submission sends another request')
      return r.fulfill({json:{result:{id,inserted:0,skipped:1}}})
     }
     return r.continue()
    })
    await page.goto(origin+'/?locale='+locale)
    const file=page.locator('input[type=file]'),save=page.locator('main button').last()
    const reload=page.getByRole('button',{name:refresh,exact:true})
    const activate=button=>mobile?button.tap():button.click()
    const enabled=button=>button.and(page.locator('button:not([disabled])')).waitFor()
    if(mappingOnly){
     const empty={
      nl:'Geen actieve koppelingen gevonden.',fr:'Aucune association active.',
      en:'No active mappings.',de:'Keine aktiven Zuordnungen.',
     }[locale]
     await file.waitFor({state:'visible'})
     await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
     await enabled(save)
     for(const invalid of beforeMapping?['malformed']:['malformed','duplicate']){
      mappingStage=invalid
      await activate(reload)
      if(beforeMapping){
       await page.getByText(empty,{exact:false}).waitFor()
       assert.equal(await file.count(),0)
       assert.equal(writes,0)
       console.log('REPRO malformed mapped-ticket read falsely clears preview as an empty list',locale,mobile?'mobile':'desktop')
       continue
      }
      await page.getByRole('alert').getByText(readFailed,{exact:true}).waitFor()
      assert.equal(await page.getByText(empty,{exact:false}).count(),0)
      assert.match(await file.inputValue(),/fixture\.csv$/)
      assert.equal(await save.isDisabled(),true)
      mappingStage='ready'
      await activate(reload)
      await enabled(save)
      assert.match(await file.inputValue(),/fixture\.csv$/)
     }
     if(!beforeMapping){
      mappingStage='known-empty'
      await activate(reload)
      await page.getByText(empty,{exact:false}).waitFor()
      assert.equal(await file.count(),0)
      assert.equal(await page.getByRole('alert').count(),0)
      mappingStage='ready'
      await activate(reload)
      await file.waitFor({state:'visible'})
      assert.equal(await file.inputValue(),'')
      assert.equal(await save.isDisabled(),true)
      assert.equal(writes,0)
      await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
      await enabled(save)
      await activate(save)
      await page.getByText(unconfirmed,{exact:true}).waitFor()
      assert.equal(await save.isDisabled(),true)
      assert.equal(writes,1)
      assert.equal(await page.evaluate(()=>window.fixtureRefresh),undefined)
      await activate(page.getByRole('button',{name:checkReport,exact:true}))
      await enabled(save)
      assert.equal(writes,1)
      assert.match(await file.inputValue(),/fixture\.csv$/)
      await activate(save)
      await page.getByRole('status').filter({hasText:saved}).waitFor()
      assert.equal(writes,2)
      console.log('PASS mapped ticket catalogue and unconfirmed receipt recovery',locale,mobile?'mobile':'desktop')
     }
     continue
    }
    await reached(()=>reads===1)
    await page.clock.fastForward(9000)
    await page.getByText(readFailed,{exact:true}).waitFor()
    assert.equal(writes,0)
    await activate(reload)
    await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.alloc(0)})
    assert.equal(await file.inputValue(),'')
    assert.equal(await save.isDisabled(),true)
    const malformed=source+'\nTKT-002,LOCAL-SAMPLE,0,4.00,EUR,2026-10-30T20:00:00+01:00\n'
    await file.setInputFiles({name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from(malformed)})
    await page.getByRole('status').filter({hasText:/\(4\)$/}).waitFor()
    assert.equal(await save.isDisabled(),true)
    assert.equal(writes,0)
    await file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
    await enabled(save)
    await activate(reload)
    await enabled(save)
    assert.equal(reads,3)
    assert.match(await file.inputValue(),/fixture\.csv$/)
    await save.evaluate(button=>{button.click();button.click()})
    await reached(()=>pending.length===2)
    await page.clock.fastForward(20500)
    await page.getByText(unconfirmed,{exact:true}).waitFor()
    assert.equal(await save.isDisabled(),true)
    assert.equal(writes,1)
    assert.equal(reads,3,'no automatic request on an unknown import')
    assert.match(await file.inputValue(),/fixture\.csv$/)
    await activate(page.getByRole('button',{name:checkReport,exact:true}))
    await enabled(save)
    assert.equal(reads,4)
    assert.equal(writes,1)
    assert.equal(await page.evaluate(()=>window.fixtureRefresh),1)
    assert.match(await file.inputValue(),/fixture\.csv$/)
    await activate(save)
    await page.getByRole('status').filter({hasText:saved}).waitFor()
    assert.equal(writes,2)
    externalId='LOCAL-NEXT'
    await activate(reload)
    await page.getByRole('combobox').locator('option').filter({hasText:externalId}).waitFor({state:'attached'})
    assert.equal(await file.inputValue(),'')
    assert.equal(await save.isDisabled(),true)
    assert.equal(writes,2)
    console.log('PASS mapped ticket CSV timeout/recheck, same mapping retained, changed mapping clears',locale,mobile?'mobile':'desktop')
   }finally{for(const resolve of pending)resolve();await page.close()}
  }
 }
}finally{
 await browser.close()
 await new Promise(resolve=>server.close(resolve))
}
