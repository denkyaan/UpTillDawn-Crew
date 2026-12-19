import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {chatFixtureBundle,old,tail,body,pageTime} from './qa-chat-suite-fixture.mjs'

const bundle=await chatFixtureBundle()
const server=createServer((req,res)=>{
 if(req.url==='/bundle.js'){res.writeHead(200,{'content-type':'text/javascript; charset=utf-8'});res.end(bundle)}
 else{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end('<!doctype html><html lang="nl"><main></main><script src="/bundle.js"></script></html>')}
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'nl-BE'})
 await page.addInitScript(()=>{
  Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
 })
 const errors=[]
 page.on('pageerror',error=>{errors.push(error.message);console.error(error.message,error.stack)})
 await page.goto(origin+'/chat')
 await page.getByText('Oudste zichtbare bericht',{exact:true}).waitFor({timeout:8000})
 const opened=page.locator('[data-chat-focused-message]')
 await page.getByRole('button',{name:'Vastgepind',exact:true}).click()
 await page.getByRole('button',{name:/Vastgezet oud bericht/}).click()
 await opened.getByText(body,{exact:true}).waitFor()
 assert.equal(await page.locator('[data-message-id="'+old+'"]').count(),0)
 await opened.getByRole('button',{name:'Sluiten'}).click()
 await opened.waitFor({state:'detached'})
 await page.getByRole('button',{name:'Oudere berichten laden',exact:true}).click()
 await page.getByText('Even oud bericht net onder de paginagrens',{exact:true}).waitFor()
 assert.equal(await page.evaluate(()=>window.historyCursor),`created_at.lt.${pageTime},and(created_at.eq.${pageTime},id.lt.${tail})`)
 const search=async term=>{
  await page.getByRole('button',{name:'Zoeken in chat',exact:true}).click()
  await page.getByPlaceholder('Zoek in chat…').fill(term)
  await page.getByRole('button',{name:'Zoek',exact:true}).click()
 }
 await search('oud')
 await page.getByRole('button',{name:/Ouder zoekresultaat/}).click()
 await opened.getByText(body,{exact:true}).waitFor()
 await opened.getByRole('button',{name:'Sluiten'}).click()
 await search('weg')
 await page.getByRole('button',{name:/Verdwenen resultaat/}).click()
 await page.getByRole('status').getByText('Dit bericht is niet meer beschikbaar.').waitFor()
 assert.deepEqual(errors,[])
 console.log('PASS: pin and search open old message, tied-timestamp pagination keeps the correct cursor, missing message shows feedback')
}finally{await browser.close();server.close()}
