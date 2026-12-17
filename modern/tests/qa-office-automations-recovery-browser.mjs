import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {adminAdministrationHref} from '../../lib/admin-administration-navigation.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(resolve(root,'.'+asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const failedRunLabel={nl:'Mislukt',fr:'Échec',en:'Failed',de:'Fehlgeschlagen'}
const failedRunId='77aa86bc-306a-4f69-be21-2fcff741642e'
const markers={
 nl:['Op te volgen taken','Automatische deadlineopvolging','Opnieuw proberen','3 meldingen'],
 fr:['Tâches à suivre','Suivi automatique des échéances','Réessayer','3 notifications'],
 en:['Tasks to follow up','Automatic deadline tracking','Try again','3 notifications'],
 de:['Nachzuverfolgende Aufgaben','Automatische Fristüberwachung','Erneut versuchen','3 Meldungen'],
}
let browser
try{
 const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='all'?observedBrowserBundleEvidence({
  root:fileURLToPath(new URL('../..',import.meta.url)),dist:root,origin,fixture:'office-automations-recovery',
 }):null
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[taskTitle,historyTitle,retry,runLabel]] of Object.entries(markers))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let hold='',reads=0,writes=0,fault='timeout'
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/'))))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key===hold){
     reads++
     if(fault==='timeout')return
     return r.fulfill({status:200,json:fault==='null'?null:fault==='empty'?[]:[null],headers})
    }
    const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:key==='tasks'?[{id:eventId,title:'Fictional automation task',status:'open'}]:
     key==='admin_automation_runs'?[{id:eventId,completed_at:'2026-12-01T10:00:00Z',delivered:3,error_code:null},{id:failedRunId,completed_at:'2026-12-01T09:00:00Z',delivered:0,error_code:'54000'}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    return r.fulfill({status:200,json,headers:{...headers,'content-range':'*/0'}})
   })
   for(const path of [adminAdministrationHref('admin-automations'),'/portals/administration/modules/automations'])for(const stage of ['admin_automation_runs','tasks'])for(const kind of (process.env.UPT_AUTOMATIONS_NULL_ONLY==='1'?['null']:['timeout','null','malformed','empty'])){
    const page=await context.newPage()
    try{
     await evidence?.start(page)
     hold=stage;reads=0;fault=kind
     const url=origin+path
     await page.addInitScript(()=>{const native=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>native(fn,ms===4200?600:ms,...a)})
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const task=page.getByText('Fictional automation task',{exact:true})
     const history=page.getByText(runLabel,{exact:true})
     const runHeld=stage==='admin_automation_runs'
     const failed=page.getByRole('heading',{name:runHeld?historyTitle:taskTitle,exact:true}).locator('xpath=ancestor::section[1]')
     if(kind==='empty'){
      await failed.getByText(runHeld?{nl:'Nog geen uitvoeringen geregistreerd.',fr:'Aucune exécution enregistrée.',en:'No runs recorded yet.',de:'Noch keine Ausführungen erfasst.'}[locale]:{nl:'Geen taken gevonden.',fr:'Aucune tâche.',en:'No tasks found.',de:'Keine Aufgaben gefunden.'}[locale],{exact:true}).waitFor()
      assert.equal(await failed.getByRole('alert').count(),0)
     }else await failed.getByRole('alert').waitFor({timeout:12000})
     await (runHeld?task:history).waitFor()
     assert.ok(reads>0)
     assert.equal(await (runHeld?history:task).count(),0)
     hold=''
     if(kind==='empty')await page.reload({waitUntil:'domcontentloaded'})
     else await failed.getByRole('link',{name:retry,exact:true})[mobile?'tap':'click']()
     await task.waitFor()
     await history.waitFor()
     await page.getByText(failedRunLabel[locale],{exact:true}).waitFor()
     assert.equal(page.url(),url)
     assert.equal(writes,0)
     await evidence?.finish(page)
     console.log('PASS automation overview isolates read failures and retries in the same portal',kind,stage,path,locale,mobile)
    }finally{await page.close()}
   }
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();server.close()}
