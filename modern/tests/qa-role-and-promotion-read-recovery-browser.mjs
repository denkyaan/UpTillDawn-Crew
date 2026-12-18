import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
let origin
const database=process.env.UPT_UI_FIXTURE_DB_ORIGIN||'http://127.0.0.1:55321'
assert.ok(['http://127.0.0.1:55321','http://127.0.0.1:54321'].includes(database),'ISOLATED_UI_FIXTURE_DATABASE_ONLY')
if(database.endsWith(':54321'))assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='d4e22682-f91f-4d6e-85ea-677123ef9161', expires_at=Math.floor(Date.now()/1000)+3600
const actor={id,email:'head@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const root=process.env.QA_OFFICE_STATIC_ROOT||fileURLToPath(new URL('../dist',import.meta.url))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,'http://127.0.0.1')
 const file=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[file.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(root+file))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const {observedBrowserBundleEvidence}=await import('../tooling/chromium-source-evidence.mjs')
const {resolve}=await import('node:path')
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'role-promotion-read-recovery'})
const locales={
 nl:['Roltoewijzingen konden niet worden geladen.','Promotietaken konden niet worden geladen.','Opnieuw proberen','Geen promotietaken gevonden.','Verantwoordelijke'],
 fr:['Impossible de charger les rôles.','Impossible de charger les tâches.','Réessayer','Aucune tâche trouvée.','Responsable'],
 en:['Unable to load portal roles.','Promotion tasks could not be loaded.','Try again','No promotion tasks found.','Responsible lead'],
 de:['Portalrollen konnten nicht geladen werden.','Aufgaben konnten nicht geladen werden.','Erneut versuchen','Keine Aufgaben gefunden.','Verantwortliche Person'],
}
const paths={roles:'/portals/roles?page=1&userPage=1&q=Fixture',admin:'/admin/management/promotion-tasks?q=Fixture&scope=event&page=2',office:'/portals/administration/promotion-tasks?q=Fixture&scope=event&page=2'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,words] of Object.entries(locales))for(const mobile of [false,true])for(const kind of Object.keys(paths)){
  const [roleError,taskError,retry,empty,roleLabel]=words
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let stage='bad',reads=0,writes=0
   const admin=kind==='admin'
   const memberProfile=admin?{...profile,role:'admin',effective_role:'admin'}:profile
   const roles=[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-expose-headers':'content-range','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
   await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url()),method=r.request().method(),key=url.pathname.split('/').at(-1)
    if(url.origin===origin&&!url.pathname.startsWith('/api'))return r.continue()
    if(url.origin!==database){if(method==='POST')writes++;return r.fulfill({status:404,json:{}})}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(method==='POST'&&!url.pathname.includes('/rpc/'))writes++
    let json=key==='upt_current_session_context'?[memberProfile]:url.pathname==='/auth/v1/user'?actor:key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?roles:[]
    let count=null
    if(key==='portal_role_assignments'&&kind==='roles'){
     assert.equal(url.searchParams.get('user_id'),'eq.'+id)
     reads++
     json=stage==='bad'?null:[{id:eventId,user_id:id,portal:'events',role:'event_responsible',approved:true,revoked_at:null}]
     count=1
    }
    if(key==='tasks'&&kind!=='roles'&&url.searchParams.get('select')?.includes('promotion_only')){
     assert.equal(url.searchParams.get('title'),'ilike.%Fixture%')
     assert.equal(url.searchParams.get('event_id'),'not.is.null')
     reads++
     json=stage==='bad'?[{id:eventId,title:'Fixture invalid',event_id:eventId}]:stage==='empty'?[]:[
      {id:eventId,title:'Fixture promotion task',description:'Fixture instructions',event_id:eventId,workplace_id:null,created_at:'2034-01-03T14:00:00Z',updated_at:'2034-01-03T14:00:00Z',promotion_only:true},
     ]
    }
    if(key==='events'&&url.searchParams.get('select')==='id,name')json=[{id:eventId,name:'Fixture evening'}]
    if(key==='upt_visible_operational_profiles')json=[{id,full_name:'Fictieve beheerder'}]
    if(['upt_admin_promotion_task_members','event_members','task_assignments'].includes(key))count=0
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,...(count!==null?{'content-range':count?'0-0/'+count:'*/0'}:{})}})
   })
   const page=await ctx.newPage()
   await evidence?.start(page)
   await page.goto(origin+paths[kind],{waitUntil:'domcontentloaded'})
   const diagnostic=page.getByRole('alert').getByText(kind==='roles'?roleError:taskError,{exact:true})
   await diagnostic.waitFor()
   assert.equal(await page.getByText('Fixture invalid',{exact:true}).count(),0)
   assert.equal(await page.getByText(empty,{exact:true}).count(),0)
   stage='healthy'
   const link=page.getByRole('link',{name:retry,exact:true})
   await (mobile?link.tap():link.click())
   await page.getByText(kind==='roles'?roleLabel:'Fixture promotion task',{exact:true}).waitFor({timeout:8000}).catch(async error=>{console.error(page.url(),(await page.locator("main").allTextContents()).join(" ").slice(0,2000));throw error})
   await diagnostic.waitFor({state:'detached'})
   assert.equal(page.url(),origin+paths[kind])
   if(kind!=='roles'){
    stage='empty'
    await page.reload({waitUntil:'domcontentloaded'})
    await page.getByText(empty,{exact:true}).waitFor({timeout:8000})
   }else assert.equal(await page.locator('form').count(),0,'no role action for a staff account')
   assert.ok(reads>=2)
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS',kind,locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
