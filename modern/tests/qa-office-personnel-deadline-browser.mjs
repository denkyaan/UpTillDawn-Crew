import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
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
const labels={
 nl:['Linkerhand','Opnieuw proberen'],
 fr:['Bras gauche','Réessayer'],
 en:['Left hand','Try again'],
 de:['Linke Hand','Erneut versuchen'],
}
const colleague='Fictieve medewerker voor personeelslijst'
const path='/portals/administration/personnel'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[badge,retry]] of Object.entries(labels)){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
   let releaseBadge=()=>{}, observedBadge=()=>{}, observedDirectory=()=>{}, holdBadge=true, holdDirectory=false, directoryReads=0,writes=0
   const badgeAsked=new Promise(resolve=>{observedBadge=resolve})
   const directoryAsked=new Promise(resolve=>{observedDirectory=resolve})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/'))))writes++
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='upt_organization_leadership'){
      assert.equal(loc.searchParams.get('user_id'),'eq.'+actorId)
      if(holdBadge)await new Promise(resolve=>{releaseBadge=resolve;observedBadge()})
     }
     if(key==='upt_crew_directory'){
      directoryReads++
      if(holdDirectory){observedDirectory();return}
     }
     const json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
      key==='upt_is_admin'?false:key==='upt_can_manage_administration'?true:key==='upt_organization_leadership'?[{slot:'left_hand'}]:
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      key==='upt_crew_directory'?[{id:'4c1b6201-4044-478e-b90f-c1f4195ebfc0',full_name:colleague,profile_photo_url:null}]:
      key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
     const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
     return r.fulfill({status:200,json:result,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(11000)
    const heading=page.locator('main h1').filter({hasText:/ · (?:—|1)$/})
    const card=page.locator('article').getByText(colleague,{exact:true})
    const badgeText=page.getByText(badge,{exact:true})
    await page.goto(origin+path)
    await Promise.race([badgeAsked,page.waitForTimeout(6000).then(()=>{throw Error('Optional badge read not seen')})])
    await heading.waitFor({timeout:3600})
    assert.equal(await page.locator('html').getAttribute('lang'),locale)
    await card.waitFor({timeout:3600})
    assert.equal(await badgeText.count(),0)
    holdBadge=false
    releaseBadge()
    await badgeText.waitFor()
    holdDirectory=true
    await page.reload()
    await heading.waitFor()
    await Promise.race([directoryAsked,page.waitForTimeout(5000).then(()=>{throw Error('Directory read not seen')})])
    const alert=page.locator('main').getByRole('alert')
    const retryButton=alert.getByRole('button',{name:retry,exact:true})
    await retryButton.waitFor()
    assert.equal(await card.count(),0)
    assert.equal(page.url(),origin+path)
    holdDirectory=false
    const beforeRetry=directoryReads
    await (mobile?retryButton.tap():retryButton.click())
    await card.waitFor()
    assert.equal(directoryReads,beforeRetry+1)
    assert.equal(await alert.count(),0)
    assert.equal(page.url(),origin+path)
    assert.equal(writes,0)
    console.log('PASS optional badge does not gate the signed directory; pending read exposes one same-portal retry',locale,mobile?'mobile':'desktop')
   }finally{releaseBadge();await ctx.close()}
  }))
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
