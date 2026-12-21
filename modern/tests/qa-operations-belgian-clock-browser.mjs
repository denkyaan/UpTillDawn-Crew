import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', one='41c1d478-d738-4648-8824-f9ccf21ca701'
const two='d4e22682-f91f-4d6e-85ea-677123ef9161'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const record=(id,name)=>({id,name,status:'published',start_at:new Date(Date.now()-3600000).toISOString(),end_at:new Date(Date.now()+3600000).toISOString()})
const events=[record(one,'Synthetic Alpha'),record(two,'Synthetic Beta')]
const workplace='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const staff='6ebe57fe-949f-4e31-bb5f-da5b0456de88'
const ownShift='7de0be88-5a20-49bb-b37a-73e4a31aea7c'
const ownSession='73ebf5c1-bc60-48b3-aeb4-2a5016763c16'
const winter='2026-12-19T23:30:00Z',summer='2026-07-19T22:30:00Z'
const pendingRow=(kind,user=staff)=>({id:kind+'-earlier-pending',event_id:two,user_id:user,workplace_id:workplace,status:'pending',
 requested_at:kind==='in'?winter:summer,reviewer_kind:'responsible',shift_id:ownShift,work_session_id:ownSession})
const locales=['nl','en','fr','de']
const linkedCheckinOnly=process.env.UPT_LINKED_CHECKIN_ONLY==='1'
const linkedCheckinBefore=process.env.UPT_LINKED_CHECKIN_BEFORE==='1'
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'operations-supervisor-belgian-clock',
 tracked:['app/(app)/operations/operations-client.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of locales){
  await Promise.all([false,true].map(async mobile=>{
   const ctx=await browser.newContext({locale,timezoneId:mobile?'America/New_York':'UTC',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let role=linkedCheckinOnly?'staff':'admin', outage='',checkApprovals=false,earlyReads=0
    const changes=[],reviewReads=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(key==='time_review_requests'&&loc.searchParams.get('status')==='eq.pending'){
      earlyReads++
      if(outage==='early-hang')return
      if(outage==='early-error')return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      if(outage==='early-ready')return r.fulfill({status:200,json:[earlyReview],headers})
     }
     if(['PATCH','PUT','DELETE'].includes(method)||(method==='POST'&&(!loc.pathname.includes('/rpc/')||/^upt_decide_check_|^upt_admin_review_early_start$/.test(key))))changes.push(key)
     const meta={event_id:two,user_id:staff,workplace_id:workplace,shift_id:ownShift,planned_start:winter,planned_end:summer,observed_minutes:30}
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null},{portal:'events',role:'event_responsible',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='responsible_assignments'?[{event_id:two,workplace_id:workplace}]:
      role==='staff'&&key==='shifts'?[{id:ownShift,user_id:actorId,event_id:two,workplace_id:workplace,status:'active',
       confirmed_at:events[1].start_at,scheduled_start:events[1].start_at,scheduled_end:events[1].end_at}]:
      role==='staff'&&key==='work_sessions'&&!linkedCheckinOnly?[{id:ownSession,user_id:actorId,event_id:two,shift_id:ownShift,started_at:winter,ended_at:null}]:
      key==='upt_driver_dashboard'?[{...meta,driver_name:'Synthetic Driver',eta_at:summer,driving:true}]:
      key==='upt_operational_alerts'?[{...meta,id:'clock-alert-start',kind:'no-show'},{...meta,id:'clock-alert-stop',kind:'shift-overrun'}]:
      key==='upt_manager_live_sessions'?[{...meta,session_id:ownSession,started_at:winter,workplace_name:'Synthetic Live Desk'}]:
      key==='workplaces'?[{id:workplace,event_id:two,name:'Fixture post B'}]:
      key==='events'?events:[]
     if(['check_ins','check_outs'].includes(key)){
      const kind=key==='check_ins'?'in':'out'
      const own=role==='staff'
      const row=pendingRow(kind,own?actorId:staff)
      const userFilter=loc.searchParams.get('user_id')
      json=linkedCheckinOnly&&own&&kind==='in'?[
       {...row,id:'289d63a4-b4e3-42ab-ae40-5a3d8dffe1d1',shift_id:null,requested_at:events[1].start_at},
       {...row,id:'c65e7351-d45f-4854-897f-2ad786861260',status:'rejected',notes:'Fixture shift correction'},
      ]:!own&&userFilter==='eq.'+actorId?[]:[own&&kind==='in'?{...row,status:'approved'}:row]
     }
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const query='?event='+two+'&focus=no-show'
    const target=origin+'/operations'+query
    const office=origin+'/portals/administration/modules/operations'+query
    const belgian=async(time,instant,month)=>{
     await time.waitFor()
     assert.equal(await time.getAttribute('datetime'),instant)
     assert.match(await time.innerText(),new RegExp('20[./-]'+month+'.*00:30:00'))
    }
    if(linkedCheckinOnly){
     await page.goto(target,{waitUntil:'domcontentloaded'})
     const shift=page.locator('article').filter({hasText:'Fixture post B'})
     await shift.waitFor()
     if(linkedCheckinBefore){
      assert.equal(await shift.getByText('Fixture shift correction',{exact:false}).count(),0)
      assert.equal(await shift.locator('a[href="/qr"]').count(),0)
     }else{
      await shift.getByText('Fixture shift correction',{exact:false}).waitFor()
      assert.equal(await shift.locator('a[href="/qr"]').count(),1)
     }
     assert.equal(page.url(),target)
     assert.deepEqual(changes,[])
     console.log(linkedCheckinBefore?'REPRO exact check-in masked by legacy':'PASS exact check-in visible with QR recovery',locale,mobile?'mobile':'desktop')
     return
    }
    for(const [path,actorRole] of [[target,'admin'],[office,'admin'],[target,'responsible_lead'],[target,'staff']]){
     role=actorRole
     await evidence?.start(page)
     await page.goto(path,{waitUntil:'domcontentloaded'})
     if(role==='staff'){
      await belgian(page.locator('section > p > time[datetime="'+winter+'"]').first(),winter,'12')
      await belgian(page.locator('time[datetime="'+summer+'"]').first(),summer,'07')
     }else{
      await belgian(page.locator('article[data-focus-match=true] time'),winter,'12')
      await belgian(page.locator('section[role=alert] time[datetime="'+summer+'"]'),summer,'07')
      await belgian(page.locator('article').filter({hasText:'Synthetic Live Desk'}).locator('time'),winter,'12')
      await belgian(page.locator('#operations-approval-in-earlier-pending time'),winter,'12')
      await belgian(page.locator('#operations-approval-out-earlier-pending time'),summer,'07')
      await belgian(page.locator('article').filter({hasText:'Synthetic Driver'}).locator('time'),summer,'07')
     }
     assert.equal(page.url(),path)
     assert.deepEqual(changes,[])
     await evidence?.finish(page)
    }
    console.log(JSON.stringify({locale,mobile,scopes:4,belgianTimeVerified:true,localOnly:true}))
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
