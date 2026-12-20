import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeRosterActionResponse} from '../src/api/native-roster-handover-actions.ts'
import {shiftPlanCopy} from '../../lib/crew/shift-plan-copy.ts'
import {nativeWaveThreeActionResponse} from '../src/api/native-event-shift-actions.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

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
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'workplace-shift-read-recovery-routed',
 tracked:['components/crew/workplace-workspace.tsx'],
}):null
const eventId='635fed14-00f9-4add-ae55-000000000001',postId='635fed14-00f9-4add-ae55-000000000002',shiftId='635fed14-00f9-4add-ae55-000000000003'
const event={id:eventId,name:'Fictief evenement',start_at:'2026-12-01T10:00:00Z',end_at:'2034-01-02T18:00:00Z'}
const responsible={event_id:eventId,workplace_id:postId,user_id:actorId}
const work={id:postId,name:'Fictieve werkplek',event_id:eventId,sort_order:1,is_active:true,minimum_staff:1,target_staff:1,maximum_staff:3,
 default_shift_start:null,default_shift_end:null}
const shift={id:shiftId,event_id:eventId,workplace_id:postId,user_id:actorId,role_name:'Fixture shift',shift_kind:'event',status:'scheduled',
 response_status:'accepted',scheduled_start:'2034-01-02T10:00:00Z',scheduled_end:event.end_at}
const historicalShift={...shift,id:'635fed14-00f9-4add-ae55-000000000008',role_name:'Historical fixture shift',
 scheduled_start:'2023-07-01T10:00:00Z',scheduled_end:'2023-07-01T18:00:00Z'}
const candidateId='635fed14-00f9-4add-ae55-000000000009'
const knownRequest={id:'635fed14-00f9-4add-ae55-000000000004',type:'replacement',shift_id:historicalShift.id,requester_id:actorId,requester_name:'Verified shift request fixture',
 status:'pending',replacement_response:'pending',reason:'Fixture only',source_scheduled_start:historicalShift.scheduled_start,source_scheduled_end:historicalShift.scheduled_end,
 source_role_name:'Fixture shift',source_workplace_name:work.name,is_stale:false}
const copy={
 nl:['Planningwaarschuwing','Opnieuw proberen','Niet alle bezettingsgegevens zijn geladen.'],
 fr:['Avertissement de planning','Réessayer','Certaines données d’effectif n’ont pas pu être chargées.'],
 en:['Scheduling warning','Try again','Some staffing information could not be loaded.'],
 de:['Hinweis zum Dienstplan','Erneut versuchen','Einige Besetzungsdaten konnten nicht geladen werden.'],
}
const staffingStallOnly=process.env.UPT_WORKPLACE_STAFFING_STALL_ONLY==='1'
const staffingStallBefore=process.env.UPT_WORKPLACE_STAFFING_STALL_BEFORE==='1'
const staffingStallLocale=process.env.UPT_WORKPLACE_STAFFING_STALL_LOCALE
assert.ok(staffingStallLocale===undefined||Object.hasOwn(copy,staffingStallLocale))
const memberOnly=process.env.UPT_WORKPLACE_MEMBER_READ_ONLY==='1'
const memberBefore=process.env.UPT_WORKPLACE_MEMBER_READ_BEFORE==='1'
const siblingPost='635fed14-00f9-4add-ae55-000000000011'
const siblingId='635fed14-00f9-4add-ae55-000000000012'
const siblingWork={...work,id:siblingPost,name:'Confirmed sibling workplace',sort_order:2}
const siblingShift={...shift,id:'635fed14-00f9-4add-ae55-000000000013',workplace_id:siblingPost,user_id:siblingId,role_name:'Confirmed sibling shift'}
const editOnly=process.env.UPT_SHIFT_EDIT_ONLY==='1'
const decisionOnly=process.env.UPT_SHIFT_DECISION_ONLY==='1'
const profileOnly=process.env.UPT_WORKPLACE_PROFILE_MISSING_ONLY==='1'
const scopeOnly=profileOnly||process.env.UPT_WORKPLACE_OWN_SCOPE_ONLY==='1'
const scopeBefore=scopeOnly&&process.env.UPT_WORKPLACE_OWN_SCOPE_BEFORE==='1'
const changeListsOnly=process.env.UPT_SHIFT_CHANGE_LISTS_ONLY==='1'
const changeListsBefore=process.env.UPT_SHIFT_CHANGE_LISTS_BEFORE==='1'
const claimFixture={shift_id:'635fed14-00f9-4add-ae55-000000000022',event_id:event.id,event_name:event.name,workplace_id:work.id,workplace_name:work.name,
 role_name:'Confirmed claim shift',shift_kind:'event',scheduled_start:shift.scheduled_start,scheduled_end:shift.scheduled_end}
