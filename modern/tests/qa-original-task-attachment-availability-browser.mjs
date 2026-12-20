import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
const root=resolve(import.meta.dirname,'../..')
const url='http://127.0.0.1:39588/tasks?event=fictional-event'
const bundleUrl=new URL('/fixture.js',url).href
const target='app/(app)/tasks/manager-page.tsx'
const plan=browserEvidencePlan({root,fixture:'original-manager-task-attachment-recovery',bundleUrl,tracked:[target]})
const rows=[
 {id:'1',task_id:'fixture-task',storage_path:'task/fictional.png',mime_type:'image/png'},
 {id:'2',task_id:'fixture-task',storage_path:'task/fictional.webm',mime_type:'video/webm'},
]
const swaps={
 'next/navigation':`export function redirect(path){throw new Error('unexpected redirect '+path)}`,
 '@/lib/server-locale':`export async function requestUiLocale(){return document.documentElement.lang}`,
 '@/lib/actions/auth':`export async function getCurrentUser(){return {id:'fixture-actor',role:'admin'}}`,
 '@/lib/actions/uptilldawn':`export function createTask(){throw Error('no changes')};export function removeTaskAssignment(){throw Error('no changes')}`,
 '@/components/crew/task-create-form':`export function TaskCreateForm({children}){return <form>{children}</form>}`,
 '@/components/responsible/responsible-notification-focus':`export function ResponsibleNotificationFocus(){return null}`,
 '@/components/crew/task-controls':`export function TaskControls(){return <button type="button">Fixture task controls</button>}`,
 '@/components/auth/manager-only':`export function ManagerOnly({children}){return children}`,
 '@/components/auth/staff-availability':`export function StaffAvailability({children}){return children};export function StaffUnavailableMessage(){return null}`,
 '@/components/crew/assignment-scope-fields':`export function AssignmentScopeFields(){return null}`,
 '@/components/crew/operational-checklists':`export function OperationalChecklistPanel(){return null}`,
 '@/components/crew/inventory-panel':`export function InventoryPanel(){return null}`,
 '@/lib/supabase/crew-server':`
 export async function createClient(){
  const loads={events:[{id:'fictional-event',name:'Fixture event',start_at:'2020-01-01',end_at:'2040-01-01'}],
   shifts:[],event_members:[],event_availability:[],workplaces:[],upt_visible_operational_profiles:[],
   task_assignments:[{id:'fixture-assignment',user_id:'fixture-actor',status:'open',confirmed_at:null,
    tasks:{id:'fixture-task',title:'Fixture retained task',description:'Fixture confirmed instructions',event_id:'fictional-event'}}],
   work_attachments:${JSON.stringify(rows)}}
  const builder=table=>{
   if(!Object.hasOwn(loads,table))throw Error('unexpected read '+table)
   return {
    select(){return this},eq(){return this},neq(){return this},or(){return this},order(){return this},
    lte(){return this},gte(){return this},in(column,ids){if(table==='work_attachments'&&(column!=='task_id'||ids.join()!=='fixture-task'))throw Error('wrong media scope');return this},
    retry(flag){if(flag!==false)throw Error('unexpected retry');return this},
    abortSignal(signal){if(table==='work_attachments')signal.addEventListener('abort',()=>{window.readAborted=true},{once:true});return this},
    then(resolve,reject){
     if(table==='work_attachments'){
      window.mediaReads++
      if(window.mode==='stalled_list')return new Promise(()=>{}).then(resolve,reject)
      if(window.mode==='incomplete_list')return Promise.resolve({data:{},error:null}).then(resolve,reject)
     }
     return Promise.resolve({data:loads[table],error:null}).then(resolve,reject)
    },
   }
  }
  return {from:builder,rpc:builder,storage:{from(bucket){
   if(bucket!=='work-media')throw Error('wrong storage scope')
   return {createSignedUrls(paths,ttl){
    window.signedPaths.push({paths,ttl})
    if(window.mode==='stalled_photo')return new Promise(()=>{})
    if(window.mode==='incomplete_photo')return Promise.resolve({data:[null,{path:'task/fictional.png',signedUrl:'/fixture-photo.png',error:null}],error:null})
    return Promise.resolve({data:paths.map(path=>({path,signedUrl:path.endsWith('png')?'/fixture-photo.png':'/fixture-video.webm',error:null})),error:null})
   }}
  }}};
 }`,
}
const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-task-attachment-load',setup(p){
  p.onResolve({filter:/.*/},({path})=>Object.hasOwn(swaps,path)?{path,namespace:'synthetic'}:null)
  p.onLoad({filter:/.*/,namespace:'synthetic'},({path})=>({contents:swaps[path],loader:'tsx',resolveDir:root}))
 }}],stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import TaskPage from './${target}'
  TaskPage({searchParams:Promise.resolve({event:'fictional-event'})}).then(node=>createRoot(document.querySelector('#mount')).render(node)).catch(e=>{window.routeError=e.message})
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={nl:['Niet alle taakbijlagen konden worden geladen.','Opnieuw proberen'],fr:['Certaines pièces jointes de la tâche n’ont pas pu être chargées.','Réessayer'],en:['Some task attachments could not be loaded.','Try again'],de:['Einige Aufgabenanhänge konnten nicht geladen werden.','Erneut versuchen']}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async ([locale,[unavailable,retry]])=>{
  for(const mobile of [false,true])for(const mode of ['stalled_list','incomplete_list','stalled_photo','incomplete_photo']){
   if(process.env.UPT_TASK_ATTACHMENT_BEFORE==='1'&&(locale!=='nl'||mobile||mode!=='stalled_photo'))continue
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    await evidence?.start(page)
    const errors=[],unexpected=[]
    let visited=0
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
     const href=r.request().url(),loc=new URL(href)
     if(href===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(loc.origin===new URL(url).origin&&loc.pathname==='/favicon.ico')return r.fulfill({status:204})
     if(loc.origin===new URL(url).origin&&['/fixture-photo.png','/fixture-video.webm'].includes(loc.pathname))return r.fulfill({status:204})
     if(href===url&&r.request().method()==='GET')return r.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="${locale}"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="mount"></div><script>
      window.mode=${JSON.stringify(visited++===0?mode:'ready')};window.mediaReads=0;window.signedPaths=[];window.readAborted=false;
      const real=window.setTimeout.bind(window);
      window.setTimeout=(fn,ms,...a)=>real(fn,ms===3400||ms===2500?100:ms,...a);
     </script><script src="/fixture.js"></script>`})
     unexpected.push(href);return r.abort()
    })
    await page.goto(url)
    const heading=page.getByRole('heading',{name:'Fixture retained task',exact:true})
    if(process.env.UPT_TASK_ATTACHMENT_BEFORE==='1'){
     await page.waitForFunction(()=>window.signedPaths.length===1)
     await assert.rejects(heading.waitFor({timeout:400}))
     console.log('Reproduced original Tasks page hanging while media signing never completes')
     continue
    }
    await heading.waitFor({timeout:2200})
    assert.equal(await page.getByText('Fixture confirmed instructions',{exact:true}).count(),1)
    assert.equal(await page.getByRole('button',{name:'Fixture task controls',exact:true}).isEnabled(),true)
    assert.equal(await page.evaluate(()=>window.mediaReads),1)
    assert.equal(await page.evaluate(()=>window.readAborted),mode==='stalled_list')
    assert.equal(await page.evaluate(()=>window.signedPaths.length),mode.endsWith('list')?0:1)
    assert.equal(await page.locator('article img').count(),mode==='incomplete_photo'?1:0)
    await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
    await evidence?.finish(page)
    await evidence?.start(page)
    const link=page.getByRole('link',{name:retry,exact:true})
    if(mobile)await link.tap();else await link.click()
    await page.locator('article img').waitFor()
    assert.equal(await page.locator('article video').count(),1)
    assert.equal(await page.getByRole('alert').count(),0)
    assert.equal(page.url(),url)
    assert.equal(await page.evaluate(()=>window.routeError),undefined)
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[])
    await evidence?.finish(page)
    console.log('PASS original task attachments recover seamlessly',mode,locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
