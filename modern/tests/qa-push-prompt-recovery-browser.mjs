import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const url='http://127.0.0.1:39581/'
const swaps={
 'next/navigation':`export function useSearchParams(){return new URLSearchParams(location.search)}`,
 '@/lib/providers':`export function useAuth(){return {user:{id:'fixture'},profile:{approved:true},loading:false}}`,
}
const evidencePlan=browserEvidencePlan({root,fixture:'push-prompt-recovery',bundleUrl:url+'fixture.js',
 tracked:['components/push-permission-prompt.tsx','components/push-permission-prompt-panel.tsx','lib/push-client.ts','lib/push-request-deadline.ts']})
const {outputFiles}=await build({...evidencePlan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 plugins:[{name:'synthetic-identity',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'fixture'}:null)
  p.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:swaps[path]}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {LocaleSync} from './components/locale-sync'
  import {PushPermissionPrompt} from './components/push-permission-prompt'
  createRoot(document.querySelector('main')).render(<><PushPermissionPrompt/><LocaleSync clientRendered/></>)
 `},
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const labels={
 nl:['Pushmeldingen inschakelen?','Later',/^TOESTAAN$/,/Activeren is niet gelukt/],
 fr:['Activer les notifications push ?','Plus tard',/^AUTORISER$/,/activation a échoué/],
 en:['Enable push notifications?','Later',/^ALLOW$/,/Activation failed/],
 de:['Push-Benachrichtigungen aktivieren?','Später',/^(ERLAUBEN|ZULASSEN)$/,/Aktivierung ist fehlgeschlagen|Aktivierung fehlgeschlagen/],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[title,later,allow,retry]] of Object.entries(labels))for(const mobile of [false,true])for(const scenario of ['no-read','no-save','denied','remembered','stalled','revoked']){
  if(process.argv.includes('--permission-revoked-only')&&scenario!=='revoked')continue
  if(process.env.UPT_PUSH_PROMPT_BEFORE==='1'&&(locale!=='nl'||mobile||scenario!=='no-save'))continue
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await evidence?.start(page)
   const unexpected=[],errors=[],configured=Promise.withResolvers(),releaseConfig=Promise.withResolvers()
   page.on('pageerror',error=>errors.push(error.message))
   await page.addInitScript(scenario=>{
    const key='upt-push-prompt-dismissed'
    const get=Storage.prototype.getItem, set=Storage.prototype.setItem
    let permission='default'
    if(scenario==='revoked'){
     window.revokeConsent=()=>{permission='denied'}
     Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{ready:Promise.resolve({pushManager:{getSubscription:async()=>null,subscribe:async()=>{throw Error('revoked permission cannot subscribe')}}})}})
    }
    const schedule=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===45_000?500:ms,...args)
    const locale=document.documentElement?.lang||navigator.language
    document.cookie='uptilldawn-language='+locale+';path=/'
    document.cookie='uptilldawn-language-source=account;path=/'
    window.fixturePromptCalls=0
    window.fixtureDismissReads=0
    if(scenario==='remembered')set.call(localStorage,key,String(Date.now()))
    Storage.prototype.getItem=function(k){
     if(k===key){
      window.fixtureDismissReads++
      if(scenario==='no-read')throw new DOMException('Storage unavailable','SecurityError')
     }
     return get.call(this,k)
    }
    Storage.prototype.setItem=function(k,v){
     if(k===key&&scenario==='no-save')throw new DOMException('Storage unavailable','QuotaExceededError')
     return set.call(this,k,v)
    }
    Object.defineProperty(window,'matchMedia',{value:()=>({matches:true}),configurable:true})
    Object.defineProperty(window,'PushManager',{value:class {},configurable:true})
    Object.defineProperty(window,'Notification',{value:{
     get permission(){return permission},
     async requestPermission(){
      window.fixturePromptCalls++
      if(scenario==='stalled'&&window.fixturePromptCalls===1)
       return new Promise(resolve=>window.finishOldConsent=()=>resolve('granted'))
      permission=scenario==='revoked'?'granted':'denied'
      return permission
     },
    },configurable:true})
   },scenario)
   await page.route('**/*',async r=>{
    const href=r.request().url()
    if(href===url+'fixture.js')return r.fulfill({contentType:'application/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(href===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>`})
    if(href===url+'favicon.ico')return r.fulfill({status:204})
    if(scenario==='revoked'&&href===url+'api/push/config'){
     assert.equal(r.request().method(),'GET')
     configured.resolve()
     await releaseConfig.promise
     return r.fulfill({json:{publicKey:Buffer.from([4,...Array(64).fill(5)]).toString('base64url'),unreadCount:7}})
    }
    unexpected.push(href)
    return r.abort()
   })
   await page.goto(url)
   await page.waitForFunction(()=>window.fixtureDismissReads>=1)
   const banner=page.getByRole('complementary')
   if(scenario==='remembered')assert.equal(await banner.count(),0)
   else{
    await banner.getByText(title,{exact:true}).waitFor({timeout:3200})
    const button=banner.getByRole('button',{name:['denied','stalled','revoked'].includes(scenario)?allow:later,exact:true})
    const activate=()=>mobile?button.tap():button.click()
    await activate()
    if(scenario==='revoked'){
     const requested=await Promise.race([configured.promise.then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),2500))])
     assert.ok(requested,'setup must reach the fixture configuration read')
     await page.evaluate(()=>window.revokeConsent())
     releaseConfig.resolve()
    }
    if(scenario==='stalled'){
     await banner.getByText(retry).waitFor({timeout:2700})
     assert.equal(await button.isEnabled(),true)
     assert.equal(await page.evaluate(()=>window.fixturePromptCalls),1)
     await activate()
     await page.evaluate(()=>window.finishOldConsent())
    }
    await banner.waitFor({state:'detached',timeout:2200})
    assert.equal(await page.evaluate(()=>window.fixturePromptCalls),scenario==='stalled'?2:['denied','revoked'].includes(scenario)?1:0)
   }
   assert.deepEqual(unexpected,[],'dismissing or declining does not register with a server or provider')
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   console.log('PASS push consent '+scenario,locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
