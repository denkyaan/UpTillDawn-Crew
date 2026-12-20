import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39587'
const bundleUrl=origin+'/fixture.js'
const tracked=['app/(app)/portals/administration/modules/ai/page.tsx','app/(app)/exports/page.tsx']
const plan=browserEvidencePlan({root,fixture:'original-office-ai-and-hours-export-boundaries',bundleUrl,tracked})
const booking='10000000-0000-4000-8000-000000000001'
const mocks={
 'next/navigation':`export function redirect(path){window.destination=path;throw new Error('test redirect')}`,
 '@/lib/server-locale':`export async function requestUiLocale(){return document.documentElement.lang}`,
 '@/lib/actions/auth':`export async function getCurrentUser(){return {id:'fixture',isAdmin:new URLSearchParams(location.search).get('mode')==='confirmed'}}`,
 '@/lib/administration/page-access':`
 export async function administrationPageAccess(scope){
  if(scope!=='effective')throw Error('wrong administration scope')
  const mode=window.officeFixtureMode
  if(['401','403','503'].includes(mode))return {ok:false,status:Number(mode)}
  return {ok:true,user:{id:'fixture',realIsAdmin:mode!=='regular',isOwner:false},
   db:{rpc(name,args){
    if(name!=='upt_is_admin'||args.uid!=='fixture')throw Error('wrong read scope')
    window.optionalReads=(window.optionalReads||0)+1
    return {retry(flag){if(flag!==false)throw Error('automatic retry');return this},abortSignal(signal){
     signal.addEventListener('abort',()=>{window.readAborted=true},{once:true})
     if(mode==='stalled')return new Promise(()=>{})
     return Promise.resolve({data:mode==='confirmed',error:null})
    }}
   }}}
 }`,
 '@/components/administration/administration-ai-chat':`export function AdministrationAiChat({initialBookingId,locale}){
  return <section><h2>Fixture Office AI</h2><output data-office-locale={locale}>{initialBookingId??'no booking'}</output></section>
 }`,
 '@/components/admin/platform-ai-assistant':`export function PlatformAiAssistant(){return <output>Fixture Admin AI ready</output>}`,
 '@/components/administration/verified-xlsx-download':`export function VerifiedXlsxDownload({href,filename,children,locale}){
  return <a href={href} download={filename} data-export-locale={locale}>{children}</a>
 }`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'read-only-office-route-fixture',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(mocks,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:mocks[path],loader:'tsx',resolveDir:root}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:[
  'import {createRoot} from "react-dom/client"',
  'import Ai from "./'+tracked[0]+'"',
  'import Exports from "./'+tracked[1]+'"',
  'let p=Promise.resolve().then(()=>location.pathname==="/exports"?Exports():Ai({searchParams:Promise.resolve(Object.fromEntries(new URLSearchParams(location.search)))}))',
  'p.then(node=>createRoot(document.querySelector("#mount")).render(node)).catch(e=>{if(!window.destination)window.routeError=e.message})',
 ].join('\n')},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={nl:['Opnieuw proberen','XLSX downloaden'],fr:['Réessayer','Télécharger le XLSX'],en:['Try again','Download XLSX'],de:['Erneut versuchen','XLSX herunterladen']}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async ([locale,[retry,download]])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    let stalledVisits=0
    const errors=[],unexpected=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===origin&&['/portals/administration/modules/ai','/exports'].includes(loc.pathname)&&r.request().method()==='GET'){
      return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script>
       const real=window.setTimeout.bind(window);
       window.setTimeout=(fn,ms,...a)=>real(fn,ms===3200?100:ms,...a);
       window.officeFixtureMode=${JSON.stringify(loc.searchParams.get('mode')==='stalled'&&stalledVisits++>0?'confirmed':loc.searchParams.get('mode'))};
      </script><script src="/fixture.js"></script>`})
     }
     unexpected.push(href);return r.abort()
    })
    for(const mode of ['stalled','regular','401','403','503','confirmed']){
     const url=origin+'/portals/administration/modules/ai?mode='+mode+'&bookingId='+(mode==='regular'?'incomplete':booking)
     await evidence?.start(page)
     await page.goto(url)
     if(mode==='401'||mode==='403'){
      await page.waitForFunction(()=>window.destination)
      assert.equal(await page.evaluate(()=>window.destination),mode==='401'?'/login/administration':'/portals')
      assert.equal(await page.evaluate(()=>window.optionalReads??0),0)
     }else if(mode==='503'){
      await page.getByRole('alert').waitFor()
      assert.equal(await page.evaluate(()=>window.optionalReads??0),0)
     }else{
      const fixture=page.locator('[data-office-locale]')
      await fixture.waitFor()
      assert.equal(await fixture.getAttribute('data-office-locale'),locale)
      assert.equal(await fixture.textContent(),mode==='regular'?'no booking':booking)
      assert.equal(await page.evaluate(()=>window.optionalReads),1)
      if(mode==='stalled'){
       assert.equal(await page.evaluate(()=>window.readAborted),true)
       assert.equal(await page.locator('summary').count(),0)
       const link=page.getByRole('link',{name:retry,exact:true})
       await link.waitFor()
       await evidence?.finish(page)
       await evidence?.start(page)
       if(mobile)await link.tap();else await link.click()
       await page.locator('summary').waitFor()
       assert.equal(page.url(),url)
       assert.equal(await fixture.textContent(),booking)
      }else if(mode==='regular'){assert.equal(await page.locator('summary').count(),0)}
      else{
       const summary=page.locator('summary')
       if(mobile)await summary.tap();else await summary.click()
       await page.getByText('Fixture Admin AI ready',{exact:true}).waitFor()
      }
     }
     assert.equal(await page.evaluate(()=>window.routeError),undefined)
     await evidence?.finish(page)
    }
    for(const mode of ['regular','confirmed']){
     await evidence?.start(page)
     await page.goto(origin+'/exports?mode='+mode)
     if(mode==='regular'){
      await page.waitForFunction(()=>window.destination)
      assert.equal(await page.evaluate(()=>window.destination),'/')
     }else{
      const link=page.getByRole('link',{name:download,exact:true})
      await link.waitFor()
      assert.equal(await link.getAttribute('href'),'/api/uptilldawn/export')
      assert.equal(await link.getAttribute('download'),'uptilldawn-uren.xlsx')
      assert.equal(await link.getAttribute('data-export-locale'),locale)
     }
     await evidence?.finish(page)
    }
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    console.log('PASS Office AI and hours export original access boundaries',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
