import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39599',bundleUrl=origin+'/bundle.js',fixtureUrl=origin+'/god-mode'
const plan=browserEvidencePlan({root,fixture:'god-logs-source-recovery',tracked:['components/god-mode/maker-logs.tsx'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,minify:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {MakerLogs} from './components/god-mode/maker-logs'
 createRoot(document.querySelector('main')).render(<MakerLogs environment="main" externalDiagnosis={location.search==='?remote'} onDiagnose={id=>{document.querySelector('main').dataset.diagnosed=id}}/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Appfouten','Vernieuwen','Alle bronnen','De loggegevens zijn niet beschikbaar.'],
 fr:['Erreurs de l’app','Actualiser','Toutes les sources','Journaux indisponibles.'],
 en:['App errors','Refresh','All sources','Logs unavailable.'],
 de:['App-Fehler','Aktualisieren','Alle Quellen','Protokolle sind nicht verfügbar.'],
}
const stamp='2026-01-01T10:00:00Z'
const activeId='bcde0000-1111-4222-8333-0123456789ab'
const diagnosis=/Onderzoek met AI|Analyser avec IA|Diagnose with AI|Mit KI analysieren/i
const recovered={errors:[
 {id:activeId,error_name:'TypeError',route:'/events',error_message:'Restored fixture error',status:'reported',created_at:stamp},
 ...['resolved','auto_resolved','dismissed','unknown','reported','reported'].map((status,i)=>({
  id:i===4?'invalid-identity':`bcde000${i+1}-1111-4222-${i===5?'3':'8'}333-0123456789ab`,route:'/events',error_message:'History fixture '+i,status,created_at:stamp,
 })),
],audit:[],recovery:[]}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[errors,refresh,all,unavailable]] of Object.entries(words))for(const mobile of [false,true])for(const remote of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   let release
   const stall=new Promise(resolve=>{release=resolve})
   page.once('close',release)
   const pageUrl=fixtureUrl+(remote?'?remote':'')
   const counts={logs:0,'platform-logs':0,'cloudflare-logs':0}
   const unexpected=[]
   await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method()
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url.href===pageUrl)return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    const part=url.pathname.split('/').at(-1)
    if(url.origin===origin&&url.pathname==='/api/god/'+part&&method==='GET'&&Object.hasOwn(counts,part)){
     assert.equal(url.search,'?environment=main&limit=100')
     const nth=++counts[part]
     if(part==='logs'&&nth===1)return r.fulfill({status:503,json:{error:'Incomplete log snapshot'}})
     if(part==='cloudflare-logs'&&nth===1)await stall
     if(page.isClosed())return
     return r.fulfill({status:200,json:{environment:'main',logs:part==='logs'?
      nth===3?{...recovered,audit:null}:recovered:
      [{timestamp:stamp,source:part,message:part==='platform-logs'?'Verified platform fixture':'Verified Cloudflare fixture'}]}})
    }
    unexpected.push([method,url.href]);return r.abort()
   })
   const tap=target=>mobile?target.tap():target.click()
   await evidence?.start(page)
   await page.goto(pageUrl,{waitUntil:'domcontentloaded'})
   const button=page.getByRole('button',{name:refresh,exact:true})
   await page.getByText('Verified platform fixture',{exact:true}).waitFor()
   await tap(page.getByRole('button',{name:errors}))
   await page.getByRole('alert').filter({hasText:unavailable}).waitFor()
   assert.equal(await button.isEnabled(),true,'Refreshing the chosen source must not wait for Cloudflare')
   await tap(button)
   await page.getByText('Restored fixture error',{exact:true}).waitFor()
   const open=page.locator('article').filter({hasText:'Restored fixture error'})
   for(let i=0;i<6;i++){
    const historical=page.locator('article').filter({hasText:'History fixture '+i})
    assert.equal(await historical.count(),1)
    assert.equal(await historical.locator('a,button').count(),0,'History or unconfirmed status/identity must not offer diagnosis')
   }
   if(remote){
    assert.equal(await open.getByRole('link').getAttribute('href'),'https://uptilldawn-main.uptilldawn.workers.dev/god-mode?error-report='+activeId)
    assert.equal(await open.getByRole('button').count(),0)
   }else{
    await tap(open.getByRole('button',{name:diagnosis}))
    assert.equal(await page.locator('main').getAttribute('data-diagnosed'),activeId)
   }
   assert.equal(await page.getByRole('alert').count(),0)
   assert.deepEqual(counts,{logs:2,'platform-logs':1,'cloudflare-logs':1})
   await tap(page.getByRole('button',{name:all,exact:true}))
   await page.getByText('Verified platform fixture',{exact:true}).waitFor()
   release()
   await page.getByText('Verified Cloudflare fixture',{exact:true}).waitFor()
   await tap(button)
   await page.getByText('Verified Cloudflare fixture',{exact:true}).waitFor()
   assert.deepEqual(counts,{logs:3,'platform-logs':2,'cloudflare-logs':2})
   await page.getByText('Restored fixture error',{exact:true}).waitFor()
   const audit={nl:'Wijzigingsaudit',fr:'Audit des modifications',en:'Change audit',de:'Änderungsaudit'}[locale]
   const section=page.getByRole('button',{name:audit,exact:true})
   await tap(section)
   await page.getByRole('alert').waitFor()
   assert.equal(await page.getByRole('button',{name:audit+' · 0',exact:true}).count(),0)
   assert.ok(await button.isEnabled())
   await tap(button)
   await page.getByRole('button',{name:audit+' · 0',exact:true}).waitFor()
   assert.equal(await page.getByRole('alert').count(),0)
   assert.deepEqual(counts,{logs:4,'platform-logs':2,'cloudflare-logs':2})
   assert.equal(page.url(),pageUrl)
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log('PASS selected God Mode log source recovers independently, all-source refresh preserved',locale,mobile?'mobile':'desktop',remote?'other-environment':'local')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
