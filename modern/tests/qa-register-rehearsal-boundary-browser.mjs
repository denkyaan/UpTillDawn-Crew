import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
const root=resolve(import.meta.dirname,'../..')
const target='components/crew/staff-register-rehearsal.tsx'
const origin='http://127.0.0.1:39596',other='http://localhost:39596',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'original-register-rehearsal-boundary',bundleUrl,tracked:[target]})
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'rehearsal-knob-test',setup(p){
  p.onResolve({filter:/^\.\/staff-workplace-register$/},()=>({path:'register-probe',namespace:'synthetic'}))
  p.onLoad({filter:/.*/,namespace:'synthetic'},()=>({loader:'tsx',resolveDir:root,contents:`
   import {useState} from 'react'
   export function StaffWorkplaceRegister({discover,loadCatalogue,transport}){
    const [result,set]=useState('idle')
    const call=async fn=>{try{set((await fn(new AbortController().signal)).fixture)}catch{set('not confirmed')}}
    return <><button onClick={()=>call(discover)}>Read fixture station</button>
     <button onClick={()=>call(signal=>loadCatalogue({eventId:'fictional-event'},signal))}>Read fixture catalogue</button>
     <button onClick={()=>call(signal=>transport.receipt({requestId:'fictional-receipt'},signal))}>Read fixture receipt</button>
     <output>{result}</output></>
   }
  `}))
 }}],stdin:{resolveDir:root,loader:'tsx',resolveDir:root,contents:`
  import {createRoot} from 'react-dom/client'
  import Rehearsal from './${target}'
  createRoot(document.querySelector('#mount')).render(<Rehearsal actorId="fictional-actor" eventId="fictional-event"
   workplaceId="fictional-workplace" locale={document.documentElement.lang}/>);
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={nl:'Kassaproef met fictieve gegevens. Geen echte betaling of uitgifte.',
 en:'Register rehearsal with synthetic data. No real payment or issuance.',
 fr:'Essai de caisse avec des données fictives. Aucun vrai paiement ni ticket délivré.',
 de:'Kassenprobe mit fiktiven Daten. Keine echte Zahlung oder Ausgabe.'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async ([locale,notice])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    const reads=[],unexpected=[],errors=[]
    let servedHtml=false
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if((loc.origin===origin||loc.origin===other)&&loc.pathname==='/fixture.js')return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if((loc.origin===origin||loc.origin===other)&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if((loc.origin===origin||loc.origin===other)&&loc.pathname==='/fixture'&&r.request().method()==='GET')return r.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><main data-app-shell-ready="true"><div data-workplace-context-ready="false"><div id="mount"></div></div></main><script src="/fixture.js"></script>`,
     })
     if(loc.origin===origin&&loc.pathname.startsWith('/api/uptilldawn/staff-register-rehearsal/')&&r.request().method()==='GET'){
      const key=loc.pathname.split('/').at(-1);reads.push(key+loc.search);
      if(key==='catalogue'&&!servedHtml){servedHtml=true;return r.fulfill({contentType:'text/html',body:'fixture invalid reply'})}
      return r.fulfill({json:{fixture:key}})
     }
     unexpected.push(href);return r.abort()
    })
    await page.goto(origin+'/fixture')
    await page.locator('#mount > div').waitFor({state:'attached',timeout:4500})
    const panel=page.locator('[data-staff-app-rehearsal]')
    assert.equal(await panel.count(),0)
    assert.deepEqual(reads,[])
    await page.locator('[data-workplace-context-ready]').evaluate(e=>e.dataset.workplaceContextReady='true')
    await panel.getByText(notice,{exact:true}).waitFor({timeout:4500})
    for(const [name,result] of [['Read fixture station','active-register'],['Read fixture catalogue','not confirmed'],['Read fixture catalogue','catalogue'],['Read fixture receipt','receipt']]){
     const button=panel.getByRole('button',{name,exact:true})
     if(mobile)await button.tap();else await button.click()
     await panel.getByText(result,{exact:true}).waitFor({timeout:4500})
    }
    await page.locator('[data-workplace-context-ready]').evaluate(e=>e.dataset.workplaceContextReady='false')
    await panel.waitFor({state:'detached',timeout:4500})
    await evidence?.finish(page)
    await page.goto(other+'/fixture')
    assert.equal(await panel.count(),0)
    assert.deepEqual(reads,['active-register','catalogue?eventId=fictional-event','catalogue?eventId=fictional-event','receipt?requestId=fictional-receipt'])
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    console.log('PASS isolated register rehearsal boundary and retry',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
