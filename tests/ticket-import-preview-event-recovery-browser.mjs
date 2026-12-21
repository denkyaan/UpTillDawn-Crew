import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const [first,second]=[1,2].map(n=>'aaaabbbb-cccc-4ddd-8eee-'+String(n).padStart(12,'0'))
const csv=id=>'external_id,event_id,quantity,gross_amount,currency,sold_at\nTKT-001,'+id+',2,30.00,EUR,2026-10-30T20:00:00+01:00\n'
const compiled=await build({stdin:{sourcefile:'ticket-preview-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import TicketImportPreview from './components/administration/ticket-import-preview'
 function Fixture(){
  const [events,setEvents]=useState([{id:'${first}',name:'Fixture event one'},{id:'${second}',name:'Fixture event two'}])
  window.setFixtureEvents=setEvents
  return <TicketImportPreview locale={new URLSearchParams(location.search).get("locale")} events={events}/>
 }
 createRoot(document.querySelector('main')).render(<Fixture/>)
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
const before=process.env.UPT_TICKET_PREVIEW_EVENT_BEFORE==='1'
const labels={
 nl:['Verkopen opslaan','Opnieuw proberen met dezelfde gegevens','Opgeslagen: 1','Kies een beschikbaar evenement om te importeren.'],
 fr:['Enregistrer les ventes','Réessayer avec les mêmes données','Enregistrées: 1','Choisissez un événement disponible pour importer les ventes.'],
 en:['Save sales','Retry with the same details','Saved: 1','Choose an available event to import sales.'],
 de:['Verkäufe speichern','Mit denselben Angaben erneut versuchen','Gespeichert: 1','Wähle eine verfügbare Veranstaltung für den Import aus.'],
}
const one={id:first,name:'Fixture event one'},two={id:second,name:'Fixture event two'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[saveLabel,retryLabel,savedLabel,missingLabel]] of Object.entries(labels)){
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,acceptDownloads:true})
   page.setDefaultTimeout(5000)
   const calls=[]
   let unknown=false
   try{
    await page.route('**/*',async r=>{
     const u=new URL(r.request().url()),method=r.request().method()
     if(u.origin!==origin)return r.abort()
     if(u.pathname!=='/api/administration/ticketing/import')return r.continue()
     assert.equal(method,'POST')
     const req=r.request()
     const fields=await new Response(req.postDataBuffer(),{headers:{'content-type':req.headers()['content-type']}}).formData()
     calls.push([fields.get('eventId'),fields.get('source'),await fields.get('file').text()])
     return r.fulfill({status:unknown?503:200,json:unknown?{error:'import_interrupted'}:{result:{id:first,inserted:1,skipped:0}}})
    })
    await page.goto(origin+'/?locale='+locale)
    const chooser=page.getByRole('combobox'),file=page.locator('input[type=file]'),save=page.getByRole('button',{name:saveLabel,exact:true})
    const example=page.locator('a[download="ticket-sales-example.csv"]')
    const activate=button=>mobile?button.tap():button.click()
    const upload=id=>file.setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(csv(id))})
    const enabled=button=>button.and(page.locator('button:not([disabled])')).waitFor()
    const events=values=>page.evaluate(list=>window.setFixtureEvents(list),values)
    await upload(first)
    await enabled(save)
    await events([two])
    await chooser.getByRole('option',{name:two.name}).waitFor({state:'attached'})
    assert.equal(await chooser.inputValue(),second)
    if(before){
     assert.ok(decodeURIComponent(await example.getAttribute('href')).includes(first))
     assert.equal(await save.isEnabled(),true)
     await activate(save)
     assert.equal(calls.length,0)
     console.log('REPRO stale ticket preview displays replacement event but cannot submit',locale,mobile?'mobile':'desktop')
     continue
    }
    await file.and(page.locator('input:not([disabled])')).waitFor()
    assert.equal(await file.inputValue(),'')
    assert.ok(decodeURIComponent(await example.getAttribute('href')).includes(second))
    assert.equal(await save.isDisabled(),true)
    await upload(second)
    await enabled(save)
    unknown=true
    await activate(save)
    const retry=page.getByRole('button',{name:retryLabel,exact:true})
    await retry.waitFor()
    assert.deepEqual(calls,[[second,'eventix',csv(second)]])
    await events([one])
    await page.getByRole("status").getByText(missingLabel,{exact:true}).waitFor()
    assert.equal(await retry.isDisabled(),true)
    assert.equal(await example.count(),0)
    assert.equal(calls.length,1)
    await events([one,two])
    await enabled(retry)
    assert.equal(await chooser.inputValue(),second)
    assert.match(await file.inputValue(),/fixture\.csv$/)
    assert.equal(calls.length,1)
    unknown=false
    page.once('dialog',dialog=>dialog.accept())
    await activate(retry)
    await page.getByRole('status').filter({hasText:savedLabel}).waitFor()
    assert.deepEqual(calls,Array(2).fill([second,'eventix',csv(second)]))
    await events([])
    await page.getByRole("status").getByText(missingLabel,{exact:true}).waitFor()
    assert.equal(await file.isDisabled(),true)
    assert.equal(await save.isDisabled(),true)
    await events([one])
    await file.and(page.locator('input:not([disabled])')).waitFor()
    assert.equal(await chooser.inputValue(),first)
    assert.equal(await file.inputValue(),'')
    assert.equal(calls.length,2)
    console.log('PASS ticket preview event replacement, receipt retry and empty catalogue recovery',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }
}finally{
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
