import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55414, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', caseId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const copies={
  nl:['Taken beheren','Dossiers zijn tijdelijk niet beschikbaar.','Je hebt geen toegang tot deze dossiers.','Opnieuw proberen'],
  fr:['Gérer les tâches','Les dossiers sont temporairement indisponibles.','Vous n’avez pas accès à ces dossiers.','Réessayer'],
  en:['Manage tasks','Cases are temporarily unavailable.','You do not have access to these cases.','Try again'],
  de:['Aufgaben verwalten','Die Vorgänge sind vorübergehend nicht verfügbar.','Du hast keinen Zugriff auf diese Vorgänge.','Erneut versuchen'],
 }
 const title='Fictief dossier, tijdelijke toegangstest'
 const originPath=origin+'/portals/administration/modules/tasks?case='+caseId+'&status=open'
 for(const [locale,[tasks,temporary,denial,retry]] of Object.entries(copies))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let stage='temporary', protectedReads=0,writes=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(method==='POST'&&(loc.pathname==='/api/migration/actions'||key==='admin_operational_obligations'))writes++
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(key==='upt_can_manage_administration'&&stage==='temporary')return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture role unavailable'},headers})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?true:key==='upt_can_manage_administration'?stage==='ready':
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if(key==='admin_operational_obligations'){
     protectedReads++
     assert.equal(stage,'ready')
     assert.equal(loc.searchParams.get('kind'),'eq.tasks')
     assert.equal(loc.searchParams.get('id'),'eq.'+caseId)
     json=[{id:caseId,title,details:'Only a signed fixture',due_at:'2034-01-19T13:00:00Z',status:'open',review_note:null,created_by:actorId,updated_at:'2026-01-01T10:00:00Z'}]
    }
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage()
   page.setDefaultTimeout(15000)
   await page.goto(originPath,{waitUntil:'domcontentloaded'})
   const queue=page.locator('#administration-work-queue'), button=page.getByRole('link',{name:tasks,exact:true})
   await queue.getByRole('alert').getByText(temporary,{exact:true}).waitFor()
   assert.equal(await queue.locator('form').count(),0)
   assert.equal(protectedReads,0)
   await (mobile?button.tap():button.click())
   await page.waitForURL(originPath+'#administration-work-queue')
   const retryLink=queue.getByRole('link',{name:retry,exact:true})
   stage='ready'
   await (mobile?retryLink.tap():retryLink.click())
   await queue.getByText(title,{exact:true}).waitFor()
   assert.equal(page.url().split('#')[0],originPath)
   assert.ok(await queue.locator('form').count()>0)
   assert.ok(protectedReads>0)
   stage='denied'
   const previousReads=protectedReads
   await page.reload()
   await queue.getByRole('alert').getByText(denial,{exact:true}).waitFor()
   assert.equal(await queue.locator('form').count(),0)
   assert.equal(await retryLink.count(),0)
   assert.equal(await queue.getByText(title,{exact:true}).count(),0)
   assert.equal(protectedReads,previousReads)
   assert.equal(writes,0)
   assert.equal(page.url().split('#')[0],originPath)
   console.log('PASS Office work queue anchor, retry, case scope, confirmed denial:',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