const candidatesOnly=process.env.UPT_SHIFT_CANDIDATES_ONLY==='1'
const swapId='635fed14-00f9-4add-ae55-000000000010'
const validSwap={target_shift_id:swapId,user_id:candidateId,full_name:'Future cover fixture',
 workplace_name:work.name,role_name:'Fixture switch',scheduled_start:shift.scheduled_start,scheduled_end:shift.scheduled_end}

const decisionLabels={
 nl:['GOEDKEUREN','AFWIJZEN','Aanvraag niet bevestigd.','Wijziging bevestigd.','Reden voor afwijzing','Status vernieuwen'],
 fr:['APPROUVER','REJETER','Demande non confirmée.','Modification confirmée.','Motif du rejet','Actualiser le statut'],
 en:['APPROVE','REJECT','Request unconfirmed.','Change confirmed.','Reason for rejection','Refresh status'],
 de:['GENEHMIGEN','ZURÜCKWEISEN','Anfrage nicht bestätigt.','Änderung bestätigt.','Grund für die Zurückweisung','Status aktualisieren'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[title,retry,staffingWarning]] of Object.entries(copy))for(const mobile of [false,true]){
 if(staffingStallOnly&&staffingStallLocale&&locale!==staffingStallLocale)continue
 if((scopeBefore||memberBefore||changeListsBefore||staffingStallBefore)&&(locale!=='nl'||mobile))continue
 const ctx=await browser.newContext({locale,timezoneId:mobile?'America/New_York':'Pacific/Honolulu',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
 try{
  await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  const candidateReads=[]
  let dependentReads=0, contextReads=0
  let editAttempts=[],editReceipt
  let stage='',isAdmin=decisionOnly||editOnly,isResponsible=false,healthyResponsible=false,writes=0
  let heldStaffing=0,releaseStaffing
  const staffingGate=new Promise(resolve=>{releaseStaffing=resolve})
  const memberReads=[]
 const releaseMember=new Set()
 let observed=0,decisionScenario='stale',decisionMutation=null,releaseSwap
  const pauseSwap=new Promise(resolve=>{releaseSwap=resolve})
  const fixtureRequest=decisionOnly?{...knownRequest,replacement_response:'accepted'}:knownRequest
  await ctx.route('**/*',async r=>{
   const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
   if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
   if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')))writes++
   if(editOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
    const selected='lib/actions/uptilldawn.ts#updateShift'
    const request=new Request(loc.href,{method,headers:{...r.request().headers(),origin},body:r.request().postDataBuffer()})
    const response=await nativeRosterActionResponse(request,{
     auth:{getUser:async()=>({data:{user:actor},error:null})},
     rpc(name,args){
      if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve({data:true,error:null})
      assert.equal(name,'upt_update_shift')
      editAttempts.push(args)
      return {retry(flag){assert.equal(flag,false);return this},abortSignal(signal){
       assert.equal(signal.aborted,false)
       return Promise.resolve({data:editReceipt,error:null})
      }}
     },
    },selected)
    return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
   }
   if(decisionOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
    const selected='lib/actions/uptilldawn.ts#decideShiftChange'
    const request=new Request(loc.href,{method,headers:{...r.request().headers(),origin},body:r.request().postDataBuffer()})
    const response=await nativeWaveThreeActionResponse(request,{
     auth:{getUser:async()=>({data:{user:actor},error:null})},
     rpc(name,args){
      if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve({data:true,error:null})
      if(name==='upt_decide_shift_change'){
       decisionMutation=args
       return {retry(flag){assert.equal(flag,false);return this},abortSignal(){return Promise.resolve({data:null,error:null})}}
      }
      assert.equal(name,'upt_shift_change_requests')
      return {
       select(fields){assert.match(fields,/^id,status,/);return this},
       eq(key,id){assert.deepEqual([key,id],['id',knownRequest.id]);return this},
       retry(flag){assert.equal(flag,false);return this},
       abortSignal(){
        observed++
        const reason=decisionScenario==='stale'?'Planning gewijzigd; aanvraag vervallen.':decisionMutation.p_reason
        return Promise.resolve({data:[{...fixtureRequest,status:'rejected',decision_reason:reason}],error:null})
       },
      }
     },
    },selected)
    return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
   }
   if(loc.origin!==database)return r.fulfill({status:404,json:{}})
   const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Retry-After','retry-after':'0'}
   if(method==='OPTIONS')return r.fulfill({status:204,headers})
   if(profileOnly&&key==='upt_current_session_context'&&stage==='profile-response-missing'&&++contextReads>=3)
    return r.fulfill({status:200,json:[],headers})
   if(key==='upt_shift_change_candidates'||key==='upt_swap_candidates')candidateReads.push([key,r.request().postDataJSON().p_shift])
   if(stage==='stall-swap'&&key==='upt_swap_candidates'){
    await pauseSwap
    return r.fulfill({status:200,json:[validSwap],headers}).catch(()=>{})
   }
   if(stage==='invalid-replacement'&&key==='upt_shift_change_candidates')
    return r.fulfill({status:200,headers,json:[null]})
   const detailShift=key==='shifts'&&loc.searchParams.get('select')?.includes('shift_kind')
   const coverageAssignment=key==='responsible_assignments'&&!loc.searchParams.has('user_id')
   if(scopeOnly&&(key==='events'&&loc.searchParams.get('select')==='id,name,start_at,end_at'||
    key==='workplaces'&&loc.searchParams.get('select')?.includes('minimum_staff')||detailShift))dependentReads++
   if(stage==='empty-own-scope-confirmed'&&((key==='shifts'&&!detailShift)||(key==='responsible_assignments'&&!coverageAssignment)))
    return r.fulfill({status:200,json:[],headers})
   if(stage==='null-own-scope'&&((key==='shifts'&&!detailShift)||(key==='responsible_assignments'&&!coverageAssignment)))
    return r.fulfill({status:200,json:null,headers})
   if(stage==='incomplete-own-scope'&&key==='shifts'&&!detailShift&&!loc.searchParams.get('select')?.includes('work_sessions'))
    return r.fulfill({status:200,json:[{...shift,workplace_id:null}],headers})
   if(staffingStallOnly&&(stage==='stall-detail-shifts'&&detailShift||stage==='stall-assignment-coverage'&&coverageAssignment)){
    heldStaffing++;await staffingGate
    return r.fulfill({status:200,json:detailShift?[historicalShift]:[responsible],headers}).catch(()=>{})
   }
   if(stage===key||stage==='shift-error'&&detailShift||stage==='assignment-error'&&coverageAssignment)
    return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers})
   if(stage==='null-shift-row'&&detailShift)return r.fulfill({status:200,json:[null],headers})
   if(stage==='null-assignment-row'&&coverageAssignment)return r.fulfill({status:200,json:[null],headers})
   if(stage==='malformed-shifts'&&detailShift)return r.fulfill({status:200,json:{unexpected:true},headers})
   if(stage==='empty-shifts'&&detailShift)return r.fulfill({status:200,json:[],headers})
   if(memberOnly&&key==='upt_responsible_event_members'){
    const {p_event,p_workplace}=r.request().postDataJSON()
    assert.equal(p_event,eventId)
    memberReads.push(p_workplace)
    if(p_workplace===siblingPost)return r.fulfill({status:200,json:[{id:siblingId,full_name:'Confirmed sibling member'}],headers})
    assert.equal(p_workplace,postId)
    if(stage==='stall-members'){
     await new Promise(resolve=>releaseMember.add(resolve))
     return r.fulfill({status:200,json:[{id:actorId,full_name:'Stale member response'}],headers}).catch(()=>{})
    }
    if(stage==='malformed-members')return r.fulfill({status:200,json:[{id:actorId,full_name:'Unconfirmed member'},null],headers})
    if(stage==='empty-members')return r.fulfill({status:200,json:[],headers})
   }
   if(changeListsOnly&&stage==='invalid-shift-requests'&&key==='upt_shift_change_requests')
    return r.fulfill({status:200,json:[fixtureRequest,null],headers})
   if(changeListsOnly&&stage==='stall-open-shifts'&&key==='upt_claimable_shifts'){
    await new Promise(resolve=>releaseMember.add(resolve))
    return r.fulfill({status:200,json:[claimFixture],headers}).catch(()=>{})
   }
   const mode=isAdmin?'admin':isResponsible?'responsible_lead':'staff'
   let json=key==='upt_current_session_context'?[{...profile,role:mode,effective_role:mode}]:loc.pathname==='/auth/v1/user'?actor:
    key==='upt_is_admin'||key==='upt_can_manage_administration'?isAdmin:key==='upt_my_portal_assignments'?[{portal:'events',role:'event_staff',approved:true,revoked_at:null}]:
    key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
    key==='events'?[event]:key==='workplaces'?(memberOnly?[work,siblingWork]:[work]):key==='shifts'?(memberOnly?[shift,siblingShift]:[shift,historicalShift]):
    key==='responsible_assignments'&&healthyResponsible?(memberOnly?[responsible,{...responsible,workplace_id:siblingPost}]:[responsible]):
    key==='upt_visible_operational_profiles'||key==='upt_responsible_event_members'?[{id:actorId,full_name:profile.full_name,role:mode}]:key==='upt_shift_change_requests'?[fixtureRequest]:
    key==='upt_claimable_shifts'&&changeListsOnly?[claimFixture]:
    key==='upt_swap_candidates'&&candidatesOnly?[validSwap]:
    key==='upt_shift_change_candidates'&&r.request().postDataJSON().p_shift===shiftId?[{user_id:candidateId,full_name:'Future cover fixture'}]:[]
   if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
   return r.fulfill({status:200,json,headers})
  })
  const page=await ctx.newPage();page.setDefaultTimeout(7500)
  const url=origin+'/workplaces?event='+eventId+'&workplace='+postId
  const verified=page.locator('input[name="request_id"][value="'+knownRequest.id+'"]').first()
  const shiftHours=async()=>{
   const rows=await page.locator('article').filter({hasText:'Fixture shift'}).allTextContents()
   return new Set(rows.flatMap(text=>[...text.matchAll(/\b(\d{2}):00:00\b/g)].map(([,hour])=>hour)))
  }

  if(editOnly){
   const [label,saved]={
    nl:['DIENST OPSLAAN','Dienst opgeslagen.'],
    fr:['ENREGISTRER LE SERVICE','Service enregistré.'],
    en:['SAVE SHIFT','Shift saved.'],
    de:['SCHICHT SPEICHERN','Schicht gespeichert.'],
   }[locale]
   const messages=shiftPlanCopy(locale)
   for(const destination of [url,origin+'/portals/administration/modules/workplaces'+new URL(url).search]){
    editReceipt=undefined
    const before=editAttempts.length
    await page.goto(destination,{waitUntil:'domcontentloaded'})
    const editor=page.locator('details').filter({has:page.locator('input[name="shift_id"][value="'+shiftId+'"]')})
     .filter({has:page.getByRole('button',{name:label,exact:true,includeHidden:true})})
    await editor.locator('summary').click()
    const form=editor.locator('form').filter({has:page.getByRole('button',{name:label,exact:true,includeHidden:true})})
    const submit=form.getByRole('button',{name:label,exact:true})
    const name=form.locator('input[name="role_name"]')
    await name.fill('Fixture adjusted position')
    await submit.click()
    await form.getByRole('alert').getByText(messages.unknown,{exact:true}).waitFor()
    assert.equal(await submit.isDisabled(),true)
    assert.equal(await name.inputValue(),'Fixture adjusted position')
    assert.equal(page.url(),destination)
    assert.equal(editAttempts.length,before+1)
    assert.equal(editAttempts.at(-1).p_role_name,'Fixture adjusted position')
    await Promise.all([page.waitForEvent('domcontentloaded'),form.getByRole('button',{name:messages.refresh,exact:true}).click()])
    assert.equal(page.url(),destination)
    assert.equal(editAttempts.length,before+1)
    editReceipt=null
    await editor.locator('summary').click()
    await name.fill('Fixture confirmed position')
    await submit.click()
    await form.getByRole('status').getByText(saved,{exact:true}).waitFor()
    assert.equal(editAttempts.length,before+2)
    assert.equal(editAttempts.at(-1).p_shift,shiftId)
    assert.equal(editAttempts.at(-1).p_role_name,'Fixture confirmed position')
    assert.equal(page.url(),destination)
    console.log('PASS shift edit receipt and local recovery',locale,mobile?'mobile':'desktop',new URL(destination).pathname)
   }
   continue
  }
  if(staffingStallOnly){
   const staffing=page.locator('[data-workplace-staffing-load-failure]')
   const card=page.locator('#workplace-'+postId)
   const monitor=page.locator('[data-workplace-capacity]')
   const scopes=staffingStallBefore?['admin']:['admin','responsible_lead','staff','administration']
   try{
    for(const role of scopes){
     isAdmin=role==='admin'||role==='administration'
     isResponsible=role==='responsible_lead'
     healthyResponsible=role!=='staff'
     stage=role==='responsible_lead'?'stall-assignment-coverage':'stall-detail-shifts'
     const destination=role==='administration'?origin+'/portals/administration/modules/workplaces'+new URL(url).search:url
     const requests=heldStaffing
     await page.goto(destination,{waitUntil:'domcontentloaded'})
     await page.waitForFunction(()=>location.pathname.includes('workplaces'))
     if(staffingStallBefore){
      assert.equal(await staffing.waitFor({timeout:4300}).then(()=>true).catch(()=>false),false)
      assert.equal(heldStaffing,requests+1)
      console.log('REPRO a stalled detailed roster read prevents the same-page recovery')
      break
     }
     await staffing.getByRole('status').getByText(staffingWarning,{exact:true}).waitFor()
     await card.getByText(work.name,{exact:true}).waitFor()
     if(role==='responsible_lead'){
      // Shift count is independently verified; only lead coverage is unknown.
      await monitor.waitFor()
      assert.equal(await card.locator('[data-workplace-responsible-coverage]').count(),0)
     }else assert.equal(await monitor.count(),0)
     assert.equal(heldStaffing,requests+1)
     stage=''
     await staffing.getByRole('link',{name:retry,exact:true}).click()
     await card.getByText('Historical fixture shift',{exact:false}).first().waitFor()
     assert.equal(await staffing.count(),0)
     assert.equal(page.url(),destination)
     assert.equal(writes,0)
     console.log('PASS stalled roster, no mistaken staffing totals and same-route recovery',role,locale,mobile?'mobile':'desktop')
    }
   }finally{releaseStaffing()}
   continue
  }

  if(changeListsOnly){
   const warning=page.locator('[data-shift-change-load-failure]')
   const reload=warning.getByRole('link',{name:retry,exact:true})
   const ownCandidate=page.locator('select[name="replacement_user_id"] option[value="'+candidateId+'"]')
   const claim=page.locator('input[name="shift_id"][value="'+claimFixture.shift_id+'"]')
   const selected=page.locator('article').filter({has:page.locator('[data-workplace-name]').getByText(work.name,{exact:true})})
   try{
    stage='stall-open-shifts'
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    if(changeListsBefore){
     await page.waitForTimeout(4600)
     assert.equal(releaseMember.size,1)
     assert.equal(await selected.locator('[data-workplace-capacity]').count(),0)
     assert.equal(await warning.count(),0)
     console.log('REPRO held claimable shift list hides otherwise confirmed planning and requests')
     continue
    }
    await warning.getByText(title,{exact:true}).waitFor()
    await selected.locator('[data-workplace-capacity]').waitFor()
    await verified.waitFor({state:'attached'})
    assert.equal(await claim.count(),0)
    for(const release of releaseMember)release()
    stage='invalid-shift-requests'
    const candidatesBefore=candidateReads.length
    await(mobile?reload.tap():reload.click())
    await reload.waitFor()
    await claim.waitFor({state:'attached'})
    assert.equal(await verified.count(),0)
    assert.equal(await ownCandidate.count(),0)
    assert.equal(candidateReads.length,candidatesBefore,'dependent candidate lookups need confirmed request history')
    stage=''
    await(mobile?reload.tap():reload.click())
    await verified.waitFor({state:'attached'})
    await ownCandidate.waitFor({state:'attached'})
    await claim.waitFor({state:'attached'})
    assert.equal(await warning.count(),0)
    assert.equal(page.url(),url)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS shift change lists fail independently and recover on the same route',locale,mobile?'mobile':'desktop')
   }finally{for(const release of releaseMember)release()}
   continue
  }

  if(memberOnly){
   isResponsible=true
   healthyResponsible=true
   const warning=page.locator('[data-workplace-staffing-load-failure]')
   const reload=warning.getByRole('link',{name:retry,exact:true})
   const selected=page.locator('article').filter({has:page.locator('[data-workplace-name]').getByText(work.name,{exact:true})})
   const sibling=page.locator('article').filter({has:page.locator('[data-workplace-name]').getByText(siblingWork.name,{exact:true})})
   try{
    stage='stall-members'
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    if(memberBefore){
     await page.waitForTimeout(4600)
     assert.equal(memberReads.length,2)
     assert.equal(await selected.locator('[data-workplace-capacity]').count(),0)
     assert.equal(await warning.count(),0)
     console.log('REPRO held member lookup prevents confirmed workplace planning from rendering')
     continue
    }
    await warning.getByRole('status').getByText(staffingWarning,{exact:true}).waitFor()
    await selected.locator('[data-workplace-capacity]').waitFor()
    await sibling.getByText('Confirmed sibling member',{exact:true}).last().waitFor()
    assert.equal(await selected.locator('[data-workplace-no-crew]').count(),0)
    assert.equal(await selected.locator('[data-workplace-no-responsible]').count(),0)
    assert.deepEqual(memberReads.sort(),[postId,siblingPost].sort(),'no automatic reread or query beyond the two workplace scopes')
    for(const release of releaseMember)release()
    assert.equal(await page.getByText('Stale member response',{exact:false}).count(),0)
    stage='malformed-members'
    await(mobile?reload.tap():reload.click())
    await reload.waitFor()
    await sibling.getByText('Confirmed sibling member',{exact:true}).last().waitFor()
    assert.equal(await selected.getByText('Unconfirmed member',{exact:false}).count(),0)
    assert.equal(await selected.locator('[data-workplace-no-crew]').count(),0)
    stage=''
    await(mobile?reload.tap():reload.click())
    await selected.locator('p.truncate.font-medium').filter({hasText:profile.full_name}).waitFor()
    assert.equal(await warning.count(),0)
    stage='empty-members'
    await page.reload({waitUntil:'domcontentloaded'})
    await selected.locator('[data-workplace-no-crew]').waitFor()
    assert.equal(await warning.count(),0,'confirmed empty is distinct from an unavailable read')
    assert.equal(page.url(),url)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS member lookup timeout, malformed reply, retry and confirmed empty',locale,mobile?'mobile':'desktop')
   }finally{for(const release of releaseMember)release()}
   continue
  }

  if(profileOnly){
   stage='profile-response-missing'
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   const warning=page.locator('[data-workplace-own-scope-recovery]')
   const reload=warning.getByRole('link',{name:retry,exact:true})
   await reload.waitFor()
   assert.equal(await page.locator('[data-workplace-context-ready=true]').count(),1)
   assert.equal(dependentReads,0,'an unconfirmed rendering context cannot load a register')
   assert.equal(page.url(),url)
   assert.equal(await verified.count(),0)
   stage=''
   await (mobile?reload.tap():reload.click())
   await verified.waitFor({state:'attached'})
   assert.equal(await warning.count(),0)
   assert.equal(page.url(),url)
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS missing rendering profile keeps workplace recoverable',locale,mobile?'mobile':'desktop')
   continue
  }

  if(scopeOnly){
   stage='null-own-scope'
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   if(scopeBefore){
    await page.getByText('Deze functie is verborgen voor jouw rol of huidige context.',{exact:true}).waitFor()
    assert.equal(await page.locator('[data-workplace-own-scope-recovery]').count(),0)
    console.log('REPRO incomplete assignment results hide the workplace without an in-page retry')
    continue
   }
   const warning=page.locator('[data-workplace-own-scope-recovery]')
   const reload=warning.getByRole('link',{name:retry,exact:true})
   await reload.waitFor()
   assert.equal(page.url(),url)
   assert.equal(dependentReads,0,'unconfirmed scope must not load workspaces')
   assert.equal(await verified.count(),0)
   stage='incomplete-own-scope'
   isResponsible=true
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),mobile?reload.tap():reload.click()])
   await reload.waitFor()
   assert.equal(page.url(),url)
   assert.equal(dependentReads,0,'an incomplete lead assignment must not load any workspaces')
   stage=''
   healthyResponsible=true
   await (mobile?reload.tap():reload.click())
   await verified.waitFor({state:'attached'})
   assert.equal(await warning.count(),0)
   assert.equal(page.url(),url)
   const confirmedReadCount=dependentReads
   stage='empty-own-scope-confirmed'
   await page.reload({waitUntil:'domcontentloaded'})
   await page.locator('[data-feature-hidden="true"]').waitFor()
   assert.equal(await warning.count(),0,'confirmed empty scope is not a temporary error')
   assert.equal(dependentReads,confirmedReadCount)
   assert.equal(page.url(),url)
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS missing own assignment scope for staff and lead recovers in place',locale,mobile?'mobile':'desktop')
   continue
  }

  if(candidatesOnly){
   const warning=page.locator('[data-shift-change-load-failure]')
   const reload=warning.getByRole('link',{name:retry,exact:true})
   const available=page.locator('select[name="replacement_user_id"] option[value="'+candidateId+'"]')
   const validSwapControl=page.locator('input[name="target_shift_id"][value="'+swapId+'"]')
   const showWarning=async()=>{
    await warning.getByText(title,{exact:true}).waitFor()
    await verified.waitFor({state:'attached'})
    assert.equal(page.url(),url)
   }
   try{
    stage='stall-swap'
    await evidence?.start(page)
    await page.goto(url,{waitUntil:'domcontentloaded'})
    await showWarning()
    await available.waitFor({state:'attached'})
    assert.equal(await validSwapControl.count(),0)
    assert.equal(candidateReads.filter(([key])=>key==='upt_swap_candidates').length,1)
    releaseSwap()
    stage='invalid-replacement'
    await (mobile?reload.tap():reload.click())
    await showWarning()
    await validSwapControl.waitFor({state:'attached'})
    assert.equal(await available.count(),0)
    stage=''
    await (mobile?reload.tap():reload.click())
    await available.waitFor({state:'attached'})
    await validSwapControl.waitFor({state:'attached'})
    assert.equal(await warning.count(),0)
    assert.equal(page.url(),url)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS independent shift candidate recovery',locale,mobile?'mobile':'desktop')
   }finally{releaseSwap()}
   continue
  }

  if(decisionOnly){
   const [approve,reject,uncertain,confirmed,reason,refresh]=decisionLabels[locale]
   const activate=control=>mobile?control.tap():control.click()
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   const card=page.locator('article').filter({hasText:'Verified shift request fixture'})
   const approveButton=card.getByRole('button',{name:approve,exact:true})
   const rejectButton=card.getByRole('button',{name:reject,exact:true})
   const field=card.getByRole('textbox',{name:reason,exact:true})
   await field.fill('Fixture rejection')
   await activate(rejectButton)
   await card.getByRole('alert').getByText(uncertain,{exact:false}).waitFor()
   assert.equal(await field.inputValue(),'Fixture rejection')
   assert.equal(await rejectButton.isDisabled(),true)
   assert.equal(await approveButton.isDisabled(),true)
   assert.equal(page.url(),url)
   assert.equal(writes,1)
   assert.equal(observed,1)
   assert.deepEqual(decisionMutation,{p_request:knownRequest.id,p_decision:'rejected',p_reason:'Fixture rejection'})
   decisionScenario='confirmed'
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),activate(card.getByRole('button',{name:refresh,exact:true}))])
   await field.fill('Fixture confirmed reason')
   await activate(rejectButton)
   await card.getByRole('status').getByText(confirmed,{exact:false}).waitFor()
   assert.equal(await rejectButton.isDisabled(),true,'Stale view cannot submit an already confirmed decision')
   assert.equal(await approveButton.isDisabled(),true)
   assert.equal(page.url(),url)
   assert.equal(writes,2)
   assert.equal(observed,2)
   await evidence?.finish(page)
   console.log('PASS routed shift decision uncertain vs exact receipt',locale,mobile?'mobile':'desktop')
   continue
  }

  for(const [failure,admin] of [['upt_shift_change_requests',true],['upt_claimable_shifts',false],['upt_shift_change_candidates',false]]){
   stage=failure
   isAdmin=admin
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   const warning=page.locator('[data-shift-change-load-failure]')
   await warning.getByText(title,{exact:true}).waitFor()
   const recovery=warning.getByRole('link',{name:retry,exact:true})
   assert.equal(await warning.getByRole('status').count(),1)
   assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
   if(failure!=='upt_shift_change_requests')await verified.waitFor({state:'attached'})
   else assert.equal(await verified.count(),0)
   stage=''
   await evidence?.finish(page)
   await evidence?.start(page)
   await (mobile?recovery.tap():recovery.click())
   await verified.waitFor({state:'attached'})
   assert.equal(await warning.count(),0)
   assert.equal(page.url(),url)
   if(admin){
    await page.getByText('Fixture shift',{exact:false}).first().waitFor({state:'attached'})
    const winter=await shiftHours()
    assert.ok(winter.has('11'),JSON.stringify([...winter]))
    assert.ok([...winter].every(hour=>['11','12','19','20'].includes(hour)),JSON.stringify([...winter]))
   }

   await evidence?.finish(page)
  }
  await page.getByText('Historical fixture shift',{exact:false}).first().waitFor()
  // The same instant must not drift between the planner and change controls.
  // Winter and summer use the event venue clock, even on a travelling device.
  const summer=await shiftHours()
  assert.ok(summer.has('12')&&summer.has('20'),JSON.stringify([...summer]))
  assert.ok([...summer].every(hour=>['11','12','19','20'].includes(hour)),JSON.stringify([...summer]))

  const futureForm=page.locator('form').filter({has:page.locator('input[name="shift_id"][value="'+shiftId+'"]')})
   .filter({has:page.locator('select[name="replacement_user_id"]')})
  const choices=futureForm.locator('select[name="replacement_user_id"]')
  await choices.waitFor({state:'attached'})
  assert.equal(await choices.locator('option[value="'+candidateId+'"]').textContent(),'Future cover fixture')
  assert.equal(await page.locator('form').filter({has:page.locator('input[name="shift_id"][value="'+historicalShift.id+'"]')})
   .locator('select[name="replacement_user_id"]').count(),0)
  assert.deepEqual([...new Set(candidateReads.map(([key,id])=>key+':'+id))].sort(),
   ['upt_shift_change_candidates:'+shiftId,'upt_swap_candidates:'+shiftId],
   'keep the past shift visible but never send customer-visible candidate reads for it')
  assert.equal(writes,0)
  console.log('PASS workplace shift read failures recover on the same event/workplace',locale,mobile?'mobile':'desktop')

  const card=page.locator('#workplace-'+postId)
  const staffing=page.locator('[data-workplace-staffing-load-failure]')
  const capacity=card.locator('[data-workplace-capacity]')
  const noCrew=card.locator('[data-workplace-no-crew]')
  const noResponsible=card.locator('[data-workplace-no-responsible]')
  const responsibleCoverage=card.locator('[data-workplace-responsible-coverage]')
  const roleShift=card.getByText('Historical fixture shift',{exact:false}).first()
  for(const [role,initial] of [['admin','shift-error'],['responsible_lead','malformed-shifts'],['staff','shift-error'],['admin','null-shift-row'],['responsible_lead','null-shift-row'],['staff','null-shift-row']]){
   isAdmin=role==='admin'
   isResponsible=role==='responsible_lead'
   healthyResponsible=role!=='staff'
   stage=initial
   await evidence?.start(page)
   await page.goto(url,{waitUntil:'domcontentloaded'})
   await staffing.getByRole('status').getByText(staffingWarning,{exact:true}).waitFor()
   await card.getByText(work.name,{exact:true}).waitFor()
   await verified.waitFor({state:'attached'})
   assert.equal(await capacity.count(),0,'unknown staffing cannot render a status')
   assert.equal(await noCrew.count(),0,'unknown shifts are not an empty crew')
   assert.equal(await roleShift.count(),0)
   assert.equal(await page.getByText('PRIVATE diagnostic',{exact:false}).count(),0)
   if(healthyResponsible){
    assert.equal(await noResponsible.count(),0)
    await card.getByText(profile.full_name,{exact:false}).first().waitFor()
   }
   await evidence?.finish(page)
   stage='empty-shifts'
   await evidence?.start(page)
   await staffing.getByRole('link',{name:retry,exact:true}).click()
   await noCrew.waitFor()
   assert.equal(await staffing.count(),0,'a confirmed empty response is distinguishable')
   await capacity.waitFor()
   assert.equal(page.url(),url)
   await evidence?.finish(page)
   stage=''
   await page.reload({waitUntil:'domcontentloaded'})
   await roleShift.waitFor()
   assert.equal(await noCrew.count(),0)
   assert.equal(await staffing.count(),0)
   console.log('PASS primary shift recovery, confirmed empty and loaded',role,locale,mobile?'mobile':'desktop')
  }
  for(const [role,failure] of [['admin','assignment-error'],['responsible_lead','upt_responsible_event_members'],['admin','null-assignment-row'],['responsible_lead','null-assignment-row']]){
   isAdmin=role==='admin'
   isResponsible=!isAdmin
   healthyResponsible=true
   stage=failure
   await page.goto(url,{waitUntil:'domcontentloaded'})
   await staffing.getByRole('status').getByText(staffingWarning,{exact:true}).waitFor()
   await capacity.waitFor()
   await roleShift.waitFor()
   assert.equal(await noResponsible.count(),0)
   if(isAdmin)assert.equal(await responsibleCoverage.count(),0)
   stage=''
   await staffing.getByRole('link',{name:retry,exact:true}).click()
   await responsibleCoverage.waitFor()
   assert.equal(await staffing.count(),0)
   assert.equal(page.url(),url)
   console.log('PASS partial staffing data keeps confirmed planning',role,locale,mobile?'mobile':'desktop')
  }
  isAdmin=true
  isResponsible=false
  stage='shift-error'
  const officeUrl=origin+'/portals/administration/modules/workplaces'+new URL(url).search
  await page.goto(officeUrl,{waitUntil:'domcontentloaded'})
  await staffing.getByRole('status').getByText(staffingWarning,{exact:true}).waitFor()
  assert.equal(await capacity.count(),0)
  assert.equal(await noCrew.count(),0)
  const inventory=card.locator('a[href^="/portals/administration/modules/inventory"]')
  await inventory.waitFor()
  assert.equal(new URL(await inventory.getAttribute('href'),origin).searchParams.get('workplace'),postId)
  stage=''
  await staffing.getByRole('link',{name:retry,exact:true}).click()
  await roleShift.waitFor()
  assert.equal(await staffing.count(),0)
  assert.equal(page.url(),officeUrl)
  assert.equal(writes,0)
  console.log('PASS Administration workplace recovery remains in its portal',locale,mobile?'mobile':'desktop')
 }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser.close();await new Promise(r=>server.close(r))}
