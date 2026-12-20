import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const url='http://127.0.0.1:39584/portals/promotion/staff'
const bundleUrl=new URL('/fixture.js',url).href
const target='app/(app)/portals/promotion/staff/page.tsx'
const evidencePlan=browserEvidencePlan({root,fixture:'original-promotion-directory-availability',bundleUrl,
 tracked:[target,'components/promotion/promotion-staff-list.tsx']})
const swaps={
 'next/navigation':`export function redirect(path){throw new Error('unexpected redirect '+path)}; export function useRouter(){return {push(){throw Error('unexpected navigation')},refresh(){}}}`,
 '@/lib/server-locale':`export async function requestUiLocale(){return document.documentElement.lang}`,
 '@/lib/actions/auth':`export async function getCurrentUser(){return {id:'10000000-0000-4000-8000-000000000001'}}`,
 '@/lib/supabase/crew-client':`export function createClient(){return {rpc(name){if(name!=='upt_promotion_presence')throw new Error('unexpected write '+name);return {retry(){return this},abortSignal(){return Promise.resolve({data:[],error:null})}}}}}`,
 '@/lib/supabase/crew-server':`
 export async function createClient(){
  return {
   rpc(name){
    if(name!=='upt_promotion_directory')throw new Error('unexpected RPC '+name)
    window.reads++
    const members=[{id:'10000000-0000-4000-8000-000000000002',full_name:'Fixture Alice',portal_label:'promotion',profile_photo_url:'fixture/synthetic.png'},{id:'10000000-0000-4000-8000-000000000003',full_name:'Fixture Bob',portal_label:'events',profile_photo_url:null}]
    const result=window.mode==='stalled-list'?new Promise(()=>{}):
     Promise.resolve(window.mode==='error'?{data:null,error:{code:'unavailable'}}:window.mode==='incomplete'?{data:{},error:null}:{data:window.mode==='empty'?[]:members,error:null})
    return Object.assign(result,{retry(){return this},abortSignal(signal){signal.addEventListener('abort',()=>{window.readAborts++},{once:true});return this}})
   },
   storage:{from(name){
    if(name!=='profile-photos')throw new Error('unexpected storage')
    return {createSignedUrls(paths){
     window.photoRequests.push(paths)
     if(window.mode==='stalled-photo')return new Promise(()=>{})
     return Promise.resolve({data:[],error:null})
    }}
   }}
  }
 }`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...evidencePlan.buildOptions,bundle:true,write:false,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-promotion-read',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:swaps[path]}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import PromotionStaff from './${target}'
  const root=createRoot(document.querySelector('#fixture'))
  PromotionStaff().then(node=>root.render(node)).catch(e=>{window.directoryError=e.message})
 `},
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js'))
const evidence=evidencePlan.track(outputFiles)
const labels={
 nl:['Promotiepersoneel','Het promotiepersoneel kon niet worden geladen.','Opnieuw proberen'],
 fr:['Équipe promotion','Impossible de charger l’équipe promotion.','Réessayer'],
 en:['Promotion team','The promotion team could not be loaded.','Try again'],
 de:['Promotionsteam','Das Promotionsteam konnte nicht geladen werden.','Erneut versuchen'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async ([locale,[title,unavailable,retry]])=>{
  for(const mobile of [false,true])for(const mode of ['stalled-list','incomplete','error','stalled-photo','empty']){
   if(process.env.UPT_DIRECTORY_BEFORE==='1'&&(locale!=='nl'||mobile||mode!=='stalled-photo'))continue
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    const unexpected=[],errors=[]
    let served=0
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',r=>{
     const href=r.request().url()
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
     if(href===url)return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="fixture"></div><script>
      window.mode=${JSON.stringify(served++===0?mode:'ready')};window.reads=0;window.readAborts=0;window.photoRequests=[];
      const real=window.setTimeout.bind(window);
      window.setTimeout=(fn,ms,...a)=>real(fn,ms===3400||ms===2000?100:ms,...a);
     </script><script src="/fixture.js"></script>`})
     if(new URL(href).pathname==='/favicon.ico')return r.fulfill({status:204})
     unexpected.push(href);return r.abort()
    })
    await page.goto(url)
    if(process.env.UPT_DIRECTORY_BEFORE==='1'){
     await page.waitForFunction(()=>window.photoRequests.length===1)
     await assert.rejects(page.getByText('Fixture Alice',{exact:true}).waitFor({timeout:400}))
     console.log('Reproduced original promotion staff hidden indefinitely while private photos load')
     continue
    }
    await page.getByRole('heading',{name:title,exact:true}).waitFor({timeout:2200})
    assert.equal(await page.evaluate(()=>window.reads),1)
    if(mode==='empty'){
     const empty={nl:'Geen goedgekeurde teamleden gevonden.',fr:'Aucun membre approuvé.',en:'No approved team members found.',de:'Keine genehmigten Teammitglieder gefunden.'}[locale]
     await page.getByText(empty,{exact:true}).waitFor()
     assert.equal(await page.getByRole('alert').count(),0)
     assert.equal(await page.getByRole('link',{name:retry,exact:true}).count(),0)
     assert.equal(await page.evaluate(()=>window.photoRequests.length),0)
     assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[])
     await evidence?.finish(page)
     console.log('PASS promotion directory verifies empty data',locale,mobile?'mobile':'desktop')
     continue
    }
    if(mode!=='stalled-photo'){
     assert.equal(await page.evaluate(()=>window.readAborts),mode==='stalled-list'?1:0)
     await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
     assert.equal(await page.getByRole('heading',{level:2}).count(),0)
     assert.equal(await page.evaluate(()=>window.photoRequests.length),0)
     await evidence?.finish(page)
     await evidence?.start(page)
     const link=page.getByRole('link',{name:retry,exact:true})
     if(mobile)await link.tap();else await link.click()
    }
    await page.getByText('Fixture Alice',{exact:true}).waitFor()
    await page.getByText('Fixture Bob',{exact:true}).waitFor()
    assert.equal(await page.getByRole('heading',{level:2}).count(),2)
    assert.equal(await page.getByRole('img').count(),0)
    assert.deepEqual(await page.evaluate(()=>window.photoRequests),[['fixture/synthetic.png']])
    assert.equal(page.url(),url)
    assert.equal(await page.evaluate(()=>window.directoryError),undefined)
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[])
    await evidence?.finish(page)
    console.log('PASS promotion directory keeps statuses readable',mode,locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
