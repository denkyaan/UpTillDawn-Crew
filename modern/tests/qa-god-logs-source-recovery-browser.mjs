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
 createRoot(document.querySelector('main')).render(<MakerLogs environment="main" onDiagnose={()=>{}}/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const words={
 nl:['Appfouten','Vernieuwen','Alle bronnen','De loggegevens zijn niet beschikbaar.'],
 fr:['Erreurs de l’app','Actualiser','Toutes les sources','Journaux indisponibles.'],
 en:['App errors','Refresh','All sources','Logs unavailable.'],
 de:['App-Fehler','Aktualisieren','Alle Quellen','Protokolle sind nicht verfügbar.'],
}
const stamp='2026-01-01T10:00:00Z'
const recovered={errors:[{id:'report-1',error_name:'TypeError',route:'/events',error_message:'Restored fixture error',
 status:'reported',created_at:stamp}],audit:[],recovery:[]}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[errors,refresh,all,unavailable]] of Object.entries(words))await Promise.all([false,true].map(async mobile=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   let release
   const stall=new Promise(resolve=>{release=resolve})
   page.once('close',release)
   const counts={logs:0,'platform-logs':0,'cloudflare-logs':0}
   const unexpected=[]
   await page.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method()
    if(url.href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url.href===fixtureUrl)return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    const part=url.pathname.split('/').at(-1)
    if(url.origin===origin&&url.pathname==='/api/god/'+part&&method==='GET'&&Object.hasOwn(counts,part)){
     assert.equal(url.search,'?environment=main&limit=100')
     const nth=++counts[part]
     if(part==='logs'&&nth===1)return r.fulfill({status:503,json:{error:'Incomplete log snapshot'}})
     if(part==='cloudflare-logs'&&nth===1)await stall
     if(page.isClosed())return
     return r.fulfill({status:200,json:{environment:'main',logs:part==='logs'?recovered:
      [{timestamp:stamp,source:part,message:part==='platform-logs'?'Verified platform fixture':'Verified Cloudflare fixture'}]}})
    }
    unexpected.push([method,url.href]);return r.abort()
   })
   const tap=target=>mobile?target.tap():target.click()
   await evidence?.start(page)
   await page.goto(fixtureUrl,{waitUntil:'domcontentloaded'})
   const button=page.getByRole('button',{name:refresh,exact:true})
   await page.getByText('Verified platform fixture',{exact:true}).waitFor()
   await tap(page.getByRole('button',{name:errors}))
   await page.getByRole('alert').filter({hasText:unavailable}).waitFor()
   assert.equal(await button.isEnabled(),true,'Refreshing the chosen source must not wait for Cloudflare')
   await tap(button)
   await page.getByText('Restored fixture error',{exact:true}).waitFor()
   assert.equal(await page.getByRole('alert').count(),0)
   assert.deepEqual(counts,{logs:2,'platform-logs':1,'cloudflare-logs':1})
   await tap(page.getByRole('button',{name:all,exact:true}))
   await page.getByText('Verified platform fixture',{exact:true}).waitFor()
   release()
   await page.getByText('Verified Cloudflare fixture',{exact:true}).waitFor()
   await tap(button)
   await page.getByText('Verified Cloudflare fixture',{exact:true}).waitFor()
   assert.deepEqual(counts,{logs:3,'platform-logs':2,'cloudflare-logs':2})
   assert.equal(page.url(),fixtureUrl)
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log('PASS selected God Mode log source recovers independently, all-source refresh preserved',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
 evidence?.write()
}finally{await browser.close()}
