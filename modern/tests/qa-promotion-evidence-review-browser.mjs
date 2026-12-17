import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39593',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'promotion-evidence-review',tracked:[
 'modern/src/components/promotion-evidence-review.tsx','modern/src/lib/promotion-evidence.ts',
],bundleUrl})
const stubs={
 '../lib/session':'export const useSession=()=>({identity:window.fixture.identity})',
 '../lib/use-locale':'export const useLocale=()=>({locale:document.documentElement.lang})',
 '../lib/operational-mutations':'export const writesAvailable=()=>true',
 './operational-writes':`export const requireUuid=value=>value;export const verifyOwnSession=async()=>window.fixture.identity.id`,
 './supabase':`export const supabase=()=>({async rpc(name,payload){
  if(name!=="upt_admin_review_promotion_evidence")throw Error("unexpected rpc");
  window.fixture.writes.push(payload);
  window.fixture.rows=window.fixture.rows.map(row=>row.id===payload.p_evidence?{...row,verification_status:payload.p_status,verified_at:'2026-12-15T12:45:00Z'}:row);
  return {data:null,error:{message:'receipt lost'}};
 },from(name){
  if(name!=="promotion_evidence")throw Error("unexpected table");
  const query={select:()=>query,order:()=>query,limit:()=>query,abortSignal:async()=>{
   window.fixture.reads++;return {data:window.fixture.rows,error:null};
  }};return query;
 }})`,
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 alias:{react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import PromotionEvidenceReview from './modern/src/components/promotion-evidence-review'
  window.fixture={identity:null,rows:null,reads:0,writes:[]}
  const page=createRoot(document.querySelector('main'))
  window.fixture.open=role=>{
   window.fixture.identity=role?{role,id:'10000000-0000-4000-8000-000000000001'}:null
   page.render(<div data-fixture-role={role||'signed-out'}><PromotionEvidenceReview/></div>)
  }
  window.fixture.open(null)
 `},
 define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_MIGRATION_ALLOW_WRITES':'"true"'},
 plugins:[{name:'promotion-fixture',setup(plugin){
  plugin.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'fixture'}:undefined)
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:stubs[path]}))
 }}],
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const copy={
 nl:['Vernieuwen','Bewijzen konden niet worden opgehaald. Probeer opnieuw.','Wacht op controle','Nog geen bewijs ingediend.'],
 fr:['Actualiser','Impossible de charger les preuves. Réessayez.','En attente de vérification','Aucune preuve envoyée.'],
 en:['Refresh','Could not load evidence. Try again.','Awaiting review','No evidence submitted yet.'],
 de:['Aktualisieren','Nachweise konnten nicht geladen werden. Versuche es erneut.','Wartet auf Überprüfung','Noch keine Nachweise eingereicht.'],
}
const decisionCopy={
 nl:['Beoordelen','Motivering (minimaal 10 tekens)','Goedkeuren','Beoordeling niet bevestigd.','Goedgekeurd'],
 fr:['Examiner','Motivation (10 caractères minimum)','Valider','Décision non confirmée.','Approuvé'],
 en:['Review','Reason (minimum 10 characters)','Verify','Review was not confirmed.','Approved'],
 de:['Prüfen','Begründung (mindestens 10 Zeichen)','Bestätigen','Prüfung nicht bestätigt.','Genehmigt'],
}
const row={id:'10000000-0000-4000-8000-000000000002',assignment_id:'10000000-0000-4000-8000-000000000003',
 verification_status:'pending',submitted_at:'2026-12-15T12:40:00Z',verified_at:null}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [lang,[refresh,error,status,empty]] of Object.entries(copy))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(7500)
   const runtimeErrors=[]
   page.on('pageerror',err=>runtimeErrors.push(err.message))
   await evidence?.start(page)
   await page.route('**/*',route=>{
    const url=route.request().url()
    if(url===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url===origin+'/administration')return route.fulfill({contentType:'text/html',body:
     '<!doctype html><html lang="'+lang+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    return route.abort()
   })
   await page.goto(origin+'/administration',{waitUntil:'domcontentloaded'})
   await page.locator('[data-fixture-role="signed-out"]').waitFor({state:'attached'})
   await page.evaluate(()=>window.fixture.open('staff'))
   await page.locator('[data-fixture-role="staff"]').waitFor({state:'attached'})
   assert.equal(await page.evaluate(()=>window.fixture.reads),0)
   await page.evaluate(()=>window.fixture.open('admin'))
   await page.getByRole('alert').filter({hasText:error}).waitFor().catch(async cause=>{
    throw new Error(JSON.stringify({runtimeErrors,body:await page.locator('main').innerText(),reads:await page.evaluate(()=>window.fixture.reads)}),{cause})
   })
   assert.equal(await page.getByText(empty,{exact:true}).count(),0)
   await page.evaluate(row=>{window.fixture.rows=[row]},row)
   await page.getByRole('button',{name:refresh,exact:true}).click()
   await page.getByText(status,{exact:true}).waitFor()
   assert.equal(await page.getByRole('alert').count(),0)
   const [review,reason,verify,unconfirmed,approved]=decisionCopy[lang]
   await page.getByRole('button',{name:review,exact:true}).click()
   const note=page.getByRole('textbox',{name:reason,exact:true})
   await note.fill('Test of uncertain response')
   const verifyButton=page.getByRole('button',{name:verify,exact:true})
   await verifyButton.click()
   await page.getByText(unconfirmed,{exact:true}).waitFor()
   assert.equal(await note.inputValue(),'Test of uncertain response')
   assert.equal(await verifyButton.isDisabled(),true,'Do not repeat an unconfirmed decision before refreshing')
   assert.equal(await page.getByText(approved,{exact:true}).count(),0)
   assert.equal(await page.evaluate(()=>window.fixture.writes.length),1)
   await page.getByRole('button',{name:refresh,exact:true}).click()
   await page.getByText(approved,{exact:true}).waitFor()
   assert.equal(await page.getByRole('button',{name:review,exact:true}).count(),0)
   assert.equal(await page.evaluate(()=>window.fixture.writes.length),1,'Refreshing never resubmits the decision')
   await page.evaluate(()=>{window.fixture.rows=[]})
   await page.getByRole('button',{name:refresh,exact:true}).click()
   await page.getByText(empty,{exact:true}).waitFor()
   assert.equal(await page.getByRole('alert').count(),0)
   assert.equal(await page.getByText(status,{exact:true}).count(),0)
   assert.equal(await page.evaluate(()=>window.fixture.reads),4)
   assert.deepEqual(runtimeErrors,[])
   await evidence?.finish(page)
   console.log('PASS promotion evidence unavailable, retry and confirmed empty',lang,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 await evidence?.write()
}finally{await browser.close()}
