import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {megaMakerResponse} from '../src/api/native-mega-maker-actions.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_MAKER_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 try{
  const file=await readFile(join(dist,asset))
  res.setHeader('content-type',asset.endsWith('.html')?'text/html':asset.endsWith('.js')?'application/javascript':asset.endsWith('.css')?'text/css':'application/octet-stream')
  res.end(file)
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const id='41c1d478-d738-4648-8824-f9ccf21ca701',eventId='41c1d478-d738-4648-8824-f9ccf21ca702',caseId='41c1d478-d738-4648-8824-f9ccf21ca703'
const signed={id,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600
const sess={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at:exp,expires_in:3600,user:signed}
const copies={
 nl:['Makerrechten konden niet worden gecontroleerd.','Opnieuw controleren','Kies je modus'],
 fr:['Impossible de vérifier les droits de créateur.','Vérifier à nouveau','Choisissez votre mode'],
 en:['Could not verify maker access.','Check again','Choose your mode'],
 de:['Die Maker-Berechtigung konnte nicht geprüft werden.','Erneut prüfen','Wähle deinen Modus'],
}
const formRecovery={
 nl:'Het gekozen portaal kon niet worden geopend. Probeer opnieuw.',
 fr:'Impossible d’ouvrir le portail sélectionné. Réessayez.',
 en:'Could not open the selected portal. Try again.',
 de:'Das gewählte Portal konnte nicht geöffnet werden. Versuche es erneut.',
}
const normalAction='lib/actions/auth.ts#enterNormalAppFromMakerSession'
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin,fixture:'maker-chooser-scoped-retry'})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[unavailable,retry,heading]] of Object.entries(copies))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(sess),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let owner='failed',ownerReads=0,writes=0,modeRequests=0
   const profile={id,role:'admin',effective_role:'admin',full_name:'Fictieve maker',approved:true,account_blocked:false,is_owner:true,verified_email:signed.email}
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&method==='POST'){
     modeRequests++
     const incoming=r.request()
     const db={
      auth:{getUser:async()=>({data:{user:signed},error:null})},
      rpc(name){
       if(name==='upt_current_session_context')return {data:[profile],error:null}
       if(name==='upt_current_is_owner')return {data:null,error:{message:'PRIVATE diagnostic'}}
       writes++;return {data:null,error:{message:'The test must not write'}}
      }
     }
     const response=await megaMakerResponse(new Request(loc,{method,headers:await incoming.allHeaders(),body:incoming.postDataBuffer()}),db,normalAction)
     assert.equal(response.headers.has('set-cookie'),false)
     return r.fulfill({status:response.status,body:await response.text(),headers:{'content-type':'application/json'}})
    }
    if(loc.origin!==database){if(method!=='GET')writes++;return r.fulfill({status:404,json:{},headers})}
    if(key==='upt_current_is_owner'){
     ownerReads++
     if(owner==='failed')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
     return r.fulfill({json:owner==='confirmed',headers})
    }
    if(loc.pathname==='/auth/v1/user')return r.fulfill({json:signed,headers})
    if(key==='upt_current_session_context')return r.fulfill({json:[profile],headers})
    if(['upt_chat_unread_total','upt_notification_badge_count'].includes(key))return r.fulfill({json:0,headers})
    if(method!=='GET'&&!['upt_my_portal_assignments','upt_current_profile_completion','upt_is_approved','upt_is_admin'].includes(key))writes++
    return r.fulfill({json:[],headers})
   })
   const p=await ctx.newPage();p.setDefaultTimeout(7500)
   const target=origin+'/maker-mode?portal=administration'
   await evidence?.start(p)
   await p.goto(target,{waitUntil:'domcontentloaded'})
   await p.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
   assert.equal(p.url(),target)
   assert.equal(await p.locator('main form').count(),0)
   assert.equal(ownerReads,1)
   const retryLink=p.getByRole('link',{name:retry,exact:true})
   assert.equal(await retryLink.getAttribute('href'),'/maker-mode?portal=administration')
   owner='confirmed'
   await (mobile?retryLink.tap():retryLink.click())
   await p.getByRole('heading',{name:heading,exact:true}).waitFor()
   assert.equal(p.url(),target)
   assert.equal(await p.locator('input[name="portal"]').getAttribute('value'),'administration')
   assert.equal(ownerReads,2)
   const normal=p.locator('main form').filter({has:p.locator('input[name="portal"]')}).getByRole('button')
   await (mobile?normal.tap():normal.click())
   await p.waitForURL(target+'&error=role-mode')
   await p.getByRole('alert').getByText(formRecovery[locale],{exact:true}).waitFor()
   assert.equal(await p.locator('input[name="portal"]').getAttribute('value'),'administration')
   assert.equal(modeRequests,1)
   assert.equal(writes,0)
   assert.equal(await p.getByText('PRIVATE diagnostic').count(),0)
   await evidence?.finish(p)
   owner='denied'
   await p.goto(target,{waitUntil:'domcontentloaded'})
   await p.waitForURL(origin+'/unauthorized')
   assert.equal(await p.locator('main form').count(),0)
   assert.equal(ownerReads,4)
   assert.equal(writes,0)
   console.log('PASS Maker chooser retains scope on failed view and action permissions',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser.close();await new Promise(r=>server.close(r))}
