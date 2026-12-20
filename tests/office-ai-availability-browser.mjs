import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'
import {nativeAdministrationAssistant} from '../modern/src/api/native-final-ai-assistants.ts'

const root=resolve(import.meta.dirname,'..')
const route='app/(app)/portals/administration/modules/ai/page.tsx'
const chat='components/administration/administration-ai-chat.tsx'
const port=39599, origin='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'office-assistant-bounded-recovery',tracked:[route,chat],bundleUrl:origin+'/fixture.js'})
const stubs={
 '@/lib/administration/page-access':`
 export const administrationPageAccess=async()=>({ok:true,user:{id:'fixture-person'},db:{
  rpc:(name,args)=>({retry:enabled=>{if(enabled!==false)throw Error('Unexpected permission retry');return {abortSignal:signal=>globalThis.checkOptionalAdmin(name,args,signal)}}})
 }})`,
 '@/lib/server-locale':`export const requestUiLocale=async()=>document.documentElement.lang`,
 '@/components/admin/platform-ai-assistant':`export const PlatformAiAssistant=()=>null`,
 '@/components/administration/administration-ai-booking-notes':`export const AdministrationAiBookingNotes=()=>null`,
 'next/navigation':`export const redirect=path=>{throw Error('unexpected redirect '+path)}`,
}
const {outputFiles}=await build({
 outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 define:{'process.env.NODE_ENV':'"development"'},
 stdin:{sourcefile:'office-ai-recovery-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Page from './${route}'
 const mode=new URLSearchParams(location.search).get('mode')
 globalThis.checkOptionalAdmin=(name,args,signal)=>{
  globalThis.optionalReads=(globalThis.optionalReads??0)+1
  if(name!=='upt_is_admin'||args.uid!=='fixture-person')throw Error('Unexpected permission query')
  if(mode==='slow')return new Promise(()=>{signal.addEventListener('abort',()=>{globalThis.optionalAborted=true},{once:true})})
  return Promise.resolve(mode==='yes'?{data:true,error:null}:mode==='error'?{data:true,error:{message:'fixture'}}:{data:'true',error:null})
 }
 Page({searchParams:Promise.resolve({})}).then(view=>createRoot(document.querySelector('#fixture')).render(view))
 `},
 plugins:[{name:'office-assistant-loopback-only',setup(builder){
  builder.onResolve({filter:/^(?:@\/|next\/navigation$)/},args=>args.path in stubs?
   {path:args.path,namespace:'synthetic'}:builder.resolve(resolve(root,args.path.slice(2)),{kind:args.kind,resolveDir:root}))
  builder.onLoad({filter:/.*/,namespace:'synthetic'},args=>({loader:'js',contents:stubs[args.path]}))
 }}],
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const labels={
 nl:['Administratieve AI-assistent','Vraag stellen','De AI-assistent is momenteel niet beschikbaar.','Gesprek wissen'],
 fr:['Assistant IA administratif','Envoyer','L’assistant IA est indisponible.','Effacer la conversation'],
 en:['Administration AI assistant','Ask AI','The AI assistant is unavailable.','Clear conversation'],
 de:['Verwaltungs-KI-Assistent','KI fragen','Der KI-Assistent ist nicht verfügbar.','Gespräch löschen'],
}
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 const {pathname,searchParams}=new URL(req.url,origin)
 if(pathname!=='/portals/administration/modules/ai'){res.statusCode=404;return res.end()}
 const locale=searchParams.get('locale')
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><html lang="'+(locale in labels?locale:'nl')+'"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="fixture"></div><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[title,send,error,clear]] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await context.addInitScript(()=>{
    const schedule=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===3200||ms===25000?125:ms,...args)
    const real=window.fetch.bind(window)
    window.fetch=(url,options)=>{
     if(url==='/api/administration/assistant'&&!window.allowReply){
      window.requestCount=(window.requestCount??0)+1
      return Promise.resolve({ok:true,status:200,json:()=>new Promise(()=>options.signal?.addEventListener('abort',()=>{window.bodyAborted=true},{once:true}))})
     }
     return real(url,options)
    }
   })
   const posts=[]
   let sourceReads=0,bindingAvailable=false
   const db={from(){
    sourceReads++
    const query={then(resolve,reject){return Promise.resolve({data:[],count:0,error:null}).then(resolve,reject)}}
    for(const name of ['select','limit','or','in','eq','lt','gte','lte','order','retry','abortSignal'])query[name]=()=>query
    return query
   }}
   await context.route('**/*',async request=>{
    const url=new URL(request.request().url())
    if(url.origin!==origin)return request.abort()
    if(url.pathname!=='/api/administration/assistant')return request.continue()
    assert.equal(request.request().method(),'POST')
    const payload=request.request().postDataJSON()
    posts.push(payload)
    const result=await nativeAdministrationAssistant(db,new Request(url,{method:'POST',
     headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify(payload),
    }),bindingAvailable?{run:async()=>({response:'Fictional reply'})}:{run:null})
    return request.fulfill({status:result.status,contentType:'application/json',body:await result.text()})
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   await evidence?.start(page)
   const target=origin+'/portals/administration/modules/ai?locale='+locale
   await page.goto(target+'&mode=slow')
   const textbox=page.getByRole('textbox',{name:title,exact:true})
   await textbox.fill('Fictional question')
   assert.equal(await page.evaluate(()=>window.optionalReads),1)
   assert.equal(await page.evaluate(()=>window.optionalAborted),true)
   assert.equal(await page.getByText('Admin AI',{exact:true}).count(),0)
   const tapOrClick=locator=>mobile?locator.tap():locator.click()
   await tapOrClick(page.getByRole('button',{name:send,exact:true}))
   await page.getByRole('alert').filter({hasText:error.replace('’',"'")}).waitFor()
   assert.equal(await textbox.inputValue(),'Fictional question')
   assert.deepEqual(await page.evaluate(()=>[window.requestCount,window.bodyAborted]),[1,true])
   assert.equal(posts.length,0)
   await page.evaluate(()=>{window.allowReply=true})
   await tapOrClick(page.getByRole('button',{name:send,exact:true}))
   await page.getByRole('alert').filter({hasText:error.replace('’',"'")}).waitFor()
   assert.equal(await textbox.inputValue(),'Fictional question')
   assert.equal(sourceReads,0)
   assert.deepEqual(posts,[{message:'Fictional question',locale,history:[]}])
   bindingAvailable=true
   await tapOrClick(page.getByRole('button',{name:send,exact:true}))
   await page.getByRole('log').getByText('Fictional reply',{exact:true}).waitFor()
   assert.deepEqual(posts,[0,1].map(()=>({message:'Fictional question',locale,history:[]})))
   assert.equal(sourceReads,12)
   await tapOrClick(page.getByRole('button',{name:clear,exact:true}))
   assert.equal(await page.getByRole('log').count(),0)
   assert.equal(page.url(),target+'&mode=slow')
   for(const mode of ['error','malformed','yes']){
    await page.goto(target+'&mode='+mode)
    await textbox.waitFor()
    assert.equal(await page.getByText('Admin AI',{exact:true}).count(),mode==='yes'?1:0)
    assert.equal(await page.evaluate(()=>window.optionalReads),1)
   }
   await evidence?.finish(page)
   console.log('PASS optional Office AI rights timeout and safe same-page reply recovery',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
