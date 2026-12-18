import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'god-visual-role-recovery',tracked:['components/god-mode/god-visual-builder.tsx','lib/request-deadline.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodVisualBuilder} from './components/god-mode/god-visual-builder'
 createRoot(document.querySelector('main')).render(<GodVisualBuilder onOpenSource={()=>{}} onPrepareAi={()=>{}}/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Voorbeeldpagina','Voorbeeldrol laden…','De actieve voorbeeldrol kon niet worden opgehaald.','Opnieuw verbinden'],
 fr:['Page de prévisualisation','Chargement du rôle de prévisualisation…','Le rôle actif de prévisualisation est indisponible.','Réessayer'],
 en:['Preview page','Loading preview role…','The active preview role could not be loaded.','Retry connection'],
 de:['Vorschauseite','Vorschaurolle wird geladen…','Die aktive Vorschaurolle konnte nicht geladen werden.','Erneut verbinden'],
}
const languages=Object.keys(words)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [index,locale] of languages.entries())await Promise.all([false,true].map(async mobile=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  let release,releaseSwitch
  try{
   page.setDefaultTimeout(7500)
   await page.clock.install()
   await page.addInitScript(()=>{
    Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
    Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
   })
   let reads=0,unexpected=0,phase='hold',activeRole='admin'
   const writes=[]
   const frames=[]
   await page.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method()
    if(loc.href===bundleUrl)return r.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(loc.href===origin+'/god-mode')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    if(loc.href===origin+'/api/god/preview-role'&&method==='GET'){
     ++reads
     if(phase==='hold'){
      await new Promise(resolve=>{release=resolve})
      return r.fulfill({json:{role:'staff'}}).catch(()=>{})
     }
     if(phase==='unavailable')return r.fulfill({status:503,json:{error:'Fixture diagnostic, not display text'}})
     return r.fulfill({json:{role:activeRole}})
    }
    if(loc.href===origin+'/api/god/preview-role'&&method==='POST'){
     const {role}=r.request().postDataJSON()
     writes.push(role)
     if(role==='staff'){
      activeRole=role // The server changed its role, but the reply is lost.
      await new Promise(resolve=>{releaseSwitch=resolve})
     }else activeRole=role
     return r.fulfill({json:{ok:true,role}}).catch(()=>{})
    }
    if(loc.origin===origin&&['/admin','/events','/'].includes(loc.pathname)&&method==='GET'){
     frames.push(loc.pathname)
     return r.fulfill({contentType:'text/html',body:'<!doctype html><main><input id="fixture" value="Fresh value"></main>'})
    }
    unexpected++;return r.abort()
   })
   const tap=target=>mobile?target.tap():target.click()
   const setLocale=language=>page.evaluate(lang=>{
    document.documentElement.lang=lang
    window.dispatchEvent(new Event('uptilldawn-language-applied'))
   },language)
   const translated=languages[(index+1)%languages.length]
   await evidence?.start(page)
   await page.goto(origin+'/god-mode',{waitUntil:'domcontentloaded'})
   await page.getByText(words[locale][1],{exact:true}).waitFor()
   for(let poll=0;!release&&poll<100;poll++)await new Promise(resolve=>setTimeout(resolve,10))
   assert.equal(typeof release,'function','the fixture must intercept the role request before advancing time')
   assert.equal(reads,1)
   await page.clock.fastForward(8100)
   await page.getByRole('alert').getByText(words[locale][2],{exact:true}).waitFor()
   release()
   assert.equal(await page.locator('iframe').count(),0)
   const addPreview=page.getByRole('button',{name:'Voorbeeldknop toevoegen',exact:true})
   const applyTheme=page.getByRole('button',{name:'Thema op preview toepassen',exact:true})
   assert.equal(await addPreview.isDisabled(),true)
   assert.equal(await applyTheme.isDisabled(),true)
   await setLocale(translated)
   await page.getByRole('alert').getByText(words[translated][2],{exact:true}).waitFor()
   assert.equal(reads,1,'error translation may not cause an unsolicited request')
   phase='unavailable'
   const retry=page.getByRole('button',{name:words[translated][3],exact:true})
   await tap(retry)
   await page.getByRole('alert').getByText(words[translated][2],{exact:true}).waitFor()
   await page.getByText('Fixture diagnostic, not display text',{exact:false}).waitFor({state:'hidden'})
   assert.equal(reads,2)
   phase='ready'
   await tap(retry)
   const selection=page.getByRole('combobox',{name:words[translated][0],exact:true})
   await selection.waitFor()
   await selection.selectOption('/events')
   const field=page.frameLocator('iframe').locator('#fixture')
   await tap(field)
   await field.locator('xpath=self::*[@data-god-selected="true"]').waitFor()
   assert.equal(await addPreview.isEnabled(),true)
   assert.equal(await applyTheme.isEnabled(),true)
   const editor=page.locator('aside textarea').first()
   await editor.fill('Local draft survives language change')
   assert.equal(reads,3)
   const before=[...frames]
   await setLocale(locale)
   const current=page.getByRole('combobox',{name:words[locale][0],exact:true})
   await current.waitFor()
   await page.clock.fastForward(300)
   assert.equal(await current.inputValue(),'/events')
   assert.equal(await page.locator('iframe').getAttribute('src'),'/events')
   assert.deepEqual(frames,before)
   assert.equal(reads,3,'language switch keeps the verified role and does not reload the preview')
   assert.equal(await editor.inputValue(),'Local draft survives language change')
   await tap(page.getByRole('button',{name:'Preview toepassen',exact:true}))
   assert.equal(await field.inputValue(),'Local draft survives language change')
   const staff=page.getByRole('button',{name:'Personeel',exact:true})
   await tap(staff)
   for(let poll=0;!releaseSwitch&&poll<100;poll++)await new Promise(resolve=>setTimeout(resolve,10))
   assert.deepEqual(writes,['staff'])
   await page.clock.fastForward(12_100)
   await page.getByRole('alert').getByText(words[locale][2],{exact:true}).waitFor()
   assert.equal(await page.locator('iframe').count(),0,'an unconfirmed role may not be presented as active')
   assert.equal(await staff.isDisabled(),true,'verify the current role before allowing another write')
   assert.equal(reads,3,'no unsolicited role read or automatic resubmission')
   releaseSwitch()
   await tap(page.getByRole('button',{name:words[locale][3],exact:true}))
   await page.locator('iframe[src="/"]').waitFor()
   assert.equal(await staff.getAttribute('aria-pressed'),'true')
   assert.equal(reads,4)
   assert.deepEqual(writes,['staff'])
   await tap(page.getByRole('button',{name:'Admin',exact:true}))
   await page.locator('iframe[src="/admin"]').waitFor()
   assert.deepEqual(writes,['staff','admin'],'explicit restore is a separate verified action')
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS role timeout, retry, and preview continuity',locale,mobile?'mobile':'desktop')
  }finally{release?.();releaseSwitch?.();await page.close()}
 }))
 evidence?.write()
}finally{await browser.close()}
