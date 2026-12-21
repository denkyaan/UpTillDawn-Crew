import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {megaCrewEventResponse} from '../src/api/native-mega-crew-event-actions.ts'
import {shiftPlanCopy} from '../../lib/crew/shift-plan-copy.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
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

const eventId='4c1b6201-4044-478e-b90f-c1f4195ebfc0'
const eventName='Synthetic capacity fixture'
const rosterOnly=process.env.UPT_STAFFING_SHIFT_RECEIPT_ONLY==='1'
const beforeRoster=process.env.UPT_STAFFING_SHIFT_RECEIPT_BEFORE==='1'
const shiftWrite=process.env.UPT_STAFFING_WRITE==='1'
const workplaceId='4c1b6201-4044-478e-b90f-c1f4195ebfc3'
const shiftId='4c1b6201-4044-478e-b90f-c1f4195ebfc4'
const workerId='4c1b6201-4044-478e-b90f-c1f4195ebfc2'
const event={id:eventId,name:eventName,venue:'Fixture venue',address:null,start_at:new Date(Date.now()+86400000).toISOString(),end_at:new Date(Date.now()+104400000).toISOString(),status:'draft',max_joiners:1}
const fixtureShift={id:shiftId,event_id:eventId,workplace_id:workplaceId,user_id:workerId,role_name:'Confirmed fixture shift',
 shift_kind:'event',scheduled_start:event.start_at,scheduled_end:event.end_at,status:'scheduled',response_status:'accepted'}
