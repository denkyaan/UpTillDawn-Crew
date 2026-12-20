import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39597',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'notification-open-context',tracked:[
 'components/admin/notification-open-link.tsx','components/admin/context-link.tsx','lib/admin-selection-context.tsx','lib/admin-selection.ts'
],bundleUrl})
const a='41c1d478-d738-4648-8824-f9ccf21ca701',b='d4e22682-f91f-4d6e-85ea-677123ef9161'
const original='/events/'+b+'/command'
const office='/portals/administration/modules'
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,minify:true,jsx:'automatic',
 alias:{'react-router-dom':'./modern/node_modules/react-router-dom','react':'./node_modules/react','react-dom':'./node_modules/react-dom','next/link':'./modern/src/compat/link.tsx','next/navigation':'./modern/src/compat/navigation.ts'},
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {BrowserRouter,useLocation} from 'react-router-dom'
 import {AdminSelectionProvider,useAdminSelection} from './lib/admin-selection-context'
 import {NotificationOpenLink} from './components/admin/notification-open-link'
 import {ContextLink} from './components/admin/context-link'
 const label={nl:'Openen',fr:'Ouvrir',en:'Open',de:'Öffnen'}[document.documentElement.lang]
 function Page(){
  const {selection}=useAdminSelection(),location=useLocation()
  return <><output data-selection>{selection.eventId||'none'}|{selection.workplaceId||'none'}</output>
   <output data-route>{location.pathname}</output>
   <NotificationOpenLink href="${original}?event=${a}">{label}</NotificationOpenLink>
   <NotificationOpenLink href="${original}" target="_blank" rel="noopener">{label} 2</NotificationOpenLink>
   <NotificationOpenLink href="${original}" onClick={event=>event.preventDefault()}>{label} 3</NotificationOpenLink>
   <NotificationOpenLink href="/portals/promotion/tasks">{label} 4</NotificationOpenLink>
   <ContextLink href={(location.pathname.startsWith("${office}")?"${office}":"")+"/operations?event=${b}&mode=review#hour-details"}>{label} 5</ContextLink>
   <ContextLink href="${original}" context={{eventId:"${b}"}} onClick={event=>event.preventDefault()}>{label} 6</ContextLink>
   <ContextLink href="${original}" context={{eventId:"${b}"}} target="_blank">{label} 7</ContextLink>
  </>
 }
 createRoot(document.querySelector('main')).render(<BrowserRouter><AdminSelectionProvider><Page/></AdminSelectionProvider></BrowserRouter>)
 `},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-auth',setup(plugin){
  plugin.onResolve({filter:/^@\/lib\/providers$/},()=>({path:'auth',namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const useAuth=()=>({isAdmin:true})'}))
 }}]})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const lang of ['nl','fr','en','de'])await Promise.all([false,true].map(async mobile=>{
  const page=await browser.newPage({locale:lang,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  const context=page.context()
  const workplace='6ebe57fe-949f-4e31-bb5f-da5b0456de88'
  try{
   page.setDefaultTimeout(7500)
   await context.route(origin+'/**',r=>r.fulfill(r.request().url()===bundleUrl?
    {contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}:
    {contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+lang+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>a,output{display:block;padding:12px;overflow-wrap:anywhere}</style><main></main><script src="/bundle.js"></script></html>'}))
   const tap=target=>mobile?target.tap():target.click()
   await evidence?.start(page)
   for(const prefix of ['',office]){
    const target=prefix+original
    const location=origin+prefix+'/notifications?event='+a+'&workplace='+workplace
    await page.goto(location)
    const selection=page.locator('[data-selection]')
    await selection.getByText(a+'|'+workplace,{exact:true}).waitFor()
    const label={nl:'Openen',fr:'Ouvrir',en:'Open',de:'Öffnen'}[lang]
    if(prefix)assert.equal(await page.getByRole('link',{name:label+' 4',exact:true}).count(),0)
    await tap(page.getByRole('link',{name:label+' 3',exact:true}))
    assert.equal(await selection.textContent(),a+'|'+workplace,'Canceled navigation must not alter the selected event')
    assert.equal(page.url(),location)
    const popupPromise=page.waitForEvent('popup')
    await tap(page.getByRole('link',{name:label+' 2',exact:true}))
    const popup=await popupPromise
    await popup.waitForURL(origin+target)
    await popup.close()
    assert.equal(await selection.textContent(),a+'|'+workplace,'New tab must not alter the original event')
    await tap(page.getByRole('link',{name:label,exact:true}))
    await page.waitForURL(origin+target+'?event='+a)
    await selection.getByText(b+'|none',{exact:true}).waitFor()
    // History and selection can update before React commits Router's pathname.
    // Require the same exact rendered route after that commit, not a transient snapshot.
    await page.locator('[data-route]').getByText(target,{exact:true}).waitFor()
    await page.goto(location)
    await selection.getByText(a+'|'+workplace,{exact:true}).waitFor()
    await tap(page.getByRole('link',{name:label+' 6',exact:true}))
    assert.equal(await selection.textContent(),a+'|'+workplace)
    const contextPopupPromise=page.waitForEvent('popup')
    await tap(page.getByRole('link',{name:label+' 7',exact:true}))
    const contextPopup=await contextPopupPromise
    await contextPopup.waitForURL(origin+original+'?event='+b)
    await contextPopup.close()
    assert.equal(await selection.textContent(),a+'|'+workplace)
    const contextLink=page.getByRole('link',{name:label+' 5',exact:true})
    const linkHref=new URL(await contextLink.getAttribute('href'),origin)
    assert.equal(linkHref.searchParams.get('event'),b)
    assert.equal(linkHref.searchParams.get('mode'),'review')
    assert.equal(linkHref.searchParams.has('workplace'),false)
    await tap(contextLink)
    await page.waitForURL(url=>url.pathname===prefix+'/operations'&&url.searchParams.get('event')===b&&url.hash==='#hour-details')
    await selection.getByText(b+'|none',{exact:true}).waitFor()

   }
   await evidence?.finish(page)
   console.log('PASS notifications and explicit admin links preserve the right portal and event',lang,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
 evidence?.write()
}finally{await browser.close()}
