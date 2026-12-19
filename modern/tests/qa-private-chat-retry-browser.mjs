import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const before=process.env.UPT_PRIVATE_CHAT_BEFORE==='1'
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
const plan=browserEvidencePlan({root,fixture:'private-chat-retry',bundleUrl:origin+'/fixture.js',
 tracked:['components/administration/administration-private-chat-button.tsx','components/promotion/promotion-private-chat-starter.tsx','components/promotion/promotion-staff-list.tsx','components/crew/use-private-chat-opening.ts','lib/private-chat-request.ts','lib/promotion-presence.ts']})
const peer='7312a80f-4359-47aa-9e90-d5fe174ac75b',actor='29cb844b-19f2-4c88-bffd-36030aca7a63',channel='09f9dab3-e767-4bab-9d83-ff54650143e2'
const switches={
 'next/navigation':`export function useRouter(){return {push:url=>window.fixtureNavigation.push(url),refresh(){}}}`,
 '@/lib/supabase/crew-client':`export function createClient(){return {rpc(name,args){
  if(name==='upt_promotion_presence')return {retry(enabled){
   if(enabled!==false)throw Error('Presence should use one transport attempt')
   return {abortSignal:signal=>{
    const n=++window.fixturePresenceReads
    signal.addEventListener('abort',()=>{window.fixturePresenceAborts++},{once:true})
    const row={user_id:'${peer}',last_seen_at:new Date().toISOString()}
    if(n===2)return new Promise(resolve=>window.fixtureLatePresence=()=>resolve({data:[],error:null}))
    return Promise.resolve({data:n===3?[row,null]:[row],error:null})
   }}
  }}
  if(name!=='upt_create_private_chat')throw Error('Unexpected request')
  window.fixtureRequests.push(args.p_user)
  const promise=window.fixtureMode==='throw'?Promise.reject(Error('Fixture connection failure')):
   window.fixtureMode==='stall'?new Promise(resolve=>window.fixtureLate=()=>resolve({data:'${channel}',error:null})):
   Promise.resolve({data:window.fixtureMode==='wrong'?'not-a-channel':'${channel}',error:null})
  promise.abortSignal=signal=>{
   signal.addEventListener('abort',()=>{window.fixtureAborts++},{once:true})
   return promise
  }
  return promise
 }}}`,
}
const {outputFiles}=await build({
 absWorkingDir:root,bundle:true,write:false,jsx:'automatic',outfile:'fixture.js',...plan.buildOptions,
 plugins:[{name:'fixture-transport',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(switches,path)?{path,namespace:'fixture'}:null)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:switches[path]}))
 }}],
 stdin:{sourcefile:'private-chat-retry.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {AdministrationPrivateChatButton} from './components/administration/administration-private-chat-button'
 import {PromotionPrivateChatStarter} from './components/promotion/promotion-private-chat-starter'
 import {PromotionStaffDirectory} from './components/promotion/promotion-staff-list'
 const locale=new URLSearchParams(location.search).get('locale')
 const form=new URLSearchParams(location.search).get('form')
 const person={id:'${peer}',full_name:'Fixture Peer',portal_label:'promotion',profile_photo_url:null}
 window.fixtureMode='throw'
 window.fixtureRequests=[]
 window.fixtureNavigation=[]
 window.fixtureAborts=0
 window.fixturePresenceReads=0
 window.fixturePresenceAborts=0
 const root=createRoot(document.querySelector('main'))
 window.fixtureUnmount=()=>root.unmount()
 window.fixtureSelect=id=>root.render(<AdministrationPrivateChatButton locale={locale} personId={id}/>)
 root.render(form==='admin'?<AdministrationPrivateChatButton locale={locale} personId={person.id}/>:
  form==='promo'?<PromotionPrivateChatStarter locale={locale} members={[person]} userId='${actor}'/>:
  <PromotionStaffDirectory locale={locale} groups={[{label:'Fixture',items:[person]}]} photos={{}} empty="Empty" userId='${actor}'/>)
 `},
})
asset=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true])for(const form of ['admin','promo','directory']){
  if(before&&(locale!=='nl'||mobile||form!=='admin'))continue
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const external=[]
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external.push(r.request().url()),r.abort()))
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   await page.clock.install()
   await evidence?.start(page)
   await page.goto(origin+'/?locale='+locale+'&form='+form)
   if(!before&&form==='directory'){
    const [online,away]=({nl:['Online','Afwezig'],fr:['En ligne','Absent'],en:['Online','Away'],de:['Online','Abwesend']})[locale]
    await page.getByText(new RegExp('^'+online+' ·')).waitFor()
    await page.clock.fastForward(60_000)
    await page.waitForFunction(()=>window.fixturePresenceReads===2)
    await page.clock.fastForward(8_000)
    await page.waitForFunction(()=>window.fixturePresenceAborts===1)
    await page.evaluate(()=>window.fixtureLatePresence())
    await page.clock.fastForward(52_000)
    await page.waitForFunction(()=>window.fixturePresenceReads===3)
    await page.getByText(new RegExp('^'+online+' ·')).waitFor()
    assert.equal(await page.getByText(new RegExp('^'+away+' ·')).count(),0)
    await page.clock.fastForward(60_000)
    await page.waitForFunction(()=>window.fixturePresenceReads===4)
    await page.getByText(new RegExp('^'+online+' ·')).waitFor()
    console.log('PASS Promotion presence recovers without erasing confirmed statuses',locale,mobile?'mobile':'desktop')
   }
   const hit=target=>mobile?target.tap():target.click()
   const button=page.locator('main button').first(),warning=page.getByRole('alert')
   await hit(button)
   await page.waitForFunction(()=>window.fixtureRequests.length===1)
   if(before){
    assert.equal(await button.isDisabled(),true)
    assert.equal(await warning.count(),0)
    console.log('Reproduced private chat button left locked after transport rejection')
    continue
   }
   await warning.waitFor()
   assert.equal(await button.isEnabled(),true)
   await page.evaluate(()=>{window.fixtureMode='stall'})
   await hit(button)
   await page.waitForFunction(()=>window.fixtureRequests.length===2)
   await page.clock.fastForward(12500)
   await warning.waitFor()
   assert.equal(await button.isEnabled(),true)
   await page.evaluate(()=>window.fixtureLate())
   assert.deepEqual(await page.evaluate(()=>window.fixtureNavigation),[])
   await page.evaluate(()=>{window.fixtureMode='wrong'})
   await hit(button)
   await warning.waitFor()
   assert.deepEqual(await page.evaluate(()=>window.fixtureNavigation),[])
   await page.evaluate(()=>{window.fixtureMode='ok'})
   await hit(button)
   await page.waitForFunction(()=>window.fixtureNavigation.length===1)
   assert.deepEqual(await page.evaluate(()=>window.fixtureRequests),[peer,peer,peer,peer])
   assert.deepEqual(await page.evaluate(()=>window.fixtureNavigation),[(form==='admin'?'/portals/administration/chat':'/portals/promotion/chats')+'?channel='+channel])
   await page.evaluate(()=>{window.fixtureMode='stall'})
   await hit(button)
   await page.waitForFunction(()=>window.fixtureRequests.length===5)
   if(form==='admin'){
    const other='f0000000-0000-4000-8000-000000000176'
    await page.evaluate(other=>window.fixtureSelect(other),other)
    await button.and(page.locator('button:not([disabled])')).waitFor()
    await page.evaluate(peer=>window.fixtureSelect(peer),peer)
    await button.and(page.locator('button:not([disabled])')).waitFor()
    await hit(button)
    await page.waitForFunction(()=>window.fixtureRequests.length===6)
    assert.equal(await page.evaluate(()=>window.fixtureRequests.at(-1)),peer)
   }
   await page.evaluate(()=>{window.fixtureUnmount();window.fixtureLate()})
   await page.locator('main button').first().waitFor({state:'detached'})
   assert.equal(await page.evaluate(()=>window.fixtureNavigation.length),1)
   assert.ok(await page.evaluate(()=>window.fixtureAborts)>0)
   assert.deepEqual(external,[])
   await evidence?.finish(page)
   console.log('PASS private chat retries without opening stale or invalid results',form,locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