const pendingShift={...fixtureShift,id:'4c1b6201-4044-478e-b90f-c1f4195ebfc5',role_name:'Pending fixture shift',response_status:'pending'}
const declinedShift={...fixtureShift,id:'4c1b6201-4044-478e-b90f-c1f4195ebfc6',role_name:'Declined fixture shift',response_status:'declined'}
const cancelledShift={...fixtureShift,id:'4c1b6201-4044-478e-b90f-c1f4195ebfc7',role_name:'Cancelled fixture shift',status:'cancelled'}
const copy={
 nl:['Bevestigde deelnemers konden niet worden geladen.','Opnieuw proberen','De beschikbaarheid kon niet worden geladen.'],
 fr:['Impossible de charger les participants confirmés.','Réessayer','Impossible de charger les disponibilités.'],
 en:['Unable to load confirmed participants.','Try again','Unable to load availability.'],
 de:['Bestätigte Teilnehmende konnten nicht geladen werden.','Erneut versuchen','Die Verfügbarkeit konnte nicht geladen werden.'],
}
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[memberError,retry,availabilityError]] of Object.entries(copy)){
  if(process.env.UPT_STAFFING_READ_RED&&locale!=='en')continue
  await Promise.all((process.env.UPT_STAFFING_READ_RED?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
   let failure='',failurePayload,writes=0,admin=true,attempts=[],confirmed=false,reply=null,shiftVariant='known'
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/'))))writes++
     if(shiftWrite&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
      const signed=new Request(loc.href,{method,headers:{...r.request().headers(),origin},body:r.request().postDataBuffer()})
      const out=await megaCrewEventResponse(signed,{
       auth:{getUser:async()=>({data:{user:actor},error:null})},
       rpc(name,args){
        if(name==='upt_current_session_context')return Promise.resolve({data:[profile],error:null})
        if(name==='upt_is_admin')return Promise.resolve({data:true,error:null})
        assert.equal(name,'upt_assign_available_crew_shift')
        return {retry(flag){assert.equal(flag,false);return this},abortSignal(signal){
         assert.ok(signal instanceof AbortSignal)
         attempts.push(args)
         if(reply===shiftId)confirmed=true
         return Promise.resolve({data:reply,error:null})
        }}
       },
      },'lib/actions/uptilldawn.ts#assignAvailableCrewShift')
      return r.fulfill({status:out.status,headers:Object.fromEntries(out.headers),body:await out.text()})
     }
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(rosterOnly&&key==='shifts'&&loc.searchParams.get('select')?.includes('role_name,scheduled_start,scheduled_end,status,shift_kind')){
      if(!beforeRoster)assert.ok(loc.searchParams.get('select').includes('response_status'))
      const rows=shiftVariant==='bad-response'?[{...fixtureShift,response_status:null}]:
       shiftVariant==='bad-date'?[{...fixtureShift,scheduled_start:'2028-02-30T12:00:00Z',scheduled_end:'2028-03-02T18:00:00Z'}]:
       shiftVariant==='empty'?[]:[fixtureShift,pendingShift,declinedShift,cancelledShift]
      return r.fulfill({status:200,json:rows,headers})
     }
     if(key===failure&&failurePayload!==undefined)return r.fulfill({status:200,headers,body:JSON.stringify(failurePayload),contentType:'application/json'})
     if(key===failure)return r.fulfill({status:400,headers,json:{code:'PGRST000',message:'PRIVATE diagnostic'}})
     const context=admin?profile:{...profile,role:'responsible_lead',effective_role:'responsible_lead'}
     const json=key==='upt_current_session_context'?[context]:loc.pathname==='/auth/v1/user'?actor:
      key==='profiles'?[context]:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
      key==='upt_is_admin'?admin:key==='upt_can_manage_administration'?admin:
      key==='upt_my_portal_assignments'&&admin?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      key==='event_members'?[{event_id:eventId,user_id:workerId}]:
      key==='event_availability'?[{event_id:eventId,user_id:admin?workerId:actorId,response:'can',setup_available:null,breakdown_available:null,queue_joined_at:null}]:
      key==='upt_visible_operational_profiles'?[{id:workerId,full_name:'Synthetic colleague',preferred_workplace_id:null}]:
      key==='shifts'&&confirmed?[fixtureShift]:
      key==='workplaces'?[{id:workplaceId,name:'Synthetic workplace',is_active:true,event_id:eventId,catalog_workplace_id:null}]:
      key==='events'?[event]:key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
     const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
     return r.fulfill({status:200,json:result,headers})
    })
    for(const mode of (shiftWrite||rosterOnly)?['administration','admin']:process.env.UPT_STAFFING_READ_RED?['admin']:['administration','admin','responsible']){
     admin=mode!=='responsible'
     confirmed=false;reply=null;attempts=[];writes=0
     const office=mode==='administration'
     const path=(office?'/portals/administration/modules/events?view=management&':'/events?')+'event='+eventId+(admin?'&workplace_setup=retry':'')
     const page=await ctx.newPage()
     page.setDefaultTimeout(7500)

     try{
      const scope=page.locator('#eventbeheer')
      const row=scope.locator('details[open]').filter({has:page.getByRole('heading',{name:eventName,exact:true})})
      const response=row.locator('input[name="response"][value="can"]')
      const assignment=row.locator('[name="role_name"]').filter({visible:true})
      if(rosterOnly){
       shiftVariant='known'
       const label=text=>row.getByText(text,{exact:false})
       const activate=control=>mobile?control.tap():control.click()
       await page.goto(origin+path)
       await label(fixtureShift.role_name).waitFor()
       await label(pendingShift.role_name).waitFor()
       assert.equal(await label(cancelledShift.role_name).count(),0)
       if(beforeRoster){
        await label(declinedShift.role_name).waitFor()
        await label('3 dienst(en)').waitFor()
        console.log('REPRO declined shift counted as planned staffing',mode,locale,mobile?'mobile':'desktop')
        continue
       }
       assert.equal(await label(declinedShift.role_name).count(),0)
       await label('2 dienst(en)').waitFor()
       const recovery=scope.locator('[data-event-staffing-recovery]')
       for(const failure of ['bad-response','bad-date']){
        shiftVariant=failure
        await page.reload()
        await recovery.waitFor()
        await label('Synthetic colleague').waitFor()
        assert.equal(await assignment.count(),0)
        shiftVariant='empty'
        await activate(recovery.getByRole('link',{name:retry,exact:true}))
        await assignment.waitFor()
        assert.equal(await recovery.count(),0)
        assert.equal(await label(fixtureShift.role_name).count(),0)
        assert.equal(page.url(),origin+path)
       }
       assert.equal(writes,0)
       console.log('PASS revised roster statuses and same-event scheduling recovery',mode,locale,mobile?'mobile':'desktop')
       continue
      }
      if(shiftWrite){
       await page.goto(origin+path)
       const form=assignment.locator('xpath=ancestor::form')
       await form.waitFor()
       const submit=form.locator('button[type="submit"]')
       const activate=control=>mobile?control.tap():control.click()
       const fill=async role=>{
        await form.locator('select[name="workplace_id"]').selectOption(workplaceId)
        await assignment.fill(role)
       }
       const messages=shiftPlanCopy(locale)
       await fill('Unconfirmed fixture shift')
       await activate(submit)
       await form.getByRole('alert').getByText(messages.unknown,{exact:true}).waitFor()
       assert.equal(await assignment.inputValue(),'Unconfirmed fixture shift')
       assert.equal(await submit.isDisabled(),true)
       assert.equal(page.url(),origin+path)
       assert.equal(writes,1)
       assert.deepEqual(attempts.map(x=>[x.p_event,x.p_user,x.p_workplace,x.p_role_name]),[[eventId,workerId,workplaceId,'Unconfirmed fixture shift']])
       const refresh=form.getByRole('button',{name:messages.refresh,exact:true})
       await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),activate(refresh)])
       assert.equal(page.url(),origin+path)
       assert.equal(attempts.length,1)
       reply=shiftId
       await fill('Confirmed fixture shift')
       await activate(submit)
       await row.getByText('Confirmed fixture shift',{exact:false}).first().waitFor()
       assert.equal(attempts.length,2)
       assert.equal(writes,2)
       assert.equal(page.url(),origin+path)
       console.log(JSON.stringify({locale,mobile,mode,planningReceiptVerified:true}))
       continue
      }
      const retryList=async(key,copy,payload)=>{
       failure=key;failurePayload=payload
       await page.reload()
       await row.waitFor()
       const alert=scope.getByRole('alert').filter({hasText:copy})
       const link=alert.getByRole('link',{name:retry,exact:true})
       await link.waitFor()
       assert.equal(await link.getAttribute('href'),path)
       assert.equal(await scope.getByText('PRIVATE diagnostic').count(),0)
       if(key==='event_members'){
        assert.equal(await row.getByText(/\b0\/1\b/).count(),0)
        if(admin)assert.equal(await assignment.count(),0)
        else assert.equal(await response.isChecked(),true)
       }else{
        assert.equal(await row.getByText(/\b1\/1\b/).count(),1)
        if(admin)assert.equal(await assignment.count(),0)
        else assert.equal(await response.count(),0)
       }
       failure=''
       await (mobile?link.tap():link.click())
       await alert.waitFor({state:"detached"})
       await row.getByText(/\b1\/1\b/).waitFor()
       assert.equal(page.url(),origin+path)
       assert.equal(await alert.count(),0)
      }
      failure=''
      await page.goto(origin+path)
      await row.getByText(/\b1\/1\b/).waitFor()
      if(admin)assert.equal(await assignment.count(),1)
      else assert.equal(await response.isChecked(),true)
      await retryList('event_members',memberError,null)
      await retryList('event_availability',availabilityError,[null])
      await retryList('event_members',memberError,[{event_id:eventId,user_id:workerId},{event_id:eventId,user_id:workerId.toUpperCase()}])
      await retryList('event_availability',availabilityError,[{event_id:eventId,user_id:admin?workerId:actorId,response:'pending-garbage'}])
      await retryList('event_members',memberError)
      await retryList('event_availability',availabilityError)
      if(admin)assert.equal(await assignment.count(),1)
      else assert.equal(await response.isChecked(),true)
      assert.equal(writes,0)
      console.log('PASS confirmed capacity and saved availability recover in the same event and portal',mode,locale,mobile?'mobile':'desktop')
     }finally{await page.close()}
    }
   }finally{await ctx.close()}
  }))
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
