import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const before=process.env.UPT_PUSH_WORKER_BEFORE==='1'
let asset
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8')
  return res.end(asset)
 }
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'push-worker-settings-and-logout',bundleUrl:origin+'/fixture.js',
 tracked:['lib/push-client.ts','components/push-notification-settings.tsx','components/layout/topbar.tsx']})
const swaps={
 'next/link':"export default function Link(){return null}",
 'next/image':"export default function Image(){return null}",
 'next/navigation':"export function usePathname(){return '/settings'}",
 '@/lib/providers':"export function useAuth(){return {roles:['staff'],isAdmin:false}}; export function useDisplayName(){return 'Fixture'}",
 '@/lib/actions/auth':"export async function signOut(){window.fixtureLogouts++}",
}
const {outputFiles}=await build({
 absWorkingDir:root,bundle:true,write:false,jsx:'automatic',outfile:'fixture.js',...plan.buildOptions,
 plugins:[{name:'fixture-auth',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'fixture'}:null)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:swaps[path]}))
 }}],
 stdin:{sourcefile:'push-worker-recovery.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {Topbar} from './components/layout/topbar'
 import {refreshPushBadge} from './lib/push-client'
 window.fixtureStartBadge=()=>{window.fixtureBadgePending=refreshPushBadge()}

 import {PushNotificationSettings} from './components/push-notification-settings'
 const locale=new URLSearchParams(location.search).get('locale')
 document.documentElement.lang=locale
 window.fixtureReadyReads=0
 window.fixtureLogouts=0
 window.fixturePushCalls=[]
 window.fixtureUnsubscribe=0
 window.fixtureBadge=[]
 Object.defineProperty(navigator,'setAppBadge',{configurable:true,value:async count=>{window.fixtureBadge.push(['set',count])}})
 Object.defineProperty(navigator,'clearAppBadge',{configurable:true,value:async()=>{window.fixtureBadge.push(['clear'])}})
 let local=null,open
 const pending=new Promise(resolve=>{open=resolve})
 const key=new Uint8Array([4,...Array(64).fill(1)])
 const encodedKey=btoa(String.fromCharCode(...key)).replace(/=/g,'')
 const subscription={
  endpoint:'https://fixture.invalid/endpoint',
  options:{applicationServerKey:key.buffer},
  toJSON:()=>({endpoint:'https://fixture.invalid/endpoint',keys:{p256dh:'fake',auth:'fake'}}),
  unsubscribe:async()=>{
   window.fixtureUnsubscribe++
   if(window.fixtureLocalDetachFails)return false
   local=null
   return true
  },
 }
 const registration={pushManager:{
  getSubscription:async()=>local,
  subscribe:async()=>{local=subscription;return subscription},
 }}
 window.fixtureResolveWorker=()=>open(registration)
 Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{get ready(){window.fixtureReadyReads++;return pending}}})
 Object.defineProperty(window,'PushManager',{configurable:true,value:class {}})
 Object.defineProperty(window,'Notification',{configurable:true,value:{permission:'granted'}})
 window.fetch=async (resource,options={})=>{
  const method=options.method||'GET'
  window.fixturePushCalls.push([method,String(resource)])
  if(String(resource)==='/api/push/config'){
   if(window.fixtureHoldBadge)return new Promise(resolve=>{
    window.fixtureFinishBadge=()=>resolve(Response.json({publicKey:encodedKey,unreadCount:8}))
   })
   return Response.json({publicKey:encodedKey,unreadCount:null})
  }
  if(method==='POST'){
   const submissions=window.fixturePushCalls.filter(([method])=>method==='POST').length
   return Response.json({ok:true,id:submissions===1?null:'1943397b-a8c0-496c-9e44-2051a3303341'})
  }
  if(method==='DELETE'&&window.fixtureRemoveNow)return Response.json({ok:true})
  if(method==='DELETE')return new Promise((_resolve,reject)=>options.signal?.addEventListener('abort',()=>reject(Error('Fixture fetch aborted')),{once:true}))
  throw Error('Unexpected request')
 }
 createRoot(document.querySelector('main')).render(<><Topbar/><PushNotificationSettings locale={locale}/></>)
 `},
})
asset=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const labels={
 nl:['PUSHMELDINGEN INSCHAKELEN','De pushinstellingen konden niet worden geladen.','UITSCHAKELEN','Het uitschakelen is niet bevestigd. Probeer opnieuw.'],
 fr:['ACTIVER LES NOTIFICATIONS PUSH','Impossible de charger les paramètres push.','DÉSACTIVER','La désactivation n’a pas été confirmée. Réessayez.'],
 en:['ENABLE PUSH NOTIFICATIONS','Unable to load push settings.','DISABLE','Disabling notifications was not confirmed. Try again.'],
 de:['PUSH-BENACHRICHTIGUNGEN AKTIVIEREN','Push-Einstellungen konnten nicht geladen werden.','DEAKTIVIEREN','Das Deaktivieren wurde nicht bestätigt. Versuche es erneut.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[enable,error,disable,disableError]] of Object.entries(labels))for(const mobile of [false,true]){
  if(before&&(locale!=='nl'||mobile))continue
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const external=[]
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external.push(r.request().url()),r.abort()))
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   await page.clock.install()
   await evidence?.start(page)
   await page.goto(origin+'/?locale='+locale)
   await page.waitForFunction(()=>window.fixtureReadyReads>0)
   const hit=target=>mobile?target.tap():target.click()
   const logout=page.getByRole('button',{name:'Uitloggen',exact:true})
   await hit(logout)
   await page.clock.fastForward(11000)
   if(before){
    assert.equal(await page.getByRole('button',{name:'LADEN…',exact:true}).isDisabled(),true)
    assert.equal(await page.evaluate(()=>window.fixtureLogouts),0)
    console.log('Reproduced both push settings and logout stuck while service worker readiness never settles')
    continue
   }
   await page.getByRole('status').filter({hasText:error}).waitFor()
   assert.equal(await page.evaluate(()=>window.fixtureLogouts),1)
   if(locale==='nl'&&!mobile){
    await page.evaluate(()=>{
     document.documentElement.lang='en'
     window.dispatchEvent(new Event('uptilldawn-language-applied'))
    })
    await page.getByRole('status').filter({hasText:labels.en[1]}).waitFor()
    await page.evaluate(()=>{
     document.documentElement.lang='nl'
     window.dispatchEvent(new Event('uptilldawn-language-applied'))
    })
   }

   const activate=page.getByRole('button',{name:enable,exact:true})
   assert.equal(await activate.isEnabled(),true)
   await page.evaluate(()=>window.fixtureResolveWorker())
   await hit(activate)
   await page.waitForFunction(()=>window.fixturePushCalls.filter(([method])=>method==='POST').length===1)
   await page.getByRole('status').filter({hasText:error}).waitFor()
   assert.equal(await page.getByRole('button',{name:disable,exact:true}).count(),0)
   await activate.waitFor()
   await hit(activate)
   await page.getByRole('button',{name:disable,exact:true}).waitFor()
   assert.equal(await page.evaluate(()=>window.fixturePushCalls.filter(([method])=>method==='POST').length),2)
   assert.deepEqual(await page.evaluate(()=>window.fixtureBadge),[],'unknown unread count must not overwrite the device badge')
   await page.evaluate(()=>{window.fixtureRemoveNow=true;window.fixtureLocalDetachFails=true})
   const deactivate=page.getByRole('button',{name:disable,exact:true})
   await hit(deactivate)
   await page.getByRole('status').filter({hasText:disableError}).waitFor()
   assert.equal(await deactivate.isEnabled(),true)
   assert.equal(await activate.count(),0,'a failed disable must not offer to enable again')
   assert.equal(await page.evaluate(()=>window.fixtureUnsubscribe),1)
   await page.evaluate(()=>{window.fixtureLocalDetachFails=false})
   await hit(deactivate)
   await activate.waitFor()
   assert.equal(await page.evaluate(()=>window.fixtureUnsubscribe),2)
   await page.reload()
   await activate.waitFor()
   await page.evaluate(()=>window.fixtureResolveWorker())
   await page.clock.fastForward(11000)
   assert.deepEqual(await page.evaluate(()=>window.fixturePushCalls),[],'reopening must not re-enroll or overwrite the badge')
   await hit(activate)
   await page.waitForFunction(()=>window.fixturePushCalls.filter(([method])=>method==='POST').length===1)
   await page.getByRole('status').filter({hasText:error}).waitFor()
   assert.equal(await page.evaluate(async()=>Boolean(await caches.match('/__local_push_paused',{cacheName:'uptilldawn-push-preference-v1'}))),true)
   await hit(activate)
   await page.getByRole('button',{name:disable,exact:true}).waitFor()
   assert.equal(await page.evaluate(async()=>Boolean(await caches.match('/__local_push_paused',{cacheName:'uptilldawn-push-preference-v1'}))),false)
   await page.evaluate(()=>{window.fixturePushCalls=[];window.fixtureLogouts=0})
   await hit(logout)
   await page.waitForFunction(()=>window.fixturePushCalls.some(([method])=>method==='DELETE'))
   await page.clock.fastForward(8000)
   await page.waitForFunction(()=>window.fixtureLogouts===1)
   assert.equal(await page.evaluate(()=>window.fixtureUnsubscribe),1)
   // The synthetic sign-out never navigates, letting the real topbar run in
   // another account cycle while requests and browser badge calls stay local.
   await page.reload()
   await activate.waitFor()
   await page.evaluate(()=>window.fixtureResolveWorker())
   await hit(activate)
   await page.getByRole('status').filter({hasText:error}).waitFor()
   await hit(activate)
   await page.getByRole('button',{name:disable,exact:true}).waitFor()
   await page.evaluate(()=>{window.fixtureRemoveNow=true;window.fixtureHoldBadge=true;window.fixtureStartBadge()})
   await page.waitForFunction(()=>typeof window.fixtureFinishBadge==='function')
   await hit(logout)
   await page.waitForFunction(()=>window.fixtureLogouts===1)
   await page.evaluate(async()=>{window.fixtureFinishBadge();await window.fixtureBadgePending})
   assert.deepEqual(await page.evaluate(()=>window.fixtureBadge),[['clear']],'late reply must not restore previous account badge')
   assert.deepEqual(external,[])
   await evidence?.finish(page)
   console.log('PASS persistent device push opt-out, explicit recovery, and bounded logout',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
