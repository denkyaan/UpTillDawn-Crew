import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'

const root=resolve(import.meta.dirname,'../..')
const {outputFiles:[bundle]}=await build({bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {NotificationDismissButton} from './components/notification-dismiss-button'
  window.fixture={submissions:[]}
  const submit=fd=>{window.fixture.submissions.push(Object.fromEntries(fd))}
  const locale=document.documentElement.lang
  createRoot(document.querySelector('main')).render(<>
   <section id="one"><NotificationDismissButton id="synthetic-notice" action={submit} locale={locale}/></section>
   <section id="all"><NotificationDismissButton action={submit} locale={locale}/></section>
  </>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
})
const labels={
 nl:{one:'Verwijderen',all:'Alle meldingen verwijderen',cancel:'Annuleren',confirm:'Verwijderen bevestigen'},
 fr:{one:'Supprimer',all:'Supprimer toutes les notifications',cancel:'Annuler',confirm:'Confirmer la suppression'},
 en:{one:'Remove',all:'Remove all notifications',cancel:'Cancel',confirm:'Confirm removal'},
 de:{one:'Entfernen',all:'Alle Mitteilungen entfernen',cancel:'Abbrechen',confirm:'Entfernen bestätigen'},
}
const active=locator=>locator.evaluate(element=>element===element.ownerDocument.activeElement)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 for(const [lang,t] of Object.entries(labels)){
  const page=await browser.newPage({viewport:lang==='nl'||lang==='de'?{width:390,height:844}:{width:1280,height:800}})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('http://127.0.0.1:39585/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><main></main><script src="/bundle.js"></script></html>'}))
  await page.goto('http://127.0.0.1:39585/notifications')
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
   await page.keyboard.press('Escape')
   assert.equal(await active(start),true,'Escape must cancel without moving keyboard users out of the action')
   assert.deepEqual(await page.evaluate(()=>window.fixture.submissions),expected)
   await page.keyboard.press('Enter')
   await page.keyboard.press('Shift+Tab')
   assert.equal(await active(confirm),true)
   await page.keyboard.press('Enter')
   expected=[...expected,{notification_action:scope==='one'?'dismiss_one':'dismiss_all',confirm:'yes',
    ...(scope==='one'?{notification_id:'synthetic-notice'}:{})}]
   await page.waitForFunction(count=>window.fixture.submissions.length===count,expected.length)
   assert.deepEqual(await page.evaluate(()=>window.fixture.submissions),expected)
  }
  assert.deepEqual(errors,[])
  await page.close()
 }
 console.log('PASS: one and all notification confirmations keep keyboard focus and submit only when explicitly confirmed in NL/FR/EN/DE')
}finally{await browser.close()}
