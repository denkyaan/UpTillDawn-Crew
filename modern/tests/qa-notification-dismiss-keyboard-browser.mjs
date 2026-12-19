import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39585'
const evidence=browserEvidencePlan({root,fixture:'notification-dismiss',tracked:['components/notification-dismiss-button.tsx','components/notification-write-form.tsx','components/ui/pending-submit-button.tsx'],bundleUrl:origin+'/bundle.js'})
const {outputFiles}=await build({...evidence.buildOptions,bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {NotificationDismissButton} from './components/notification-dismiss-button'
  window.fixture={submissions:[],release:null,reject:null}
  const submit=fd=>{
   window.fixture.submissions.push(Object.fromEntries(fd))
   return new Promise((resolve,reject)=>{window.fixture.release=resolve;window.fixture.reject=reject})
  }
  const locale=document.documentElement.lang
  createRoot(document.querySelector('main')).render(<>
   <section id="one"><NotificationDismissButton id="synthetic-notice" action={submit} locale={locale}/></section>
   <section id="all"><NotificationDismissButton action={submit} locale={locale}/></section>
  </>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const coverage=evidence.track(outputFiles)
const labels={
 nl:{busy:'Verwerken…',one:'Verwijderen',all:'Alle meldingen verwijderen',cancel:'Annuleren',confirm:'Verwijderen bevestigen'},
 fr:{busy:'Traitement…',one:'Supprimer',all:'Supprimer toutes les notifications',cancel:'Annuler',confirm:'Confirmer la suppression'},
 en:{busy:'Processing…',one:'Remove',all:'Remove all notifications',cancel:'Cancel',confirm:'Confirm removal'},
 de:{busy:'Wird verarbeitet…',one:'Entfernen',all:'Alle Mitteilungen entfernen',cancel:'Abbrechen',confirm:'Entfernen bestätigen'},
}
const active=locator=>locator.evaluate(element=>element===element.ownerDocument.activeElement)
const retryText={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 for(const [lang,t] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale:lang,viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile})
  await coverage?.start(page)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.route(origin+'/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'}))
  await page.goto(origin+'/notifications')
  let expected=[]
  for(const scope of ['one','all']){
   const section=page.locator('#'+scope)
   const start=section.getByRole('button',{name:t[scope],exact:true})
   const cancel=section.getByRole('button',{name:t.cancel,exact:true})
   const confirm=section.getByRole('button',{name:t.confirm,exact:true})
   await start.press('Enter')
   assert.equal(await active(cancel),true,'The safe Cancel choice must get focus when the confirmation opens')
   await page.keyboard.press('Enter')
   assert.equal(await active(start),true,'Cancel must restore focus to the original action')
   assert.deepEqual(await page.evaluate(()=>window.fixture.submissions),expected)
   await page.keyboard.press('Enter')
   await cancel.dispatchEvent('keydown',{key:'Escape',isComposing:true})
   assert.equal(await cancel.isVisible(),true,'Escape during text composition must not cancel')
   await page.keyboard.press('Escape')
   assert.equal(await active(start),true,'Escape must cancel without moving keyboard users out of the action')
   assert.deepEqual(await page.evaluate(()=>window.fixture.submissions),expected)
   await page.keyboard.press('Enter')
   await page.keyboard.press('Shift+Tab')
   assert.equal(await active(confirm),true)
   await confirm.evaluate(button=>{
    button.form.requestSubmit(button)
    button.form.requestSubmit(button)
   })
   expected=[...expected,{notification_action:scope==='one'?'dismiss_one':'dismiss_all',confirm:'yes',
    ...(scope==='one'?{notification_id:'synthetic-notice'}:{})}]
   await page.waitForFunction(count=>window.fixture.submissions.length>=count,expected.length)
   assert.deepEqual(await page.evaluate(()=>window.fixture.submissions),expected)
   const busy=section.getByRole('button',{name:t.busy,exact:true})
   await busy.waitFor()
   assert.equal(await busy.isDisabled(),true)
   assert.equal(await cancel.isDisabled(),true,'A removal in progress cannot be canceled after submission')
   await cancel.dispatchEvent('keydown',{key:'Escape'})
   assert.equal(await busy.isVisible(),true,'Escape cannot hide an in-flight removal')
   await page.evaluate(()=>{window.fixture.release();window.fixture.release=null})
   await confirm.waitFor()
   assert.equal(await cancel.isEnabled(),true,'Cancellation is available again after the action settles')
   assert.deepEqual(await page.evaluate(()=>window.fixture.submissions),expected)
   await confirm.press('Enter')
   expected=[...expected,expected.at(-1)]
   await busy.waitFor()
   await page.evaluate(()=>window.fixture.reject(new Error('Synthetic confirmation lost')))
   const retry=section.getByRole('link',{name:retryText[lang],exact:true})
   await retry.waitFor()
   assert.equal(await active(retry),true)
   assert.equal(new URL(await retry.evaluate(anchor=>anchor.href)).pathname,'/notifications')
   assert.equal(await confirm.isDisabled(),true)
   assert.equal(await section.getByRole('alert').isVisible(),true)
   await confirm.evaluate(button=>button.form.requestSubmit(button))
   assert.deepEqual(await page.evaluate(()=>window.fixture.submissions),expected)
  }
  assert.deepEqual(errors,[])
  await coverage?.finish(page)
  await page.close()
 }
 coverage?.write()
 console.log('PASS: one and all notification confirmations keep keyboard focus, prevent duplicate writes, and recover locally after missing confirmation (eight profiles)')
}finally{await browser.close()}
