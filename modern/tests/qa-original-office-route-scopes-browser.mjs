import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const office='/portals/administration',event='fixture-event'
const invoice='/admin/management/finance/billing',platform='/admin/platform'
const inventory=office+'/modules/inventory',notifications=office+'/modules/notifications'
const guestlist=office+'/modules/guestlist',contacts=office+'/contacts'
const eventCommand=office+'/modules/events/'+event+'/command'
const files=[invoice,platform,inventory,notifications,guestlist,contacts,office,eventCommand]
 .map(route=>'app/(app)'+route.replace('/'+event+'/','/[id]/')+'/page.tsx')
const origin='http://127.0.0.1:39592',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'original-office-admin-static-route-scopes',bundleUrl,tracked:files})
const swaps={
 'next/link':'export default function Link(props){return <a {...props}/>}',
 'next/navigation':`export function redirect(path){throw Object.assign(new Error('redirect'),{path})}`,
 '@/lib/server-locale':'export async function requestUiLocale(){return document.documentElement.lang}',
 '@/lib/actions/auth':`export async function getCurrentUser(){
  if(window.mode==='anonymous')return null;
  return {role:'admin',realIsAdmin:window.mode!=='denied',isAdmin:true,approved:window.mode!=='denied',account_blocked:false};
 }`,
 '@/lib/administration/access':`export async function administrationAccess(){
  const status=({anonymous:401,denied:403,outage:503})[window.mode];
  if(status)return {ok:false,status};
  return {ok:true,user:{realIsAdmin:window.mode!=='read_only'},db:{from(table){
   window.reads.push(table);
   return {select(){return this},order(){return this},abortSignal(){return this},
    then(resolve,reject){return Promise.resolve(window.mode==='stock_outage'&&table==='workplace_catalog_items'
     ?{error:{code:'FIXTURE'},data:null}:{data:[{id:table, name:table}],error:null}).then(resolve,reject)}
   }
  }}};
 }`,
 '@/components/administration/administration-unavailable':`export function AdministrationUnavailable({locale}){return <output data-test="outage">{locale}</output>}`,
 '@/components/administration/billing-profile':`export default async function BillingProfile({adminTool,failed}){
  return <output data-test="billing">{String(adminTool)}:{String(failed)}</output>
 }`,
 '@/components/admin/platform-workspace':`export function PlatformWorkspace({assetsPage}){
  return <output data-test="assets">{assetsPage}</output>
 }`,
 '../[slug]/page':`export default async function Module({params,searchParams}){
  const {slug}=await params; const {event,page}=await searchParams;
  return <output data-test="module">{slug}:{event}:{page}</output>
 }`,
 '@/components/crew/workplace-catalog-inventory':`export function CatalogReadRetry({description}){return <output data-test="stock-error">{description}</output>}
 export function WorkplaceCatalogInventory({locale,workplaces,items}){return <output data-test="stock">{locale}:{workplaces[0].id}:{items[0].id}</output>}`,
 '@/app/(app)/notifications/page':`import {use} from 'react';export default function Notifications({searchParams}){
  const {scope,page,view}=use(searchParams); return <output data-test="notification">{scope}:{page}:{view}</output>
 }`,
 '@/app/(app)/guestlist/page':`export default async function Guestlist({searchParams}){
  const {event,workplace,user,focus}=await searchParams;return <output data-test="guestlist">{event}:{workplace}:{user}:{focus}</output>
 }`,
 '@/components/administration/office-admin-operation':`import {useMemo,use} from 'react';export function OfficeAdminOperation({render,back}){
  const result=useMemo(render,[render]);return <section data-back={back}>{use(result)}</section>
 }`,
 '../[portal]/page':`export default async function Portal({params}){return <output data-test="portal">{(await params).portal}</output>}`,
 '@/app/(app)/admin/page':`export default async function Admin({searchParams}){const values=await searchParams;return <output data-test="operations">{JSON.stringify(values)}</output>}`,
 '@/components/events/event-command':`import {use} from 'react';export function EventCommand({params,workspace}){
  return <output data-test="command">{workspace}:{use(params).id}</output>
 }`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-route-contract',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:swaps[path],loader:'tsx',resolveDir:root}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:[
  'import {createRoot} from "react-dom/client"',
  'import {Suspense} from "react"',
  ...files.map((f,i)=>'import Route'+i+' from "./'+f+'"'),
  "const parts="+JSON.stringify([invoice,platform,inventory,notifications,guestlist,contacts,office,eventCommand]),
  "const routes=["+files.map((_,i)=>'Route'+i).join(',')+"]",
  "const current=routes[parts.indexOf(location.pathname)]",
  "const initial={params:Promise.resolve({id:'"+event+"'}),searchParams:Promise.resolve(Object.fromEntries(new URLSearchParams(location.search)))}",
  "const mount=createRoot(document.querySelector('#mount'))",
  "Promise.resolve().then(()=>current(initial)).then(node=>mount.render(<Suspense>{node}</Suspense>)).catch(e=>{if(!e.path)throw e;mount.render(<output data-test='redirect'>{e.path}</output>)})",
 ].join('\n')},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const signals=[
 [invoice+'?billing=error','ready','billing','true:true'],
 [invoice,'ready','billing','true:false'],
 [invoice,'anonymous','redirect','/login'],
 [invoice,'denied','redirect','/unauthorized'],
 [platform+'?assetsPage=3','ready','assets','3'],
 [inventory+'?event='+event+'&page=4','ready','module','inventory:'+event+':4'],
 [inventory+'?scope=standard','outage','outage','@locale'],
 [inventory+'?scope=standard','anonymous','redirect','/login/administration'],
 [inventory+'?scope=standard','denied','redirect','/portals'],
 [inventory+'?scope=standard','ready','stock','@locale:workplace_catalog:workplace_catalog_items'],
 [inventory+'?scope=standard','stock_outage','stock-error',null],
 [inventory+'?scope=standard','read_only','text',null],
 [notifications+'?page=2&view=unread','ready','notification','administration:2:unread'],
 [notifications,'outage','outage','@locale'],
 [notifications,'anonymous','redirect','/login/administration'],
 [notifications,'denied','redirect','/portals'],
 [guestlist+'?event='+event+'&workplace=w&user=u&focus=f','ready','guestlist',event+':w:u:f'],
 [contacts,'ready','redirect',office+'/counterparties'],
 [office,'ready','portal','administration'],
 [eventCommand,'ready','command','administration:'+event],
]
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(['nl','fr','en','de'].map(async locale=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   let mode
   try{
    const errors=[],unexpected=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===origin&&r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script>
       window.mode=${JSON.stringify(mode)};window.reads=[];
      </script><script src="/fixture.js"></script>`})
     unexpected.push(href);return r.abort()
    })
    for(const [path,state,signal,value] of signals){
     mode=state
     await evidence?.start(page)
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     const control=signal==='text'?page.locator('main > p'):page.locator('output[data-test="'+signal+'"]')
     await control.waitFor({timeout:4500})
     if(value)assert.equal(await control.textContent(),value.replace('@locale',locale))
     else assert.ok((await control.textContent()).trim())
     const scopedStock=path===inventory+'?scope=standard'&&['ready','stock_outage'].includes(mode)
     assert.deepEqual(await page.evaluate(()=>window.reads),scopedStock?['workplace_catalog','workplace_catalog_items']:[])
     assert.equal(page.url(),origin+path)
     assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
     await evidence?.finish(page)
    }
    console.log('PASS original route scopes',locale,mobile?'mobile':'desktop',signals.length)
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
