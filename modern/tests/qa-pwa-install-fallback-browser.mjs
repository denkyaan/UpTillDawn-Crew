import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const url='http://127.0.0.1:39591'
const evidencePlan=browserEvidencePlan({root,fixture:'pwa-install-fallback',
 tracked:['components/first-use-install-prompt.tsx','components/first-use-install-dialog.tsx','lib/pwa-install-prompt.ts'],bundleUrl:url+'/bundle.js'})
const stubs={
 '@/lib/supabase/crew-client':'export const createClient=()=>({auth:{updateUser:async x=>{window.proof.updates.push(x);return {error:window.fixtureInstallReceiptPending?{message:"Fixture receipt unavailable"}:null}}}})',
 '@/lib/providers':`import {useSyncExternalStore} from 'react'
  const subscribe=listener=>{window.addEventListener('fixture-auth',listener);return ()=>window.removeEventListener('fixture-auth',listener)}
  export const useAuth=()=>({loading:false,user:useSyncExternalStore(subscribe,()=>window.proof.authUser)})`,
 '@/lib/push-client':'export const isInstalledPwa=()=>false',
}
const {outputFiles}=await build({...evidencePlan.buildOptions,bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {FirstUseInstallPrompt} from './components/first-use-install-prompt'
  import {queuePwaInstallPrompt} from './lib/pwa-install-prompt'
  import {useAuth} from '@/lib/providers'
  const alpha={id:'fixture-account-alpha',user_metadata:window.fixtureInstallReceiptPending?{pwa_install_prompt_pending:true}:{}}
  window.proof={calls:0,updates:[],errors:[],queue:queuePwaInstallPrompt,authUser:alpha,
   auth:active=>{window.proof.authUser=active?alpha:null;window.dispatchEvent(new Event('fixture-auth'))}}
  window.addEventListener('unhandledrejection',event=>window.proof.errors.push(event.reason?.name))
  function Harness(){
   const {user}=useAuth()
   return <><output data-test-account={user?.id??'signed-out'}/><FirstUseInstallPrompt/></>
  }
  createRoot(document.querySelector('main')).render(<Harness/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-local-install',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onResolve({filter:/^@\/lib\/(pwa-install-prompt|locale-preferences)$/},({path})=>({path:resolve(root,path.slice(2)+'.ts')}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path],resolveDir:root}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=evidencePlan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
const copy={
 nl:['TOEVOEGEN ALS APP',/Open het browsermenu/,/Apple één handmatige bevestiging/,'BEGREPEN'],
 en:['ADD AS APP',/Open the browser menu/,/Apple requires one manual confirmation/,'GOT IT'],
 fr:['AJOUTER COMME APP',/Ouvrez le menu du navigateur/,/Apple exige une confirmation manuelle/,'COMPRIS'],
 de:['ALS APP HINZUFÜGEN',/Öffnen Sie das Browsermenü/,/verlangt Apple eine manuelle Bestätigung/,'VERSTANDEN'],
}
async function run(lang,mode){
 const localeOnly=mode.startsWith('late-mount')
 const ios=mode==='choice-error'||mode==='choice-stall'||mode==='late-mount-mobile'||mode==='installed-receipt-mobile'||mode==='peer-storage-mobile'
 const ctx=await browser.newContext({locale:lang,viewport:ios?{width:390,height:844}:{width:1280,height:800},
  ...(ios?{isMobile:true,hasTouch:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'}:{})})
 try{
  const page=await ctx.newPage()
  await evidence?.start(page)
  await ctx.route('**/*',r=>{
   const target=new URL(r.request().url())
   if(target.origin!==url)return r.abort()
   return r.fulfill(target.pathname==='/bundle.js'
    ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
    :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+(localeOnly?lang:'nl')+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script>'})
  })
  await page.addInitScript(mode=>{
   if(mode.startsWith('installed-receipt'))window.fixtureInstallReceiptPending=true
   if(!['storage-resume','installed-receipt','installed-receipt-mobile'].includes(mode)||!sessionStorage.getItem('seeded-install')){
    localStorage.setItem('upt-pwa-install-prompt-pending','1')
    sessionStorage.setItem('seeded-install','1')
   }
   const schedule=window.setTimeout.bind(window)
   window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===30_000&&mode!=='signout-while-pending'?700:ms,...args)
  },mode)
  await page.goto(url)
  const dialog=page.getByRole('dialog')
  await dialog.waitFor()
  if(mode.startsWith('peer-storage')){
   const peer=await ctx.newPage()
   await peer.goto(url)
   const peerDialog=peer.getByRole('dialog')
   await peerDialog.waitFor()
   await peer.evaluate(()=>{localStorage.setItem('fixture-settings','yes')})
   assert.equal(await dialog.count(),1)
   await peerDialog.locator('button.absolute').click()
   await peerDialog.waitFor({state:'hidden',timeout:1500})
   await dialog.waitFor({state:'hidden',timeout:1500})
   assert.equal(await page.evaluate(()=>window.proof.updates.length),0,'only the tab that dismissed may update the account')
   await peer.evaluate(()=>window.proof.queue())
   await dialog.waitFor({timeout:1500})
   await page.evaluate(()=>localStorage.clear())
   await peerDialog.waitFor({state:'hidden',timeout:1500})
   assert.equal(await peer.evaluate(()=>window.proof.updates.length),1)
   await page.evaluate(()=>window.proof.queue())
   await peerDialog.waitFor({timeout:1500})
   await peerDialog.locator('button.absolute').click()
   await peerDialog.waitFor({state:'hidden',timeout:1500})
   await dialog.waitFor({state:'hidden',timeout:1500})
   assert.equal(await peer.evaluate(()=>window.proof.updates.length),2,'a fresh request from another tab can be dismissed')
   await evidence?.finish(page)
   return
  }
  if(mode.startsWith('installed-receipt')){
   await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')))
   await dialog.waitFor({state:'hidden',timeout:3000})
   assert.equal(await page.evaluate(()=>window.proof.updates.length),1)
   const dismissal=await page.evaluate(()=>localStorage.getItem('upt-pwa-install-dismissed'))
   await page.evaluate(async()=>{
    // Browsers may notify the still-open tab after the accepted prompt has
    // already completed its fallback timer (or deliver the signal again).
    window.dispatchEvent(new Event('appinstalled'))
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
   })
   assert.equal(await page.evaluate(()=>window.proof.updates.length),1,'same installation must not update account twice')
   assert.equal(await page.evaluate(()=>localStorage.getItem('upt-pwa-install-dismissed')),dismissal)
   await page.evaluate(async()=>{
    window.dispatchEvent(new Event('focus'))
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
   })
   assert.equal(await dialog.count(),0,'stale pending account metadata must not reopen an already completed installation')
   assert.equal(await page.evaluate(()=>localStorage.getItem('upt-pwa-install-prompt-pending')),null)
   assert.ok(await page.evaluate(()=>Number(localStorage.getItem('upt-pwa-install-dismissed'))>0))
   await page.evaluate(()=>window.proof.queue())
   await dialog.waitFor()
   await dialog.locator('button.absolute').click()
   await dialog.waitFor({state:'hidden',timeout:3000})
   assert.equal(await page.evaluate(()=>window.proof.updates.length),2,'a fresh explicit request can settle once')
   await evidence?.finish(page)
   await page.reload()
   await page.waitForFunction(()=>window.proof)
   await dialog.waitFor({state:'visible',timeout:350}).then(()=>assert.fail('stale account metadata reopened installation after reload'),error=>assert.equal(error.name,'TimeoutError'))
   return
  }
  if(localeOnly){
   await dialog.getByRole('button',{name:copy[lang][0],exact:true}).waitFor({timeout:1500})
   await page.evaluate(()=>{
    document.documentElement.lang='nl'
    window.dispatchEvent(new CustomEvent('uptilldawn-language-applied',{detail:'nl'}))
   })
   await dialog.getByRole('button',{name:copy.nl[0],exact:true}).waitFor()
   assert.equal(await page.evaluate(()=>window.proof.calls),0)
   await evidence?.finish(page)
   return
  }
  if(mode==='storage-resume'){
   await page.evaluate(()=>{
    const original={set:Storage.prototype.setItem,remove:Storage.prototype.removeItem}
    const unavailable=key=>typeof key==='string'&&key.startsWith('upt-pwa-install-')
    Storage.prototype.setItem=function(key,value){if(unavailable(key))throw new DOMException('Storage suspended','SecurityError');return original.set.call(this,key,value)}
    Storage.prototype.removeItem=function(key){if(unavailable(key))throw new DOMException('Storage suspended','SecurityError');return original.remove.call(this,key)}
    window.proof.recover=()=>{
     Storage.prototype.setItem=original.set
     Storage.prototype.removeItem=original.remove
     window.dispatchEvent(new Event('focus'))
    }
   })
   await dialog.locator('button.absolute').click()
   await dialog.waitFor({state:'hidden',timeout:3000})
   assert.equal(await page.evaluate(()=>localStorage.getItem('upt-pwa-install-prompt-pending')),'1')
   assert.equal(await page.evaluate(()=>window.proof.updates.length),1)
   await page.evaluate(()=>window.proof.recover())
   assert.equal(await page.evaluate(()=>localStorage.getItem('upt-pwa-install-prompt-pending')),null)
   assert.ok(await page.evaluate(()=>Number(localStorage.getItem('upt-pwa-install-dismissed'))>0))
   assert.deepEqual(await page.evaluate(()=>window.proof.errors),[])
   await evidence?.finish(page)
   await page.reload()
   await page.waitForFunction(()=>window.proof?.updates?.length===0)
   assert.equal(await dialog.count(),0)
   assert.equal(await page.evaluate(()=>localStorage.getItem('upt-pwa-install-prompt-pending')),null)
   return
  }
  await page.evaluate(({lang,mode})=>{
   document.documentElement.lang=lang
   window.dispatchEvent(new CustomEvent('uptilldawn-language-applied',{detail:lang}))
   const e=new Event('beforeinstallprompt',{cancelable:true})
   e.prompt=async()=>{
    window.proof.calls++
    if(mode==='prompt-error')throw new Error('fixture refusal')
    if(mode==='prompt-stall')await new Promise(resolve=>window.proof.finishNative=resolve)
   }
   Object.defineProperty(e,'userChoice',{get(){
    if(mode==='choice-stall'||mode==='dismiss-while-pending'||mode==='signout-while-pending')return new Promise(resolve=>window.proof.finishNative=()=>resolve({outcome:'accepted',platform:'fixture'}))
    return mode==='choice-error'?Promise.reject(new Error('fixture unavailable')):
     Promise.resolve({outcome:mode==='accept'?'accepted':'dismissed',platform:'fixture'})
   }})
   window.dispatchEvent(e)
  },{lang,mode})
  const [confirm,manual,iosNotice,done]=copy[lang]
  await dialog.getByRole('button',{name:confirm,exact:true}).click()
  if(mode==='signout-while-pending'){
   await page.waitForFunction(()=>typeof window.proof.finishNative==='function')
   await page.evaluate(()=>window.proof.auth(false))
   await page.locator('[data-test-account="signed-out"]').waitFor({state:'attached',timeout:1500})
   await page.evaluate(()=>window.proof.auth(true))
   await page.locator('[data-test-account="fixture-account-alpha"]').waitFor({state:'attached',timeout:1500})
   await page.evaluate(()=>window.proof.finishNative())
   assert.equal(await page.evaluate(()=>window.proof.updates.length),0)
   await dialog.getByRole('button',{name:confirm,exact:true}).click({timeout:1500})
   await dialog.getByRole('status').filter({hasText:manual}).waitFor()
   assert.equal(await page.evaluate(()=>window.proof.updates.length),0)
  }else if(mode==='dismiss-while-pending'){
   await page.waitForFunction(()=>typeof window.proof.finishNative==='function')
   await dialog.locator('button.absolute').click()
   await dialog.waitFor({state:'hidden',timeout:3000})
   await page.evaluate(()=>window.proof.finishNative())
   assert.equal(await page.evaluate(()=>window.proof.updates.length),1)
   assert.equal(await dialog.count(),0)
  }else if(mode.endsWith('-error')||mode.endsWith('-stall')){
   await dialog.getByRole('status').filter({hasText:ios?iosNotice:manual}).waitFor({timeout:3000})
   if(mode.endsWith('-stall')){
    await page.evaluate(()=>window.proof.finishNative())
    assert.equal(await page.evaluate(()=>window.proof.updates.length),0)
    await dialog.getByRole('status').filter({hasText:ios?iosNotice:manual}).waitFor()
   }
   await dialog.getByRole('button',{name:ios?done:confirm,exact:true}).click()
   if(ios){
    await dialog.waitFor({state:'hidden',timeout:3000})
    assert.equal(await page.evaluate(()=>window.proof.updates.length),1)
   }else{
    await dialog.getByRole('status').filter({hasText:manual}).waitFor()
    assert.equal(await page.evaluate(()=>window.proof.updates.length),0)
   }
  }else{
   await dialog.waitFor({state:'hidden',timeout:3500})
   assert.equal(await page.evaluate(()=>localStorage.getItem('upt-pwa-install-prompt-pending')),null)
   assert.equal(await page.evaluate(()=>window.proof.updates.length),mode==='accept'?1:0)
   if(mode==='accept'){
    await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')))
    assert.equal(await page.evaluate(()=>window.proof.updates.length),1,'browser event after the accepted timer must not repeat the write')
   }
  }
  assert.equal(await page.evaluate(()=>window.proof.calls),1)
  assert.deepEqual(await page.evaluate(()=>window.proof.errors),[])
  await evidence?.finish(page)
 }finally{await ctx.close()}
}
try{
 if(process.env.UPT_PWA_PEER_STORAGE_ONLY==='1'){
  for(const lang of Object.keys(copy))for(const mode of ['peer-storage','peer-storage-mobile'])await run(lang,mode)
  console.log('PASS: 8 offline installation scenarios across browser tabs')
 }else if(process.env.UPT_PWA_INSTALL_RECEIPT_ONLY==='1'){
  for(const lang of Object.keys(copy))for(const mode of ['installed-receipt','installed-receipt-mobile'])await run(lang,mode)
  console.log('PASS: 8 offline installation-receipt scenarios')
 }else if(process.env.UPT_PWA_ACCOUNT_RECOVERY_ONLY==='1'){
  for(const lang of Object.keys(copy))await run(lang,'signout-while-pending')
  console.log('PASS: 4 account-return install scenarios')
 }else{
 for(const lang of Object.keys(copy))for(const mode of ['late-mount','late-mount-mobile'])await run(lang,mode)
 if(process.env.UPT_PWA_LATE_MOUNT_ONLY!=='1'){
 for(const lang of Object.keys(copy)){
  await run(lang,'prompt-error')
  await run(lang,'choice-error')
  await run(lang,'prompt-stall')
  await run(lang,'choice-stall')
 }
 await run('en','accept')
 await run('en','dismiss')
 await run('en','dismiss-while-pending')
 await run('en','storage-resume')
 for(const lang of Object.keys(copy))await run(lang,'signout-while-pending')
 for(const lang of Object.keys(copy))for(const mode of ['installed-receipt','installed-receipt-mobile'])await run(lang,mode)
 }
 console.log('PASS: '+(process.env.UPT_PWA_LATE_MOUNT_ONLY==='1'?8:40)+' local install scenarios across NL/EN/FR/DE')
 }
 evidence?.write()
}finally{await browser.close()}
