import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

let bundle
const locales={nl:'Overzicht',fr:'Aperçu',en:'Overview',de:'Übersicht'}
const basePath='/portals/administration'
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 const lang=new URL(req.url,'http://fixture.local').searchParams.get('locale')
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><html lang="'+(Object.hasOwn(locales,lang)?lang:'nl')+'"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base='http://127.0.0.1:'+server.address().port
const root=resolve('.')
const plan=browserEvidencePlan({root,fixture:'administration-keyboard-navigation',bundleUrl:base+'/fixture.js',
 bundlePath:resolve(root,'artifacts/browser-source-map/administration-keyboard-navigation/fixture.js'),
 tracked:['components/administration/administration-navigation.tsx','lib/administration/navigation.ts']})
let browser
try{
 const {outputFiles}=await build({
  stdin:{sourcefile:'administration-overview-link-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client'
   import {BrowserRouter,useLocation} from 'react-router-dom'
   import {AdministrationNavigation} from './components/administration/administration-navigation'
   function App(){
     const {pathname}=useLocation()
     return <><AdministrationNavigation initialLocale={document.documentElement.lang} canManagePromotion={false}/>
       <main><h1>{pathname}</h1></main></>
   }
   createRoot(document.querySelector('#root')).render(<BrowserRouter><App/></BrowserRouter>)
  `},
  alias:{'@':resolve('.'),'next/link':resolve('modern/src/compat/link.tsx'),'next/navigation':resolve('modern/src/compat/navigation.ts'),
   'react-router-dom':resolve('modern/node_modules/react-router-dom'),react:resolve('node_modules/react'),'react-dom':resolve('node_modules/react-dom')},
  define:{'process.env.NODE_ENV':'"development"'},
  bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',...plan.buildOptions,
 })
 bundle=outputFiles.find(file=>file.path.endsWith('fixture.js')).contents
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,label] of Object.entries(locales))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile})
  page.setDefaultTimeout(5000)
  try{
   await page.addInitScript(locale=>{localStorage.setItem('uptilldawn-language',locale);localStorage.setItem('uptilldawn-language-source','manual')},locale)
   await evidence?.start(page)
   await page.goto(base+basePath+'?locale='+locale)
   await page.evaluate(()=>{window.overviewFixtureMarker='same-document'})
   const home=page.locator('nav [data-administration-category="overview"]')
   const tap=target=>mobile?target.tap():target.click()
   for(const [category,slug] of [['finance','banking'],['planning','events'],['planning','contracts']]){
    await tap(page.locator('[data-administration-category="'+category+'"]'))
    const href=basePath+'/modules/'+slug
    await tap(page.locator('[data-administration-subtab="'+slug+'"]'))
    await page.getByRole('heading',{name:href,exact:true}).waitFor()
    assert.equal(await home.getAttribute('href'),basePath,'Overview must use the same canonical link navigation as the subtabs')
    assert.equal(await home.getAttribute('aria-label'),label)
    assert.equal(await home.getAttribute('aria-current'),null)
    await tap(home)
    await page.getByRole('heading',{name:basePath,exact:true}).waitFor()
    assert.equal(page.url(),base+basePath)
    assert.equal(await page.evaluate(()=>window.overviewFixtureMarker),'same-document')
    assert.equal(await home.getAttribute('aria-current'),'page')
    assert.equal(await page.locator('#administration-subtabs').count(),0)
   }
   await tap(page.locator('[data-administration-category="planning"]'))
   await page.locator('#administration-subtabs').waitFor({state:'visible'})
   const historyLength=await page.evaluate(()=>history.length)
   await tap(home)
   await page.locator('#administration-subtabs').waitFor({state:'detached'})
   assert.equal(await page.evaluate(()=>history.length),historyLength,'same-page Overview closes the menu without adding history')
   const planning=page.locator('[data-administration-category="planning"]')
   const events=page.locator('[data-administration-subtab="events"]')
   await planning.press('Enter')
   await events.waitFor()
   assert.equal(await events.evaluate(link=>document.activeElement===link),true,'keyboard opening must focus the first subtab')
   await page.keyboard.press('Escape')
   await events.waitFor({state:'detached'})
   assert.equal(await planning.evaluate(trigger=>document.activeElement===trigger),true,'Escape returns focus to the category')
   await planning.press('Space')
   await events.waitFor()
   assert.equal(await events.evaluate(link=>document.activeElement===link),true,'space also transfers focus into the subtab list')
   await events.press('Enter')
   await page.getByRole('heading',{name:basePath+'/modules/events',exact:true}).waitFor()
   await events.waitFor({state:'detached'})
   assert.equal(await page.evaluate(()=>window.overviewFixtureMarker),'same-document')
   await evidence?.finish(page)
   console.log('PASS Administration links and keyboard focus',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
