import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const target='app/(app)/portals/[portal]/page.tsx'
const lazy='components/administration/lazy-administration-overview-dashboard.tsx'
const sync='app/(app)/portals/promotion/sync/page.tsx'
const help='app/(app)/help/page.tsx'
const origin='http://127.0.0.1:39594',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'original-portal-fallback-and-help',bundleUrl,tracked:[target,lazy,sync,help]})
const swaps={
 'next/link':'export default function Link({prefetch,...props}){return <a {...props}/>}',
 'next/navigation':`export function redirect(path){throw Object.assign(Error('redirect'),{path})}
 export function notFound(){throw Object.assign(Error('not found'),{path:'404'})}`,
 'next/dynamic':`import {lazy,Suspense} from 'react';export default function dynamic(load,{loading:Loading}){
  const Child=lazy(async()=>{await new Promise(r=>setTimeout(r,window.dashboardDelay));return {default:await load()}});
  return props=><Suspense fallback={<Loading/>}><Child {...props}/></Suspense>
 }`,
 '@/lib/locale-preferences':'export function activeUiLocale(){return document.documentElement.lang}',
 '@/lib/server-locale':'export async function requestUiLocale(){return document.documentElement.lang}',
 '@/lib/actions/auth':`export async function getCurrentUser(){
  if(window.mode==='anonymous')return null;
  const admin=window.mode==='admin'||window.mode==='blocked-admin';
  return {id:'fixture',approved:true,realIsAdmin:admin,isAdmin:admin,isOwner:false,account_blocked:window.mode==='blocked-admin'};
 }`,
 '@/lib/portal-access-server':`export async function currentPortalAssignments(){
  window.membershipReads++;
  if(window.mode==='outage')return {data:[],error:true};
  if(window.mode==='empty')return {data:[],error:null};
  return {data:[{portal:location.pathname.split('/')[2],role:location.pathname.endsWith('administration')?'administrative_staff':'promoter',
   approved:true,revoked_at:null}],error:null};
 }`,
 '@/lib/supabase/crew-server':`export async function createClient(){
  return {rpc(name){
   window.reads.push(name);
   if(name==='upt_promotion_is_blocked')return {abortSignal:async()=>({data:false,error:null})};
   if(name==='upt_my_promotion_assignment_summary')return {abortSignal:()=>({maybeSingle:async()=>({data:{not_started:2,in_progress:3},error:null})})};
   throw Error('unexpected RPC '+name);
  }};
 }`,
 '@/components/administration/administration-overview-dashboard':`export function AdministrationOverviewDashboard({locale,currentUserId,admin}){
  return <output data-test="overview">{locale}:{currentUserId}:{String(admin)}</output>;
 }`,
 '@/components/crew/sync-center':`export function SyncCenter(){return <output data-test="sync-ready">Fixture sync center</output>}`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-permitted-portal-reads',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:swaps[path],loader:'tsx',resolveDir:root}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Portal from './${target}'
  import Help from './${help}'
  import Sync from './${sync}'
  import {HelpDestinationAvailability} from '@/components/layout/help-destination-availability'
  const mount=createRoot(document.querySelector('#mount'))
  async function render(){
   const path=location.pathname;
   if(path==='/help')return <HelpDestinationAvailability.Provider value={{events:true,briefings:false,operations:false,settings:true}}>
    {await Help()}</HelpDestinationAvailability.Provider>;
   if(path.endsWith('/sync'))return <Sync/>;
   return Portal({params:Promise.resolve({portal:path.split('/')[2]})});
  }
  render().then(n=>mount.render(n)).catch(e=>{if(!e.path)throw e;mount.render(<output data-test="redirect">{e.path}</output>)})
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={nl:['Portaal niet beschikbaar','Geen toegang tot dit portaal','Administratief werkcentrum laden…'],
 en:['Portal unavailable','No access to this portal','Loading administration work center…'],
 fr:['Portail indisponible','Accès à ce portail refusé','Chargement du centre administratif…'],
 de:['Portal nicht verfügbar','Kein Zugang zu diesem Portal','Verwaltungsübersicht wird geladen…']}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async ([locale,[unavailable,denied,loading]])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    let mode
    const unexpected=[],errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===origin&&r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}">
      <meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script>
       window.mode=${JSON.stringify(mode)};window.membershipReads=0;window.reads=[];window.dashboardDelay=window.mode==='admin'?1500:0;
      </script><script src="/fixture.js"></script>`})
     unexpected.push(href);return r.abort()
    })
    async function check(path,state,expected){
     mode=state;await evidence?.start(page)
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     await expected()
     assert.equal(page.url(),origin+path)
     assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
     await evidence?.finish(page)
    }
    const redirect=path=>async()=>{const marker=page.locator('[data-test="redirect"]');await marker.waitFor({timeout:5000});assert.equal(await marker.textContent(),path)}
    await check('/portals/unknown','admin',redirect('404'))
    await check('/portals/administration','anonymous',redirect('/login'))
    await check('/portals/administration','blocked-admin',redirect('/portals'))
    await check('/portals/administration','outage',async()=>{
     await page.getByRole('heading',{name:unavailable,exact:true}).waitFor({timeout:5000})
     assert.equal(await page.evaluate(()=>window.membershipReads),1)
    })
    await check('/portals/administration','empty',async()=>{
     await page.getByRole('heading',{name:denied,exact:true}).waitFor({timeout:5000})
     assert.equal(await page.getByRole('link').first().getAttribute('href'),'/portals/roles')
    })
    for(const state of ['admin','assigned']){
     await check('/portals/administration',state,async()=>{
      if(state==='admin')await page.getByText(loading,{exact:true}).waitFor({timeout:5000})
      const content=page.locator('[data-test="overview"]');await content.waitFor({timeout:5000})
      assert.equal(await content.textContent(),locale+':fixture:'+String(state==='admin'))
      assert.equal(await page.locator('[data-qa-control="office-operations-open"]').count(),state==='admin'?1:0)
      assert.equal(await page.evaluate(()=>window.membershipReads),state==='admin'?0:1)
     })
    }
    await check('/portals/promotion','assigned',async()=>{
     await page.locator('header h1').waitFor({timeout:5000})
     assert.deepEqual(await page.getByRole('link').evaluateAll(elements=>elements.map(a=>a.getAttribute('href'))),
      ['/portals/promotion/tasks','/portals/promotion/chats'])
     assert.deepEqual(await page.evaluate(()=>window.reads),['upt_promotion_is_blocked','upt_my_promotion_assignment_summary'])
    })
    await check('/portals/promotion/sync','assigned',async()=>{
     await page.locator('[data-sync-center] [data-test="sync-ready"]').waitFor({timeout:5000})
    })
    await check('/help','assigned',async()=>{
     await page.getByRole('heading',{name:'Help & ondersteuning',exact:true}).waitFor({timeout:5000})
     assert.deepEqual(await page.getByRole('link').evaluateAll(elements=>elements.map(a=>a.getAttribute('href'))),['/events','/settings'])
    })
    console.log('PASS original portal fallback, loading, read-only Help and sync scope',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
