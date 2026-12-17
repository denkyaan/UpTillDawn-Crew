import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const eventId='635fed14-00f9-4add-ae55-000000000001',postId='635fed14-00f9-4add-ae55-000000000002',shiftId='635fed14-00f9-4add-ae55-000000000003'
const event={id:eventId,name:'Fictief evenement',start_at:'2026-12-01T10:00:00Z',end_at:'2034-01-02T18:00:00Z'}
const work={id:postId,name:'Fixture Driver',event_id:eventId,sort_order:1,is_active:true,minimum_staff:1,target_staff:1,maximum_staff:3,
 default_shift_start:null,default_shift_end:null}
const shift={id:shiftId,event_id:eventId,workplace_id:postId,user_id:actorId,role_name:'Fixture shift',shift_kind:'event',status:'scheduled',
 response_status:'accepted',scheduled_start:'2034-01-02T10:00:00Z',scheduled_end:event.end_at}
const candidateId='635fed14-00f9-4add-ae55-000000000009'
const artistId='635fed14-00f9-4add-ae55-000000000033'
const copy={nl:'Beschikbaarheid opnieuw laden',fr:'Recharger les disponibilités',en:'Reload availability',de:'Verfügbarkeit neu laden'}
const catalogCopy={nl:'Standaardwerkposten opnieuw laden',fr:'Recharger les postes standard',en:'Reload standard stations',de:'Standardarbeitsplätze neu laden'}
const section=process.env.QA_WORKPLACE_READ_CASES||'all'
assert.ok(['all','inactive','roster'].includes(section))
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,retry] of Object.entries(copy))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,timezoneId:mobile?'America/New_York':'Pacific/Honolulu',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  let stage='malformed',catalogStage='empty',inactiveStage='empty',rosterStage='healthy',writes=0,availabilityReads=0,catalogReads=0,inactiveReads=0,rosterReads=0
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')))writes++
   if(loc.origin!==database)return r.fulfill({status:404,json:{}})
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Retry-After','retry-after':'0'}
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   if(key==='upt_visible_operational_profiles'){
    rosterReads++
    if(rosterStage==='malformed')return r.fulfill({status:200,json:[null],headers})
    if(rosterStage==='offline')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
   }
   if(key==='workplaces'&&loc.searchParams.get('is_active')==='eq.false'){
    inactiveReads++
    if(inactiveStage==='malformed')return r.fulfill({status:200,json:[null],headers})
    if(inactiveStage==='partial')return r.fulfill({status:200,json:[{...work,name:'Fixture inactive workplace',id:'635fed14-00f9-4add-ae55-000000000022',is_active:false}],headers})
    if(inactiveStage==='empty')return r.fulfill({status:200,json:[],headers})
    return r.fulfill({status:200,json:[{...work,name:'Fixture inactive workplace',id:'635fed14-00f9-4add-ae55-000000000022',description:null,is_active:false}],headers})
   }
   if(key==='workplace_catalog'){
    catalogReads++
    if(catalogStage==='malformed')return r.fulfill({status:200,json:{unexpected:true},headers})
    if(catalogStage==='offline')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
    if(catalogStage==='empty')return r.fulfill({status:200,json:[],headers})
    return r.fulfill({status:200,json:[{id:'635fed14-00f9-4add-ae55-000000000075',name:'Fixture catalogue item'}],headers})
   }
   if(key==='event_availability'){
    availabilityReads++
    if(stage==='stalled')return // Deliberately leave this read open until the route timeout aborts it.
    if(stage==='offline')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
    if(stage==='malformed')return r.fulfill({status:200,json:{unexpected:true},headers})
    if(stage==='wrong-row')return r.fulfill({status:200,json:[{event_id:eventId,user_id:candidateId,response:'can',setup_available:'true',breakdown_available:null}],headers})
    if(stage==='empty')return r.fulfill({status:200,json:[],headers})
    return r.fulfill({status:200,json:[{event_id:eventId,user_id:candidateId,response:'can',setup_available:null,breakdown_available:null}],headers})
   }
   let json=key==='upt_current_session_context'?[{...profile,role:'admin',effective_role:'admin'}]:loc.pathname==='/auth/v1/user'?actor:
    key==='upt_is_admin'||key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?[{portal:'events',role:'event_staff',approved:true,revoked_at:null}]:
    key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
    key==='event_guestlist_entries'?[{id:artistId,event_id:eventId,name:'Fixture Artist'}]:key==='events'?[event]:key==='workplaces'?[work]:key==='shifts'?[shift]:
    key==='upt_visible_operational_profiles'?[{id:actorId,full_name:profile.full_name,role:'admin'},{id:candidateId,full_name:'Fixture available crew',role:'staff'}]:[]
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage();page.setDefaultTimeout(15000)
  const url=origin+'/workplaces?event='+eventId+'&workplace='+postId
  const officeUrl=origin+'/portals/administration/modules/workplaces'+new URL(url).search
  const cases=[[url,'offline'],[officeUrl,'malformed'],[url,'wrong-row'],[officeUrl,'empty']]
  if(locale==='nl'&&!mobile)cases.push([officeUrl,'stalled'])
  if(section==='all')for(const [target,failure] of cases){
   const before=availabilityReads
   stage=failure
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const driverForm=page.locator('details').filter({has:page.locator('select[name="guestlist_entry_id"]')}).first()
   await driverForm.waitFor()
   const status=page.locator('[data-planning-availability-unavailable]')
   assert.equal(await status.count(),failure==='empty'?0:1,'Unknown availability differs from a confirmed empty list')
   await page.getByText(profile.full_name,{exact:true}).first().waitFor()
   assert.equal(await page.locator('form select[name="user_id"]:has(option[value="'+candidateId+'"])').count(),0)
   assert.equal(await availabilityReads,before+1)
   if(failure!=='empty'){
    assert.equal(await status.getByRole('status').count(),1)
    assert.equal(await status.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
    stage='healthy'
    await status.getByRole('link',{name:retry,exact:true}).click()
    await driverForm.waitFor()
    await page.locator('select[name="user_id"] option[value="'+candidateId+'"]').first().waitFor({state:'attached'})
    assert.equal(await status.count(),0)
    assert.equal(await availabilityReads,before+2)
   }
   assert.equal(page.url(),target)
   assert.equal(writes,0)
   console.log('PASS confirmed shift survives availability read',failure,locale,mobile?'mobile':'desktop',new URL(target).pathname)
  }
  stage='healthy'
  if(section==='all')for(const [target,failure] of [[url,'malformed'],[officeUrl,'offline']]){
   const before=catalogReads
   catalogStage=failure
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const driverForm=page.locator('details').filter({has:page.locator('select[name="guestlist_entry_id"]')}).first()
   await driverForm.waitFor()
   const notice=page.locator('[data-workplace-catalog-unavailable]')
   assert.equal(await notice.getByRole('status').count(),1)
   assert.equal(await notice.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
   assert.equal(await catalogReads,before+1)
   catalogStage='healthy'
   await notice.getByRole('link',{name:catalogCopy[locale],exact:true}).click()
   await page.getByText('Fixture catalogue item',{exact:true}).waitFor()
   await driverForm.waitFor()
   assert.equal(await notice.count(),0)
   assert.equal(await catalogReads,before+2)
   assert.equal(page.url(),target)
   assert.equal(writes,0)
   console.log('PASS confirmed shift survives catalog read',failure,locale,mobile?'mobile':'desktop',new URL(target).pathname)
  }
  if(section!=='roster')for(const [target,failure] of [[url,'malformed'],[officeUrl,'partial']]){
   const before=inactiveReads
   inactiveStage=failure
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const driverForm=page.locator('details').filter({has:page.locator('select[name="guestlist_entry_id"]')}).first()
   await driverForm.waitFor()
   const notice=page.locator('[data-workplace-maintenance-failure]')
   await notice.getByRole('status').waitFor()
   assert.equal(await page.locator('[data-inactive-workplace]').count(),0)
   assert.equal(await inactiveReads,before+1)
   inactiveStage='healthy'
   await notice.getByRole('link').click()
   await page.locator('[data-inactive-workplace]').getByText('Fixture inactive workplace',{exact:true}).waitFor()
   await driverForm.waitFor()
   assert.equal(await notice.count(),0)
   assert.equal(await inactiveReads,before+2)
   assert.equal(page.url(),target)
   assert.equal(writes,0)
   console.log('PASS confirmed shift survives inactive read',failure,locale,mobile?'mobile':'desktop',new URL(target).pathname)
  }
  if(section!=='inactive')for(const [target,failure] of [[url,'malformed'],[officeUrl,'offline']]){
   const before=rosterReads
   rosterStage=failure
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const driverForm=page.locator('details').filter({has:page.locator('select[name="guestlist_entry_id"]')}).first()
   const notice=page.locator('[data-workplace-staffing-load-failure]')
   await notice.getByRole('status').waitFor()
   const shift=page.locator('article').filter({has:page.getByText('Fixture shift',{exact:false})}).last()
   await shift.waitFor()
   assert.equal(await driverForm.count(),0)
   assert.equal(await shift.locator('input[name="role_name"]').count(),0)
   assert.equal(await rosterReads,before+1)
   rosterStage='healthy'
   await notice.getByRole('link').click()
   await driverForm.waitFor()
   assert.equal(await notice.count(),0)
   assert.equal(await rosterReads,before+2)
   assert.equal(page.url(),target)
   assert.equal(writes,0)
   console.log('PASS confirmed shift survives roster read',failure,locale,mobile?'mobile':'desktop',new URL(target).pathname)
  }
 }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
