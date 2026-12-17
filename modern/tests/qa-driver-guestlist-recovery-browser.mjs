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
const responsible={event_id:eventId,workplace_id:postId,user_id:actorId}
const work={id:postId,name:'Fixture Driver',event_id:eventId,sort_order:1,is_active:true,minimum_staff:1,target_staff:1,maximum_staff:3,
 default_shift_start:null,default_shift_end:null}
const shift={id:shiftId,event_id:eventId,workplace_id:postId,user_id:actorId,role_name:'Fixture shift',shift_kind:'event',status:'scheduled',
 response_status:'accepted',scheduled_start:'2034-01-02T10:00:00Z',scheduled_end:event.end_at}
const historicalShift={...shift,id:'635fed14-00f9-4add-ae55-000000000008',role_name:'Historical fixture shift',
 scheduled_start:'2023-07-01T10:00:00Z',scheduled_end:'2023-07-01T18:00:00Z'}
const candidateId='635fed14-00f9-4add-ae55-000000000009'
const knownRequest={id:'635fed14-00f9-4add-ae55-000000000004',type:'replacement',shift_id:historicalShift.id,requester_id:actorId,requester_name:'Verified shift request fixture',
 status:'pending',replacement_response:'pending',reason:'Fixture only',source_scheduled_start:historicalShift.scheduled_start,source_scheduled_end:historicalShift.scheduled_end,
 source_role_name:'Fixture shift',source_workplace_name:work.name,is_stale:false}
const artistId='635fed14-00f9-4add-ae55-000000000033'
const copy={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,retry] of Object.entries(copy))for(const mobile of [false,true]){
 const ctx=await browser.newContext({locale,timezoneId:mobile?'America/New_York':'Pacific/Honolulu',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  let stage='event_guestlist_entries',isAdmin=true,isResponsible=false,healthyResponsible=false,writes=0
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')))writes++
   if(loc.origin!==database)return r.fulfill({status:404,json:{}})
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Retry-After','retry-after':'0'}
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   if(key==='event_guestlist_entries'&&stage==='offline')
    return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
   if(key==='event_guestlist_entries'&&stage==='malformed')
    return r.fulfill({status:200,json:{unexpected:true},headers})
   const mode=isAdmin?'admin':isResponsible?'responsible_lead':'staff'
   let json=key==='upt_current_session_context'?[{...profile,role:mode,effective_role:mode}]:loc.pathname==='/auth/v1/user'?actor:
    key==='upt_is_admin'||key==='upt_can_manage_administration'?isAdmin:key==='upt_my_portal_assignments'?[{portal:'events',role:'event_staff',approved:true,revoked_at:null}]:
    key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
    key==='event_guestlist_entries'?[{id:artistId,event_id:eventId,name:'Fixture Artist'}]:key==='events'?[event]:key==='workplaces'?[work]:key==='shifts'?[shift,historicalShift]:
    key==='responsible_assignments'&&healthyResponsible?[responsible]:
    key==='upt_visible_operational_profiles'||key==='upt_responsible_event_members'?[{id:actorId,full_name:profile.full_name,role:mode}]:key==='upt_shift_change_requests'?[knownRequest]:
    key==='upt_shift_change_candidates'&&r.request().postDataJSON().p_shift===shiftId?[{user_id:candidateId,full_name:'Future cover fixture'}]:[]
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage();page.setDefaultTimeout(7500)
  const url=origin+'/workplaces?event='+eventId+'&workplace='+postId
  const officeUrl=origin+'/portals/administration/modules/workplaces'+new URL(url).search
  for(const [target,failure] of [[url,'offline'],[officeUrl,'malformed']]){
   stage=failure
   await page.goto(target,{waitUntil:'domcontentloaded'})
   const driverForm=page.locator('details').filter({has:page.locator('select[name="guestlist_entry_id"]')}).first()
   await driverForm.waitFor()
   await driverForm.locator('summary').click()
   const artist=driverForm.locator('select[name="guestlist_entry_id"]')
   const status=driverForm.locator('[data-driver-artist-list-unavailable]')
   assert.equal(await status.getByRole('status').count(),1,'An inaccessible guest list must not be presented as a confirmed empty list')
   assert.equal(await status.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
   assert.equal(await artist.isDisabled(),true)
   assert.equal(await driverForm.locator('input[name="passenger_name"]').isEditable(),true)
   const recovery=status.getByRole('link',{name:retry,exact:true})
   stage=''
   await recovery.click()
   await driverForm.waitFor()
   await driverForm.locator('summary').click()
   await artist.selectOption(artistId)
   assert.equal(await driverForm.locator('input[name="passenger_name"]').inputValue(),'Fixture Artist')
   assert.equal(await status.count(),0)
   assert.equal(page.url(),target)
   assert.equal(writes,0)
   console.log('PASS Driver artist options recover without redirect',locale,mobile?'mobile':'desktop',new URL(target).pathname)
  }
 }finally{await ctx.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
