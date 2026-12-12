/** Real Admin assistant component with loopback transport doubles. No model or data requests. */
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39181'
const first='11111111-1111-4111-8111-111111111111',next='22222222-2222-4222-8222-222222222222'
const evidence=browserEvidencePlan({root,fixture:'operational-admin-ai-recovery',
 tracked:['components/admin/platform-ai-assistant.tsx'],bundleUrl:origin+'/bundle.js'})
const {outputFiles}=await build({...evidence.buildOptions,absWorkingDir:root,alias:{'@':root},nodePaths:[resolve(root,'modern/node_modules')],bundle:true,jsx:'automatic',write:false,
 define:{'process.env.NODE_ENV':'"production"'},
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {useState} from 'react'
  import {createRoot} from 'react-dom/client'
  import {PlatformAiAssistant} from './components/admin/platform-ai-assistant'
  function Example(){
   const [event,setEvent]=useState('${first}')
   return <><button onClick={()=>setEvent('${next}')}>Next fixture event</button>
    <PlatformAiAssistant eventId={event} contextKey="sales" contextLabel={event=== '${first}'?'Opening fixtures':'Closing fixtures'}/></>
  }
  createRoot(document.querySelector('main')).render(<Example/>)
 `},
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const coverage=evidence.track(outputFiles)
const labels={
 nl:['VRAAG AI','AI-assistent is tijdelijk niet beschikbaar.','Analyseert de huidige operationele context.','Geen antwoord ontvangen.'],
 fr:['DEMANDER','L’assistant IA est indisponible.','Analyse le contexte opérationnel actuel','Aucune réponse reçue.'],
 en:['ASK AI','AI assistant is temporarily unavailable.','Analyzes current operational context','No response received.'],
 de:['KI FRAGEN','KI-Assistent ist vorübergehend nicht verfügbar.','Analysiert den aktuellen Betriebsstatus','Keine Antwort erhalten.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 for(const [lang,[submit,unavailable,hint,empty]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale:lang+'-BE',isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:850}})
  try{
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   await coverage?.start(page)
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   await context.addCookies([{name:'uptilldawn-language',value:lang,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.route('**/*',route=>{
    const loc=new URL(route.request().url())
    if(loc.origin!==origin)return route.abort('blockedbyclient')
    if(loc.pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(loc.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort('blockedbyclient')
   })
   await context.addInitScript(()=>{
    const initialFetch=window.fetch
    const initialTimer=window.setTimeout.bind(window)
    window.__fixture={calls:[],aborted:0,stall:null,next:'stall'}
    window.setTimeout=(fn,ms,...rest)=>initialTimer(fn,ms===30_000?500:ms,...rest)
    window.fetch=(url,options)=>{
     if(url!=='/api/admin-assistant')return initialFetch(url,options)
     const f=window.__fixture
     f.calls.push({method:options.method,cache:options.cache,...JSON.parse(options.body)})
     if(f.next==='stall')return new Promise((_resolve,reject)=>{
      options.signal?.addEventListener('abort',()=>{f.aborted++;reject(new DOMException('Aborted','AbortError'))},{once:true})
     })
     if(f.next==='late')return new Promise(resolve=>{
      f.stall=()=>resolve(Response.json({answer:'STALE FICTIONAL RESPONSE'}))
      options.signal?.addEventListener('abort',()=>{f.aborted++},{once:true})
     })
     if(f.next==='fail')return Promise.resolve(Response.json({error:'AI gaf geen bruikbaar antwoord.'},{status:502}))
     if(f.next==='legacy')return Promise.resolve(Response.json({answer:'   '}))
     return Promise.resolve(Response.json({answer:'LOCAL FIXTURE ANSWER'}))
    }
   })
   await page.goto(origin)
   const box=page.getByRole('textbox')
   const send=page.getByRole('button',{name:submit,exact:true})
   const reply=page.getByRole('status')
   const setup=mode=>page.evaluate(value=>{window.__fixture.next=value},mode)
   const state=()=>page.evaluate(()=>({calls:window.__fixture.calls,aborted:window.__fixture.aborted}))
   assert.equal(await send.isDisabled(),true)
   const label=await box.getAttribute('aria-label')
   assert.ok(label)
   assert.match(await box.evaluate(node=>document.getElementById(node.getAttribute('aria-describedby'))?.textContent??''),new RegExp(hint,'i'))
   await box.fill('   test question   ')
   await box.dispatchEvent('keydown',{key:'Enter',isComposing:true})
   assert.equal((await state()).calls.length,0)
   await box.press('Enter')
   await reply.getByText(unavailable,{exact:true}).or(reply.filter({hasText:unavailable})).waitFor()
   assert.deepEqual(await state(),{calls:[{method:'POST',cache:'no-store',message:'test question',locale:lang,eventId:first,contextKey:'sales'}],aborted:1})
   assert.equal(await box.inputValue(),'   test question   ')
   await setup('fail')
   await send.click()
   await reply.filter({hasText:unavailable}).waitFor()
   assert.equal(await reply.textContent(),unavailable)
   await setup('legacy')
   await send.click()
   await reply.filter({hasText:empty}).waitFor()
   await setup('late')
   await send.click()
   await page.waitForFunction(()=>Boolean(window.__fixture.stall))
   await page.getByRole('button',{name:'Next fixture event'}).click()
   await box.fill('next question')
   await page.evaluate(()=>window.__fixture.stall())
   assert.equal(await page.getByText('STALE FICTIONAL RESPONSE').count(),0)
   await setup('success')
   await send.click()
   await reply.filter({hasText:'LOCAL FIXTURE ANSWER'}).waitFor()
   const actual=await state()
   assert.equal(actual.calls.length,5)
   assert.equal(actual.aborted,2)
   assert.deepEqual(actual.calls.at(-1),{method:'POST',cache:'no-store',message:'next question',locale:lang,eventId:next,contextKey:'sales'})
   assert.deepEqual(errors,[])
   await coverage?.finish(page)
   console.log('PASS operational Admin AI: localized timeout/retry and old event cancellation',lang,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 coverage?.write()
}finally{await browser.close()}
