import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const port=39610,origin='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'original-staff-earlier-tender',bundleUrl:origin+'/fixture.js',
 tracked:['components/crew/staff-earlier-register-tender.tsx','components/crew/staff-interrupted-tender.tsx']})
const {outputFiles}=await build({
 outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 stdin:{sourcefile:'staff-tender-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {StaffEarlierRegisterTender} from './components/crew/staff-earlier-register-tender'
 import {createRegisterCheckoutHandoff,scanEarlierUnsubmittedTenders} from './lib/venue/register-checkout-intent'
 const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
 const actorId=id(9), eventId=id(1)
 const prior={station:'bar',eventId,workplaceId:id(2),workSessionId:id(3)}
 const scope={eventIds:[eventId],active:{station:'merch',eventId,workplaceId:id(4),workSessionId:id(5)}}
 const locale=new URLSearchParams(location.search).get('locale')
 const names={bar:'Desk A',merch:'Desk B',tokens:'Desk C'}
 const unexpected=()=>{throw Error('UNEXPECTED_TENDER_TRANSPORT')}
 const remaining=()=>scanEarlierUnsubmittedTenders(actorId,scope,localStorage)
 if(new URLSearchParams(location.search).get('partial')==='1'){
  const pending='upt-register-intent-v1:'+actorId+':tokens:'+eventId+':'+id(6)
  const tender='upt-register-tender-v1:'+actorId+':'
  localStorage.setItem(tender+'tokens:'+eventId+':'+id(6),'1')
  localStorage.setItem(tender+'bar:'+eventId+':'+id(2),'1')
  const original=Storage.prototype.getItem
  Storage.prototype.getItem=function(key){
   if(key===pending)throw Error('Neighboring till is unreadable')
   return original.call(this,key)
  }
 }
 if(location.pathname==='/prior'){
  const handoff=createRegisterCheckoutHandoff({actorId,scope:prior,storage:localStorage,locks:navigator.locks,
   transport:{checkout:unexpected,receipt:unexpected}})
  handoff.beginTender(new AbortController().signal).then(held=>{
   if(!held||!handoff.markTender())throw Error('fixture could not register its local marker')
   document.querySelector('main').dataset.ready='yes'
  })
 }else{
  function Fixture(){
   const [{items,incomplete},setScan]=useState(remaining)
   return <><StaffEarlierRegisterTender actorId={actorId} scope={scope} locale={locale} names={names} items={items}
    refresh={()=>setScan(remaining())} headingId="previous-workplace"/>
    <output data-count>{items.length}</output><output data-incomplete>{String(incomplete)}</output></>
  }
  createRoot(document.querySelector('main')).render(<Fixture/>)
 }
 `},
})
const evidence=plan.track(outputFiles)
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const server=createServer((req,res)=>{
 if(req.method!=='GET'){res.statusCode=405;return res.end()}
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 if(!['/prior','/current'].includes(new URL(req.url,origin).pathname)){res.statusCode=404;return res.end()}
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const titles={
 nl:'Onderbroken ontvangst aan je vorige werkplek',
 en:'Interrupted tender at your previous workplace',
 fr:'Encaissement interrompu à votre poste précédent',
 de:'Unterbrochene Entgegennahme am vorherigen Arbeitsplatz',
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,title] of Object.entries(titles))await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   let unexpected=0
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   await ctx.route('**/*',r=>{
    if(new URL(r.request().url()).origin===origin&&r.request().method()==='GET')return r.continue()
    unexpected++;return r.abort()
   })
   const old=await ctx.newPage(),page=await ctx.newPage()
   page.setDefaultTimeout(7500)
   await old.goto(origin+'/prior?locale='+locale)
   await old.locator('main[data-ready=yes]').waitFor({state:'attached',timeout:7500})
   await evidence?.start(page)
   await page.goto(origin+'/current?locale='+locale)
   const section=page.getByRole('region',{name:title,exact:true})
   await section.waitFor()
   assert.equal(await section.getByText('Desk A',{exact:true}).isVisible(),true)
   const release=section.getByRole('button'),confirmed=section.getByRole('checkbox')
   assert.equal(await release.isDisabled(),true)
   await confirmed.check()
   await release.click()
   await section.getByRole('status').waitFor()
   assert.equal(await page.locator('[data-count]').textContent(),'1')
   await old.close()
   const marker=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('upt-register-tender-v1:')).length)
   assert.equal(await marker(),1,'closing the prior tab cannot release tender on its own')
   await page.clock.install()
   await page.evaluate(()=>{
    const request=navigator.locks.request
    navigator.locks.request=function(name,_options,visit){
     navigator.locks.request=request
     return new Promise(resolve=>{window.finishPreviousLock=()=>resolve(visit({name}))})
    }
   })
   await release.click()
   await page.waitForFunction(()=>typeof window.finishPreviousLock==='function')
   await page.clock.fastForward(8_050)
   await section.getByRole('status').waitFor()
   await page.evaluate(()=>window.finishPreviousLock())
   assert.equal(await marker(),1,'a late browser reply cannot release a timed-out attempt')
   await release.click()
   await section.waitFor({state:'detached'})
   assert.equal(await page.locator('[data-count]').textContent(),'0')
   assert.equal(await marker(),0)
   await page.goto(origin+'/current?partial=1&locale='+locale)
   await section.waitFor()
   assert.equal(await section.getByText('Desk A',{exact:true}).isVisible(),true)
   assert.equal(await section.getByText('Desk C',{exact:true}).count(),0)
   assert.equal(await page.locator('[data-incomplete]').textContent(),'true')
   assert.equal(await marker(),2)
   await section.getByRole('checkbox').check()
   await section.getByRole('button').click()
   await section.waitFor({state:'detached'})
   assert.equal(await page.locator('[data-incomplete]').textContent(),'true')
   assert.equal(await marker(),1,'the unreadable till keeps its marker')
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS previous workplace tender',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
