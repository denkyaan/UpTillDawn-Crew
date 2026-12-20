import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39598',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'briefing-attachment-retry',
 tracked:['components/crew/briefing-attachment-card.tsx','lib/crew/signed-work-media.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {BriefingAttachmentCard} from './components/crew/briefing-attachment-card'
  createRoot(document.querySelector('main')).render(<article>
   <p>Synthetic instructions remain readable.</p>
   <BriefingAttachmentCard path="briefings/fixture.png" mime="image/png" locale={document.documentElement.lang} initial={null}/>
  </article>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-private-media',setup(plugin){
  plugin.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'storage',namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`
    export const createClient=()=>({storage:{from:bucket=>({createSignedUrl:(path,seconds)=>{
     const n=window.proof.calls.push({bucket,path,seconds})
     if(n===1)return new Promise(resolve=>{window.proof.finish=()=>resolve({data:{signedUrl:'/late.png'},error:null})})
     if(n===2)return Promise.resolve({data:{},error:null})
     return Promise.resolve({data:{signedUrl:n===3?'/missing.png':'/known.png'},error:null})
    }})}})
  `}))
 }}]
})
const payload=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const labels={
 nl:['Bijlage niet beschikbaar.','Bijlage opnieuw laden','Foto bij instructie'],
 fr:['Pièce jointe indisponible.','Recharger la pièce jointe','Photo de l’instruction'],
 en:['Attachment unavailable.','Reload attachment','Instruction photo'],
 de:['Anhang nicht verfügbar.','Anhang neu laden','Foto zur Anweisung'],
}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9O8AAAAASUVORK5CYII=','base64')
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[unavailable,retry,alt]] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   const errors=[],imagePaths=[]
   page.on('pageerror',error=>errors.push(error.message))
   await page.route('**/*',r=>{
    const url=new URL(r.request().url())
    if(url.origin!==origin)return r.abort()
    if(url.pathname==='/bundle.js')return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(payload.contents)})
    if(url.pathname==='/briefings')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    imagePaths.push(url.pathname)
    if(url.pathname==='/known.png')return r.fulfill({contentType:'image/png',body:png})
    return r.fulfill({status:404,body:''})
   })
   await page.addInitScript(()=>{
    window.proof={calls:[]}
    const timer=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...rest)=>timer(fn,ms===5000?450:ms,...rest)
   })
   await evidence?.start(page)
   await page.goto(origin+'/briefings')
   const status=page.getByText(unavailable,{exact:true})
   const button=page.getByRole('button',{name:retry,exact:true})
   const click=async()=>mobile?button.tap():button.click()
   await status.waitFor()
   await button.evaluate(node=>{node.click();node.click()})
   await page.waitForFunction(()=>window.proof.calls.length===1)
   await status.waitFor()
   await page.evaluate(()=>window.proof.finish())
   assert.equal(await page.getByRole('img',{name:alt}).count(),0)
   await click()
   await page.waitForFunction(()=>window.proof.calls.length===2)
   await status.waitFor()
   await click()
   await page.waitForFunction(()=>window.proof.calls.length===3)
   await status.waitFor()
   assert.deepEqual(imagePaths,['/missing.png'])
   await click()
   const image=page.getByRole('img',{name:alt})
   await image.waitFor()
   await image.evaluate(node=>node.decode())
   assert.equal(await image.getAttribute('src'),'/known.png')
   assert.equal(await button.count(),0)
   assert.deepEqual(imagePaths,['/missing.png','/known.png'])
   assert.deepEqual(await page.evaluate(()=>window.proof.calls),Array(4).fill({bucket:'work-media',path:'briefings/fixture.png',seconds:300}))
   assert.equal(page.url(),origin+'/briefings')
   assert.equal(await page.getByText('Synthetic instructions remain readable.').isVisible(),true)
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,localRetryCases:4,verified:true}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
