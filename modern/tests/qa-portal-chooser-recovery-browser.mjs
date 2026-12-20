import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_CHOOSER_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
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
const id='41c1d478-d738-4648-8824-f9ccf21ca701'
const signed={id,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),exp=Math.floor(Date.now()/1000)+3600
const sess={access_token:encode({alg:'HS256'})+'.'+encode({sub:id,exp,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at:exp,expires_in:3600,user:signed}
const copies={
 nl:['Portaalrechten konden niet worden opgehaald.','Opnieuw proberen','Mijn portalen'],
 fr:['Impossible de charger les autorisations.','Réessayer','Mes portails'],
 en:['Portal permissions could not be loaded.','Try again','My portals'],
 de:['Portalberechtigungen konnten nicht geladen werden.','Erneut versuchen','Meine Portale'],
}
const preferenceOnly=process.env.UPT_PORTAL_PREFERENCE_ONLY==='1'
const preferenceBefore=process.env.UPT_PORTAL_PREFERENCE_BEFORE==='1'
const lastUsed={nl:'Laatst gebruikt',fr:'Utilisé récemment',en:'Last used',de:'Zuletzt verwendet'}
const evidence=observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist,origin,fixture:'portal-chooser-scoped-retry'})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[alert,retry,heading]] of Object.entries(copies))for(const mobile of [false,true]){
  if(preferenceBefore&&(locale!=='nl'||mobile))continue
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(sess),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let failed=!preferenceOnly,reads=0,unexpected=0,preference='events',preferenceReads=0
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&r.request().postDataJSON()?.id==='portal-preference'){
     preferenceReads++
     if(preference==='stall')return
     if(preference==='reject')return r.fulfill({status:503,json:{error:'PRIVATE preference diagnostic'},headers})
     return r.fulfill({json:{value:preference==='invalid'?null:{lastPortal:preference}}})
    }
    if(loc.origin!==database){if(method!=='GET')unexpected++;return r.fulfill({status:404,json:{},headers})}
    if(key==='upt_my_portal_assignments'){
     reads++
     if(failed)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
     return r.fulfill({json:[{portal:'promotion',role:'promoter',approved:true,revoked_at:null},{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],headers})
    }
    const profile={id,role:'staff',effective_role:'staff',full_name:'Fictieve medewerker',approved:true,account_blocked:false,is_owner:false,verified_email:signed.email}
    if(loc.pathname==='/auth/v1/user')return r.fulfill({json:signed,headers})
    if(key==='upt_current_session_context')return r.fulfill({json:[profile],headers})
    if(['upt_chat_unread_total','upt_notification_badge_count'].includes(key))return r.fulfill({json:0,headers})
    if(key==='upt_current_profile_completion')return r.fulfill({json:[{required:false,completed:true}],headers})
    if(['upt_is_approved','upt_is_admin'].includes(key))return r.fulfill({json:key==='upt_is_approved',headers})
    if(['PUT','PATCH','DELETE'].includes(method)||(method==='POST'&&!loc.pathname.includes('/rpc/')))unexpected++
    return r.fulfill({json:[],headers})
   })
   const p=await ctx.newPage();p.setDefaultTimeout(7500)
   const target=origin+'/portals'
   const nav=p.getByRole('navigation',{name:heading,exact:true})
   if(preferenceOnly){
    for(const mode of preferenceBefore?['stall']:['stall','reject','invalid','promotion']){
     preference=mode
     const before=preferenceReads
     await evidence?.start(p)
     await p.goto(target,{waitUntil:'domcontentloaded'})
     const events=nav.locator('a[href="/portals/switch/events"]')
     if(preferenceBefore){
      await assert.rejects(events.waitFor({timeout:3800}),/Timeout/)
      assert.equal(preferenceReads,before+1)
      console.log('REPRO optional preference read holds back the portal chooser')
      break
     }
     await events.waitFor({timeout:4300})
     for(const portal of ['promotion','administration'])await nav.locator('a[href="/portals/switch/'+portal+'"]').waitFor()
     const badges=nav.getByText(lastUsed[locale],{exact:true})
     assert.equal(await badges.count(),mode==='promotion'?1:0)
     if(mode==='promotion')await nav.locator('a[href="/portals/switch/promotion"]').getByText(lastUsed[locale],{exact:true}).waitFor()
     assert.equal(preferenceReads,before+1)
     assert.equal(p.url(),target)
     assert.equal(unexpected,0)
     assert.doesNotMatch(await p.locator('main').last().innerText(),/PRIVATE preference diagnostic/)
     await evidence?.finish(p)
     console.log('PASS portal chooser keeps approved choices with optional preference',mode,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   await evidence?.start(p)
   await p.goto(target,{waitUntil:'domcontentloaded'})
   await nav.locator('a[href="/portals/switch/events"]').waitFor()
   await p.getByRole('alert').getByText(alert,{exact:false}).waitFor()
   assert.equal(await nav.locator('a[href="/portals/switch/administration"],a[href="/portals/switch/promotion"]').count(),0)
   const retryLink=p.getByRole('link',{name:retry,exact:true})
   assert.equal(await retryLink.getAttribute('href'),'/portals')
   const previousReads=reads
   failed=false
   await (mobile?retryLink.tap():retryLink.click())
   for(const portal of ['events','promotion','administration'])await nav.locator('a[href="/portals/switch/'+portal+'"]').waitFor()
   assert.equal(await p.getByRole('link',{name:retry,exact:true}).count(),0)
   assert.ok(reads>previousReads)
   assert.equal(p.url(),target)
   assert.equal(unexpected,0)
   await evidence?.finish(p)
   console.log('PASS signed portal chooser retries without switching portal',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser.close();await new Promise(r=>server.close(r))}
