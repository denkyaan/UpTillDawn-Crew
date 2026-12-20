import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const target='app/(app)/portals/administration/modules/artists/[id]/agreement/signing-check/[versionId]/page.tsx'
const id='778dff39-60e1-4dcc-bca5-ce56280d6409',versionId='28ff1c7d-15ae-4243-ace3-0a685f0595a1'
const event='c38a8590-ab57-41d9-b307-83b11af591b8'
const origin='http://127.0.0.1:39591',bundleUrl=origin+'/fixture.js'
const agreement='/portals/administration/modules/artists/'+id+'/agreement'
const signing=agreement+'/signing-check/'+versionId
const admin='/events/'+event+'/command'
const cases=[
 {path:signing,returnPath:agreement,adminScoped:false},
 {path:admin+'?artists=signing&booking='+id+'&version='+versionId,returnPath:admin,adminScoped:true},
]
const labels={
 nl:['Controle vóór ondertekening','Opnieuw proberen','Ondertekenstatus','Concept'],
 fr:['Contrôle avant signature','Réessayer','Statut de signature','Brouillon'],
 en:['Pre-signing checks','Try again','Signing status','Draft'],
 de:['Prüfung vor Unterzeichnung','Erneut versuchen','Signaturstatus','Entwurf'],
}
const swaps={
 'next/link':'export default function Link(props){return <a {...props}/>}',
 'next/navigation':"export function notFound(){throw Error('NOT_FOUND')}",
 '@/lib/server-locale':'export async function requestUiLocale(){return document.documentElement.lang}',
 '@/lib/actions/auth':'export async function getCurrentUser(){return {approved:true,realIsAdmin:true}}',
 '@/lib/supabase/crew-server':`export async function createClient(){
  return {from(table){if(table!=='admin_artist_bookings')throw Error('unexpected scope read');
   return {select(){return this},eq(){return this},retry(v){if(v!==false)throw Error('unexpected retry');return this},
    abortSignal(){return this},async maybeSingle(){return {data:{id:'${id}',event_id:'${event}'},error:null,status:200}}};
  }};
 }`,
 '@/lib/administration/contract-signing-operator-preflight':`export async function getArtistSigningDispatchPreflight(i,signal){
  if(i.bookingId!=='${id}'||i.agreementVersionId!=='${versionId}')throw Error('wrong contract');
  window.preflightReads++;
  window.deadlinePropagated=Boolean(signal);
  if(window.testMode==='pending')return new Promise(()=>{});
  return {ready:false,status:'draft',reasons:['dispatch_disabled','archive_verification_required']};
 }`,
}
const plan=browserEvidencePlan({root,fixture:'original-signing-status-and-recovery',bundleUrl,tracked:[target]})
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-contract-signing-read',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:swaps[path],loader:'tsx',resolveDir:root}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Signing from './${target}'
  Signing({params:Promise.resolve({id:'${id}',versionId:'${versionId}',adminArtistEvent:window.adminScoped?'${event}':undefined})})
   .then(node=>createRoot(document.querySelector('#mount')).render(node))
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async ([locale,[title,retry,status,draft]])=>{
  for(const mobile of [false,true])for(const entry of cases){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    let visited=0
    const unexpected=[],errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===origin&&loc.pathname===new URL(entry.path,origin).pathname&&r.request().method()==='GET')return r.fulfill({
      contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script>
       window.adminScoped=${entry.adminScoped};window.preflightReads=0;window.testMode='${visited++===0?'pending':'ready'}';
       const t=setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>t(fn,ms===12000?80:ms,...a);
      </script><script src="/fixture.js"></script>`,
     })
     unexpected.push(href);return r.abort()
    })
    await page.goto(origin+entry.path)
    await page.getByRole('heading',{name:title,exact:true}).waitFor()
    const alert=page.getByRole('alert')
    await alert.waitFor()
    assert.equal(await page.evaluate(()=>window.preflightReads),1)
    assert.equal(await page.evaluate(()=>window.deadlinePropagated),true)
    assert.equal(await page.getByRole('status').count(),0)
    const back=await page.getByRole('link').first().getAttribute('href')
    assert.ok(back?.startsWith(entry.returnPath))
    const link=alert.getByRole('link',{name:retry,exact:true})
    const linkHref=await link.getAttribute('href')
    assert.ok(linkHref?.startsWith(entry.adminScoped?admin:signing))
    await evidence?.finish(page)
    await evidence?.start(page)
    if(mobile)await link.tap();else await link.click()
    await page.getByRole('status').waitFor()
    await page.getByText(status+': '+draft,{exact:true}).waitFor({timeout:4000})
    assert.equal(await page.evaluate(()=>window.preflightReads),1)
    assert.equal(await page.evaluate(()=>window.deadlinePropagated),true)
    assert.equal(await page.getByRole('alert').count(),0)
    assert.equal(await page.getByRole('button').count(),0)
    assert.equal(page.url(),origin+linkHref)
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log('PASS signing status in same portal, localized and read-only',locale,mobile?'mobile':'desktop',entry.adminScoped?'admin':'office')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
