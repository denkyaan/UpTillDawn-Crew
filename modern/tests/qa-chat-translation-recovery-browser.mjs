import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {chatFixtureBundle,tail} from './qa-chat-suite-fixture.mjs'

const bundle=await chatFixtureBundle()
// The local harness shortens simulated waiting, never the assertions. The
// standalone Node suite proves the actual 12-second budget.
let attempts=[]
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname==='/bundle.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'});return res.end(bundle)}
 if(url.pathname==='/api/translate-chat'){
  let bytes=''
  for await(const part of req)bytes+=part
  const body=JSON.parse(bytes)
  attempts.push([req.method,body.text,body.targetLanguage])
  res.writeHead(200,{'content-type':'application/json'})
  if(attempts.length===1)return res.write(JSON.stringify({translated:'Not yet confirmed'}))
  if(attempts.length===2)return res.end(JSON.stringify({translated:'Contradictory success',error:'fixture'}))
  return res.end(JSON.stringify({translated:'Confirmed translated fixture'}))
 }
 if(url.pathname!=='/chat'){res.writeHead(404);return res.end()}
 const locale=url.searchParams.get('locale')
 res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
 return res.end('<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
const timed={nl:'Bericht kon niet worden vertaald.',fr:'Le message n’a pas pu être traduit.',en:'The message could not be translated.',de:'Die Nachricht konnte nicht übersetzt werden.'}
const copies={
 nl:['Vertaal','Origineel','Live chatvertaling is niet beschikbaar op dit toestel.'],
 fr:['Traduire','Original','La traduction en direct du chat n’est pas disponible sur cet appareil.'],
 en:['Translate','Original','Live chat translation is not available on this device.'],
 de:['Übersetzen','Original','Live-Chat-Übersetzung ist auf diesem Gerät nicht verfügbar.'],
}
try{
 for(const [locale,[translate,original,unavailable]] of Object.entries(copies))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,locale})
  const observed=[],errors=[]
  page.on('pageerror',error=>errors.push(String(error)))
  await page.route('**/*',route=>{
   if(new URL(route.request().url()).origin===origin)return route.continue()
   observed.push(route.request().url())
   return route.abort()
  })
  attempts=[]
  try{
   page.setDefaultTimeout(7500)
   await page.addInitScript(()=>{
    const real=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...a)=>real(fn,ms===12_000?150:ms,...a)
    Object.defineProperty(globalThis,'Translator',{configurable:true,value:undefined})
    Object.defineProperty(globalThis,'LanguageDetector',{configurable:true,value:undefined})
   })
   await page.goto(origin+'/chat?locale='+locale)
   const message=page.locator('[data-message-id="'+tail+'"]')
   const tap=target=>mobile?target.tap():target.click()
   const action=message.getByRole('button',{name:translate,exact:true})
   for(let i=0;i<2;i++){
    await tap(action)
    await page.getByRole('status').filter({hasText:i===0?timed[locale]:unavailable}).waitFor()
    await message.getByText('Oudste zichtbare bericht',{exact:true}).waitFor()
    assert.equal(await message.getByText(/Not yet confirmed|Contradictory success/).count(),0)
    assert.equal(attempts.length,i+1)
   }
   await tap(action)
   await message.getByText('Confirmed translated fixture',{exact:true}).waitFor()
   await tap(message.getByRole('button',{name:original,exact:true}))
   await message.getByText('Oudste zichtbare bericht',{exact:true}).waitFor()
   assert.deepEqual(attempts,Array.from({length:3},()=>['POST','Oudste zichtbare bericht',locale]))
   assert.deepEqual(observed,[]);assert.deepEqual(errors,[])
   console.log('PASS real ChatClient translation: bounded fallback, verified manual retry, original preserved',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser.close();server.closeAllConnections();server.close()}
