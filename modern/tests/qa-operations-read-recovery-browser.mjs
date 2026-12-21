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
const two='d4e22682-f91f-4d6e-85ea-677123ef9161', unavailable='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const record=(id,name)=>({id,name,status:'published',start_at:new Date(Date.now()-3600000).toISOString(),end_at:new Date(Date.now()+3600000).toISOString()})
const events=[record(one,'Synthetic Alpha'),record(two,'Synthetic Beta')]
const workplace='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const staff='6ebe57fe-949f-4e31-bb5f-da5b0456de88'
const foreignWorkplace='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d'
const ownShift='7de0be88-5a20-49bb-b37a-73e4a31aea7c'
const ownSession='73ebf5c1-bc60-48b3-aeb4-2a5016763c16'
const stopCopy={nl:'Stopuren aangevraagd',fr:'Heure de fin demandée',en:'Stop time requested',de:'Endzeit angefordert'}
const alertNotice={
 nl:'Operationele controles konden niet worden geladen. Probeer opnieuw.',
 en:'Operational alerts could not be loaded. Try again.',
 fr:'Impossible de charger les alertes opérationnelles. Réessayez.',
 de:'Operative Warnungen konnten nicht geladen werden. Erneut versuchen.',
}
const workReadsOnly=process.env.UPT_OPERATIONS_INITIAL_ONLY
const scopeRowsOnly=process.env.UPT_OPERATIONS_SCOPE_ROWS_ONLY==='1'
if(workReadsOnly)assert.ok(['events','scope','pauses'].includes(workReadsOnly),'choose one initial read fixture')
const initialBefore=process.env.UPT_OPERATIONS_INITIAL_BEFORE==='1'
const dashboardOnly=process.env.UPT_OPERATIONS_DASHBOARD_ONLY==='1'
const dashboardNotice={
 nl:'Niet alle ritgegevens konden worden geladen. De getoonde ritgegevens zijn wel beschikbaar.',
 en:'Some trip details could not be loaded. The displayed trip details are still available.',
 fr:'Certaines données des trajets sont indisponibles. Les trajets affichés restent consultables.',
 de:'Einige Fahrtdaten konnten nicht geladen werden. Die angezeigten Fahrtdaten sind weiterhin verfügbar.',
}
const decisionOnly=process.env.UPT_OPERATIONS_DECISION_ONLY==='1'
const decisionCheck={nl:'Status controleren',en:'Check status',fr:'Vérifier le statut',de:'Status prüfen'}
const directoryOnly=process.env.UPT_OPERATIONS_DIRECTORY_ONLY==='1'
const directoryBefore=process.env.UPT_OPERATIONS_DIRECTORY_BEFORE==='1'
const directoryNotice={
 nl:'Niet alle personeelsgegevens konden worden geladen. Probeer opnieuw vóór je een onbekend personeelslid beoordeelt.',
 en:'Some staff details could not be loaded. Retry before reviewing an unidentified staff member.',
 fr:'Certaines données du personnel sont indisponibles. Réessayez avant de traiter la demande d’une personne non identifiée.',
 de:'Einige Personaldaten konnten nicht geladen werden. Versuche es erneut, bevor du eine unbekannte Person beurteilst.',
}
const alertCountsOnly=process.env.UPT_OPERATIONS_ALERT_COUNTS_ONLY==='1'
const alertCountsCopy={
 nl:['Bezettingscijfers niet bevestigd.','Pauzeduur of grens niet bevestigd.','Tijd na het geplande einde niet bevestigd.'],
 en:['Staffing figures not confirmed.','Break duration or limit not confirmed.','Time past scheduled end not confirmed.'],
 fr:['Effectifs non confirmés.','Durée ou limite de pause non confirmée.','Durée après la fin prévue non confirmée.'],
 de:['Personalzahlen nicht bestätigt.','Pausendauer oder Grenzwert nicht bestätigt.','Zeit nach dem geplanten Ende nicht bestätigt.'],
}
const alertsOnly=process.env.UPT_OPERATIONS_ALERTS_ONLY==='1'
const alertsBefore=process.env.UPT_OPERATIONS_ALERTS_BEFORE==='1'
const liveOnly=process.env.UPT_OPERATIONS_LIVE_ONLY==='1'
const liveBefore=process.env.UPT_OPERATIONS_LIVE_BEFORE==='1'
const crewLiveNotice={
 nl:['Live personeelstatus kon niet worden geladen. Probeer opnieuw.','Live pauzestatus kon niet worden geladen. Probeer opnieuw.'],
 en:['Live staff status could not be loaded. Try again.','Live break status could not be loaded. Try again.'],
 fr:['Le statut du personnel en direct n’a pas pu être chargé. Réessayez.','Le statut des pauses en direct n’a pas pu être chargé. Réessayez.'],
 de:['Der Live-Personalstatus konnte nicht geladen werden. Versuche es erneut.','Der Live-Pausenstatus konnte nicht geladen werden. Versuche es erneut.'],
}
const approvalsOnly=process.env.UPT_OPERATIONS_PENDING_ONLY==='1'
const approvalRecoveryOnly=process.env.UPT_OPERATIONS_PENDING_RECOVERY_ONLY==='1'
const approvalQueueNotice={
 nl:'Goedkeuringsaanvragen konden niet worden geladen. Probeer opnieuw.',
 en:'Approval requests could not be loaded. Try again.',
 fr:'Impossible de charger les demandes d’approbation. Réessayez.',
 de:'Anfragen zur Genehmigung konnten nicht geladen werden. Versuche es erneut.',
}
const emptyOperations={
 nl:'Er is momenteel geen actieve evenement-, opbouw- of afbouwshift.',
 fr:'Aucun service d’événement, de montage ou de démontage n’est en cours.',
 en:'There is no active event, setup or teardown shift.',
 de:'Aktuell läuft keine Veranstaltungs-, Aufbau- oder Abbauschicht.',
}
const reproduceApprovalField=process.env.UPT_OPERATIONS_APPROVAL_FIELD_BEFORE==='1'
const approvalFieldCopy={
 nl:['Reden voor afwijzing','Alleen verplicht als je de aanvraag afwijst.'],
 en:['Reason for rejection','Only required if you reject the request.'],
 fr:['Motif du refus','Obligatoire uniquement si vous refusez la demande.'],
 de:['Ablehnungsgrund','Nur erforderlich, wenn du den Antrag ablehnst.'],
}
const earlierRequestAt=new Date(Date.now()-60000).toISOString()
const fixtureApprovals=kind=>[
 ...Array.from({length:101},(_,index)=>({id:kind+'-done-'+index,event_id:two,user_id:staff,workplace_id:workplace,status:'approved',
  requested_at:new Date(Date.now()-(index+1)*100).toISOString(),reviewer_kind:'responsible'})),
 {id:kind+'-earlier-pending',event_id:two,user_id:staff,workplace_id:workplace,status:'pending',
  requested_at:earlierRequestAt,shift_id:null,reviewer_kind:'responsible'},
]
const earlyReview={id:'5456fe82-5d28-430b-a0a2-b9745c756ca9',status:'pending',user_id:staff,shift_id:ownShift,
 work_session_id:ownSession,reason:'Synthetic Early',requested_start:'2026-12-05T05:10:00Z',
 scheduled_start:'2026-12-05T06:00:00Z',created_at:'2026-12-05T05:10:00Z',adjusted_start:null}
const earlyOnly=process.env.UPT_OPERATIONS_EARLY_ONLY==='1'
const earlyBefore=process.env.UPT_OPERATIONS_EARLY_BEFORE==='1'
const earlyNotice={
 nl:'Vroegstarts konden niet worden geladen.',
 en:'Early starts could not be loaded.',
 fr:'Les débuts anticipés n’ont pas pu être chargés.',
 de:'Frühstarts konnten nicht geladen werden.',
}
const labels={
 nl:['Werkgegevens konden niet worden geladen. Probeer opnieuw.','Opnieuw proberen'],
 fr:['Les données de travail n’ont pas pu être chargées. Réessayez.','Réessayer'],
 en:['Work data could not be loaded. Try again.','Try again'],
 de:['Arbeitsdaten konnten nicht geladen werden. Versuche es erneut.','Erneut versuchen'],
}
const requestedLocale=process.env.UPT_OPERATIONS_LOCALE
if(requestedLocale)assert.ok(Object.hasOwn(labels,requestedLocale),'choose one supported Operations language')
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'operations-read-recovery-routed',
 tracked:['app/(app)/operations/operations-workspace.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const before=process.env.UPT_OPERATIONS_WORK_BEFORE==='1'
 for(const [locale,[failed,retry]] of Object.entries(labels)){
  if(requestedLocale&&locale!==requestedLocale)continue
  if(earlyBefore&&locale!=='nl')continue
  await Promise.all(((before||liveBefore||alertsBefore||directoryBefore||initialBefore||earlyBefore)?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let role='admin', outage='',checkApprovals=false,earlyReads=0,liveFixture=liveOnly,directoryFixture=false,dashboardFixture=false,personalPauseFixture=false
    const changes=[],reviewReads=[],directoryCalls=[],dashboardCalls=[],decisions=[],decisionReads=[]
    let decisionMode='', decisionRead='', initialReads=0
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(scopeRowsOnly&&(
       (outage==='bad-event-row'&&key==='events'&&loc.searchParams.get('select')==='*'&&loc.searchParams.has('start_at'))||
       (outage==='bad-workplace-row'&&key==='workplaces'&&loc.searchParams.get('select')==='*')||
       (outage==='bad-responsible-row'&&key==='responsible_assignments'&&loc.searchParams.get('select')==='event_id,workplace_id'&&loc.searchParams.has('event_id'))
     ))return r.fulfill({status:200,json:[null],headers})
     if(workReadsOnly&&(
      (outage==='initial-events'&&key==='events'&&loc.searchParams.get('select')==='*'&&loc.searchParams.has('start_at'))||
      (outage==='initial-scope'&&key==='responsible_assignments'&&loc.searchParams.get('select')==='event_id'&&loc.searchParams.has('event_id'))||
      (outage==='initial-pauses'&&key==='break_sessions'&&loc.searchParams.get('select')==='*'&&loc.searchParams.has('user_id'))
     )){initialReads++;return}

     if(key==='time_review_requests'&&loc.searchParams.get('status')==='eq.pending'){
      earlyReads++
      if(outage==='early-hang')return
      if(outage==='early-null')return r.fulfill({status:200,json:null,headers})
      if(outage==='early-envelope')return r.fulfill({status:200,json:{unexpected:true},headers})
      if(outage==='early-invalid')return r.fulfill({status:200,json:[{...earlyReview,requested_start:'invalid time'}],headers})
      if(outage==='early-duplicate')return r.fulfill({status:200,json:[earlyReview,earlyReview],headers})
      if(outage==='early-empty')return r.fulfill({status:200,json:[],headers})
      if(outage==='early-error')return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      if(outage==='early-ready')return r.fulfill({status:200,json:[earlyReview],headers})
     }
     if(dashboardFixture&&key==='upt_driver_dashboard'){
      const id=r.request().postDataJSON()?.p_event
      dashboardCalls.push(id)
      if(id===two&&outage==='dashboard-hang')return
      if(id===two&&outage==='dashboard-error')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      const json=id===one||id===two?[{user_id:staff,driver_name:id===one?'Synthetic Driver A':'Synthetic Driver B',driving:true}]:[]
      return r.fulfill({status:200,json,headers})
     }
     if(['upt_visible_operational_profiles','upt_responsible_crew_directory'].includes(key)){
      const scopes=r.request().postDataJSON()
      directoryCalls.push({key,scopes})
      if(outage==='directory-hang')return
      if(outage==='directory-error')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      if(directoryFixture)return r.fulfill({status:200,json:[{id:staff,full_name:'Synthetic Staff Name',phone_number:null,profile_photo_url:null}],headers})
     }
     if((key==='upt_manager_live_sessions'&&outage==='manager-hang')||(key==='upt_operational_alerts'&&outage==='alerts-hang'))return
     if(outage==='invalid-session'&&key==='work_sessions'&&loc.searchParams.get('ended_at')==='is.null')
      return r.fulfill({status:200,json:{id:ownSession,event_id:two,user_id:actorId,started_at:events[1].start_at,ended_at:events[1].end_at},headers})
     if(outage==='no-active-event'&&key==='events'&&loc.searchParams.get('select')==='*'&&loc.searchParams.has('start_at'))
      return r.fulfill({status:200,json:[],headers})
     if(key==='check_ins'&&loc.searchParams.get('status')==='eq.pending'){
      if(outage==='pending-hang')return
      if(outage==='pending-incomplete')return r.fulfill({status:200,json:{unexpected:true},headers})
     }
     if(alertCountsOnly&&key==='upt_operational_alerts'){
      const fixture={event_id:two,workplace_id:workplace,shift_id:null,user_id:null,detected_at:events[1].start_at,
       planned_start:events[1].start_at,planned_end:events[1].end_at,active_staff:null,minimum_staff:null,observed_minutes:null,threshold_minutes:null}
      const staffing=outage==='confirmed-counts'?{active_staff:0,minimum_staff:2}:{}
      const durations=outage==='confirmed-counts'?{observed_minutes:72,threshold_minutes:70}:{}
      return r.fulfill({status:200,json:[
       {...fixture,...staffing,kind:'understaffed',id:'synthetic-staffing'},
       {...fixture,...durations,kind:'long-break',id:'synthetic-break'},
       {...fixture,kind:'shift-overrun',id:'synthetic-overtime'},
      ],headers:{...headers,'content-range':'0-2/3','access-control-expose-headers':'Content-Range'}})
     }
     if(key==='upt_operational_alerts'&&outage==='alerts-unreadable')
      return r.fulfill({status:200,json:[null],headers:{...headers,'content-range':'0-0/1','access-control-expose-headers':'Content-Range'}})
     if(key==='upt_operational_alerts'&&liveFixture&&outage!=='alerts'){
      const notice={id:'synthetic-stock-alert',kind:'inventory-low',event_id:two,workplace_id:workplace,shift_id:null,user_id:null,
       detected_at:events[1].start_at,planned_start:null,planned_end:null,active_staff:null,minimum_staff:null,observed_minutes:null,threshold_minutes:null}
      return r.fulfill({status:200,json:[notice],headers:{...headers,'content-range':'0-0/1','access-control-expose-headers':'Content-Range'}})
     }
     if((key==='events'&&outage==='events'&&loc.searchParams.get('select')==='*'&&loc.searchParams.has('start_at'))||
       (key==='responsible_assignments'&&outage==='scope'&&loc.searchParams.get('select')==='event_id'&&loc.searchParams.has('event_id'))||
       (key==='upt_shift_handovers'&&outage==='handover')||
       (key==='upt_manager_live_sessions'&&outage==='manager')||
       (key==='break_sessions'&&outage==='live-breaks'&&loc.searchParams.has('work_session_id'))||
       (key==='upt_operational_alerts'&&outage==='alerts')||
       (key==='check_ins'&&outage==='review'&&loc.searchParams.get('status')==='eq.pending')||
       (key==='break_sessions'&&outage==='pause'&&loc.searchParams.get('select')==='*'&&loc.searchParams.has('user_id')))
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(['PATCH','PUT','DELETE'].includes(method)||(method==='POST'&&(!loc.pathname.includes('/rpc/')||/^upt_decide_check_|^upt_admin_review_early_start$/.test(key))))changes.push(key)
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null},{portal:'events',role:'event_responsible',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='responsible_assignments'?[{event_id:two,workplace_id:workplace}]:
      ((checkApprovals&&role==='staff')||liveFixture||personalPauseFixture)&&key==='shifts'?[{id:ownShift,user_id:actorId,event_id:two,workplace_id:workplace,status:'active',
       confirmed_at:events[1].start_at,scheduled_start:events[1].start_at,scheduled_end:events[1].end_at}]:
      ((checkApprovals&&role==='staff')||liveFixture||personalPauseFixture)&&key==='work_sessions'?[{id:ownSession,user_id:actorId,event_id:two,shift_id:ownShift,started_at:events[1].start_at,ended_at:null}]:
      liveFixture&&key==='upt_shift_handovers'?[{id:unavailable,event_id:two,workplace_id:workplace,status:'ready',
       outgoing_responsible_id:staff,incoming_responsible_id:actorId,outgoing_name:'Synthetic colleague',incoming_name:'Fictieve medewerker',
       open_task_ids:[],open_incident_ids:[],equipment_notes:null,notes:null,
       created_at:events[1].start_at,updated_at:events[1].start_at,ready_at:events[1].start_at,accepted_at:null}]:
      liveFixture&&key==='upt_manager_live_sessions'?[{session_id:ownSession,event_id:two,user_id:actorId,workplace_name:'Fixture post B',started_at:events[1].start_at},
       {session_id:unavailable,event_id:one,user_id:staff,workplace_name:'Synthetic outside scope',started_at:events[0].start_at}]:
      (liveFixture||personalPauseFixture)&&key==='break_sessions'&&loc.searchParams.get('work_session_id')==='eq.'+ownSession?
       outage==='stale-personal-pause'||outage==='verified-personal-pause'
        ?{id:'acbb14b7-7200-460e-97ed-c5390dbf18d8',user_id:actorId,work_session_id:outage==='stale-personal-pause'?unavailable:ownSession,
         started_at:events[1].start_at,ended_at:null}:null:
      liveFixture&&key==='break_sessions'&&loc.searchParams.get('work_session_id')?.startsWith('in.')?[{work_session_id:ownSession,ended_at:null}]:
      key==='workplaces'?[{id:workplace,event_id:two,name:'Fixture post B'}]:
      key==='events'?events:[]
     if(checkApprovals&&['check_ins','check_outs'].includes(key)){
      const selectedStatus=loc.searchParams.get('status')?.replace(/^eq\./,'')
      const userFilter=loc.searchParams.get('user_id')
      const workplaceFilter=loc.searchParams.get('workplace_id')
      const reviewerFilter=loc.searchParams.get('or')
      const order=loc.searchParams.get('order')
      reviewReads.push({key,selectedStatus,userFilter,workplaceFilter,reviewerFilter,order})
      const offset=Number(loc.searchParams.get('offset')||'0'),limit=Number(loc.searchParams.get('limit')||'1000')
      const kind=key==='check_ins'?'in':'out'
      const rows=fixtureApprovals(kind)
      if(role==='staff')rows.push({...rows.at(-1),id:kind+'-own',user_id:actorId,shift_id:ownShift,
      work_session_id:ownSession,status:kind==='in'?'approved':'pending'})
      if(role==='responsible_lead'){
       rows.push({...rows.at(-1),id:kind+'-admin-pending',reviewer_kind:'admin'})
       rows.push({...rows.at(-2),id:kind+'-foreign-workplace-pending',workplace_id:foreignWorkplace})
      }
      json=rows.filter(row=>
       (!selectedStatus||row.status===selectedStatus)&&
       (!userFilter||(userFilter.startsWith('eq.')?row.user_id===userFilter.slice(3):row.user_id!==userFilter.slice(4)))&&
       (!workplaceFilter||workplaceFilter.includes(row.workplace_id))&&
       (!reviewerFilter||row.reviewer_kind!=='admin')).slice(offset,offset+limit)
     }
     if(decisionOnly&&method==='POST'&&/^upt_decide_check_(in|out)$/.test(key)){
      const args=r.request().postDataJSON()
      decisions.push([key,args])
      const id=args.p_check_in??args.p_check_out
      if(decisionMode==='rejected')return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      const receipt=decisionMode==='exact'?id:decisionMode==='wrong'?unavailable:null
      return r.fulfill({status:200,body:JSON.stringify(receipt),contentType:'application/json',headers})
     }
     if(decisionOnly&&['check_ins','check_outs'].includes(key)&&loc.searchParams.has('id')){
      const id=key==='check_ins'?'in-earlier-pending':'out-earlier-pending'
      decisionReads.push([key,loc.searchParams.get('id'),loc.searchParams.get('user_id'),loc.searchParams.get('event_id'),loc.searchParams.get('workplace_id')])
      json={id,user_id:decisionRead==='wrong'?actorId:staff,event_id:two,workplace_id:workplace,shift_id:null,
       requested_at:decisionRead==='stale'?new Date(Date.parse(earlierRequestAt)+1).toISOString():earlierRequestAt,
       status:decisionRead==='wrong'||decisionRead==='stale'?'pending':decisionRead}
     }
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const goto=url=>page.goto(url,{waitUntil:'domcontentloaded'}), touch=target=>mobile?target.tap():target.click()
    const query='?event='+two+'&workplace='+workplace+'&handover='+unavailable
    const target=origin+'/operations'+query
    const office=origin+'/portals/administration/modules/operations'+query
    const start=async path=>{await evidence?.start(page);await goto(path)}
    if(alertCountsOnly){
     for(const path of [target,office]){
      outage='unknown-counts'
      await start(path)
      const board=page.locator('[data-operations-alerts]')
      for(const copy of alertCountsCopy[locale])await board.getByText(copy,{exact:false}).waitFor()
      assert.doesNotMatch(await board.innerText(),/0\s*\/\s*0|0\s*min.*70\s*min/)
      outage='confirmed-counts'
      await goto(path)
      await board.getByRole('article').filter({hasText:/0\s*\/\s*2/}).waitFor()
      await board.getByRole('article').filter({hasText:/72.*70/}).waitFor()
      assert.equal(await board.getByText(alertCountsCopy[locale][0],{exact:true}).count(),0)
      assert.equal(await board.getByText(alertCountsCopy[locale][1],{exact:true}).count(),0)
      assert.equal(page.url(),path)
      console.log(locale,mobile?'mobile':'desktop',new URL(path).pathname,'confirmed and unavailable Operations counts')
     }
     assert.deepEqual(changes,[])
     return
    }
    const checkEarly=async()=>{
     await page.clock.install()
     for(const [earlyFailure,path] of [['early-hang',target],['early-error',office],['early-null',target],['early-envelope',office],['early-invalid',target],['early-duplicate',office]]){
      if(earlyBefore&&earlyFailure!=='early-null')continue
      outage=earlyFailure
      const previousReads=earlyReads
      await Promise.all([
       page.waitForRequest(req=>req.url().includes('/rest/v1/time_review_requests')&&req.method()==='GET'),
       goto(path),
      ])
      for(let i=0;i<30&&earlyReads===previousReads;i++)await new Promise(r=>setTimeout(r,25))
      assert.equal(earlyReads,previousReads+1)
      if(earlyFailure==='early-hang')await page.clock.fastForward(8000)
      if(earlyBefore){
       await page.locator('#tijdcorrecties').waitFor()
       await page.locator('section').filter({has:page.getByRole('heading',{name:'Tijdcorrectie — vroegstartcontrole',exact:true})}).getByRole('paragraph').waitFor()
       assert.equal(await page.locator('[data-operations-read-retry="early-reviews"]').count(),0)
       assert.deepEqual(changes,[])
       console.log('REPRO: early-start list presents unconfirmed null as a confirmed empty list')
       return
      }
      const panel=page.locator('[data-operations-read-retry="early-reviews"]')
      const retryEarly=panel.getByRole('link',{name:retry,exact:true})
      await panel.getByRole('status').filter({hasText:earlyNotice[locale]}).waitFor()
      await page.locator('#tijdcorrecties').waitFor()
      await page.locator('#excel-export').waitFor()
      assert.equal(await panel.getByText('PRIVATE diagnostic').count(),0)
      assert.equal(await page.locator('article').filter({hasText:'Synthetic Early'}).count(),0)
      assert.equal(page.url(),path)
      outage='early-ready'
      await touch(retryEarly)
      await page.locator('article').filter({hasText:'Synthetic Early'}).waitFor()
      assert.equal(page.url(),path)
      assert.equal(await panel.count(),0)
      assert.equal(earlyReads,previousReads+2)
      assert.deepEqual(changes,[])
      console.log('PASS isolated early-start list recovery leaves other Operations controls open',earlyFailure,locale,mobile?'mobile':'desktop')
     }
     outage='early-empty'
     await goto(office)
     await page.locator('#tijdcorrecties').waitFor()
     await page.locator('[data-early-start-reviews]').getByRole('paragraph').waitFor()
     assert.equal(await page.url(),office)
     assert.equal(await page.locator('[data-operations-read-retry="early-reviews"]').count(),0)
     assert.equal(await page.locator('article').filter({hasText:'Synthetic Early'}).count(),0)
     assert.deepEqual(changes,[])
    }
    if(earlyOnly){
     await evidence?.start(page)
     await checkEarly()
     await evidence?.finish(page)
     return
    }
    if(scopeRowsOnly){
     for(const [failure,kind,path,actorRole] of [
      ['bad-event-row','operations',office,'admin'],
      ['bad-workplace-row','operations',office,'admin'],
      ['bad-responsible-row','scope',target,'responsible_lead'],
     ]){
      outage=failure
      role=actorRole
      await start(path)
      const block=page.locator('[data-operations-read-retry="'+kind+'"]')
      await block.getByText(failed,{exact:true}).waitFor()
      assert.equal(page.url(),path)
      outage=''
      await touch(block.getByRole('link',{name:retry,exact:true}))
      await page.locator('main h1').first().waitFor()
      await block.waitFor({state:'hidden'})
      assert.equal(page.url(),path)
      assert.deepEqual(changes,[])
      await evidence?.finish(page)
      console.log('PASS unusable Operations directory row recovers on the same screen',failure,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(workReadsOnly){
     for(const [failure,kind,path,actorRole] of [
      ['initial-events','operations',office,'admin'],
      ['initial-scope','scope',target,'responsible_lead'],
      ['initial-pauses','operations',target,'responsible_lead'],
     ]){
      if(failure!=='initial-'+workReadsOnly)continue
      outage=failure;role=actorRole;initialReads=0;personalPauseFixture=failure==='initial-pauses'
      await start(path)
      const block=page.locator('[data-operations-read-retry="'+kind+'"]')
      if(initialBefore){
       await assert.rejects(block.waitFor({timeout:5000}),/Timeout/)
       assert.ok(initialReads>0,'must reach the deliberately stalled read')
       assert.equal(page.url(),path)
       console.log('REPRO initial operational read waits without same-page recovery',failure)
       return
      }
      await block.getByText(failed,{exact:true}).waitFor({timeout:6500}).catch(async error=>{
       throw new Error(failure+' '+initialReads+' stalled reads '+page.url()+' '+(await page.locator('main').allTextContents()).join(' ').slice(0,200),{cause:error})
      })
      assert.equal(initialReads,1)
      assert.equal(page.url(),path)
      outage=''
      await touch(block.getByRole('link',{name:retry,exact:true}))
      await page.locator('main h1').first().waitFor()
      assert.equal(page.url(),path)
      if(workReadsOnly==='pauses'){
       await page.locator('[data-action="break-start"]').waitFor()
       outage='stale-personal-pause'
       await goto(path)
       await block.getByText(failed,{exact:true}).waitFor()
       assert.equal(await page.locator('[data-action="break-stop"]').count(),0)
       outage='verified-personal-pause'
       await touch(block.getByRole('link',{name:retry,exact:true}))
       await page.locator('[data-action="break-stop"]').waitFor()
       assert.equal(await page.locator('[data-action="break-start"]').count(),0)
       assert.equal(page.url(),path)
      }
      assert.deepEqual(changes,[])
      await evidence?.finish(page)
      console.log('PASS initial work read recovers in the same portal',failure,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(decisionOnly){
     checkApprovals=true
     for(const [roleName,dst] of [['responsible_lead',target],['admin',office]]){
      role=roleName
      decisions.length=decisionReads.length=0
      await start(dst)
      for(const [kind,approve] of [['in',true],['out',false]]){
       const id=kind+'-earlier-pending'
       const row=page.locator('#operations-approval-'+id)
       const button=row.locator(`[data-action="${kind}-${approve?'approve':'reject'}"]`)
       const review=row.getByRole('button',{name:decisionCheck[locale],exact:true})
       const input=row.getByRole('textbox'), notes='Synthetic rejection reason'
       const feedback=state=>row.locator('[data-attendance-feedback="'+state+'"]').waitFor()
       if(!approve)await input.fill(notes)
       decisionMode=approve?'missing':'wrong'
       const before=decisions.length
       await touch(button)
       await feedback('unknown')
       assert.equal(await button.isDisabled(),true)
       if(!approve)assert.equal(await input.inputValue(),notes)
       const expected=['upt_decide_check_'+kind,{['p_check_'+kind]:id,p_approve:approve,...(approve?{}:{p_notes:notes})}]
       assert.deepEqual(decisions.slice(before),[expected])
       decisionRead='wrong'
       await touch(review)
       await review.waitFor()
       await page.locator('[data-action="attendance-recheck"]:enabled').waitFor()
       assert.equal(await button.isDisabled(),true)
       decisionRead='stale'
       await touch(review)
       await review.waitFor()
       await page.locator('[data-action="attendance-recheck"]:enabled').waitFor()
       assert.equal(await button.isDisabled(),true)
       if(!approve)assert.equal(await input.inputValue(),notes)
       decisionRead=approve?'pending':'rejected'
       await touch(review)
       await feedback(decisionRead)
       assert.deepEqual(decisions.slice(before),[expected])
       assert.deepEqual(decisionReads.slice(-3),Array(3).fill([kind==='in'?'check_ins':'check_outs','eq.'+id,'eq.'+staff,'eq.'+two,'eq.'+workplace]))
       if(approve){
        decisionMode='rejected'
        await touch(button)
        await feedback('failed')
        assert.doesNotMatch(await row.textContent(),/PRIVATE/)
        decisionMode='exact'
        await touch(button)
        await feedback('approved')
        assert.deepEqual(decisions.slice(before),[expected,expected,expected])
       }else{
        assert.equal(await input.inputValue(),notes)
       }
       assert.equal(await button.isDisabled(),true)
       assert.equal(page.url(),dst)
      }
      console.log('PASS attendance exact receipt and scoped status recovery',role,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(approvalRecoveryOnly){
     checkApprovals=true
     for(const [failure,path,portalRole] of [['pending-hang',target,'responsible_lead'],['pending-incomplete',office,'admin'],['invalid-session',office,'admin']]){
      role=portalRole
      outage=failure
      liveFixture=failure==='pending-hang'
      await start(path)
      const queueUnavailable=failure!=='invalid-session'
      const banner=page.locator('[data-operations-read-retry="'+(queueUnavailable?'pending-approvals':'operations')+'"]')
      const retryAction=banner.getByRole('link',{name:retry,exact:true})
      await retryAction.waitFor({timeout:9500})
      await banner.getByRole('status').getByText(queueUnavailable?approvalQueueNotice[locale]:failed,{exact:true}).waitFor()
      assert.equal(await page.locator('#operations-approvals').count(),0)
      if(failure==='pending-hang'){
       await page.locator('button[data-action="break-start"]:enabled').waitFor()
       await page.locator('#handover-'+unavailable+' form:has(input[name="handover_id"]) button:enabled').waitFor()
      }else if(queueUnavailable)await page.locator('#excel-export').waitFor()
      else assert.equal(await page.locator('#excel-export').count(),0)
      assert.equal(await page.url(),path)
      outage=''
      await evidence?.finish(page)
      await evidence?.start(page)
      await touch(retryAction)
      await page.locator('#operations-approvals').waitFor()
      await banner.waitFor({state:'detached'})
      assert.equal(page.url(),path)
      assert.deepEqual(changes,[])
      await evidence?.finish(page)
      console.log('PASS operations reads recover on the same route',failure,locale,mobile?'mobile':'desktop')
     }
     role='admin'
     liveFixture=false
     outage='no-active-event'
     await start(office)
     await page.getByRole('status').getByText(emptyOperations[locale],{exact:true}).waitFor()
     assert.equal(await page.locator('#operations-approvals').count(),0)
     assert.equal(await page.locator('[data-operations-read-retry]').count(),0)
     assert.equal(page.url(),office)
     assert.deepEqual(changes,[])
     await evidence?.finish(page)
     console.log('PASS confirmed empty operations localized in the same portal',locale,mobile?'mobile':'desktop')
     return
    }
    const checkLive=async()=>{
     liveFixture=true
     role='responsible_lead'
     const ownControl=page.locator('button[data-action="break-start"]')
     const accept=page.locator('#handover-'+unavailable+' form:has(input[name="handover_id"]) button')
     const crew=page.locator('[data-operations-live-crew]')
     const assertOtherControls=async()=>{
      await ownControl.waitFor({timeout:9500})
      assert.equal(await ownControl.isEnabled(),true)
      await accept.waitFor()
      assert.equal(await accept.isEnabled(),true)
      await page.locator('#operations-approvals').waitFor()
      assert.equal(page.url(),target)
     }
     for(const [failure,kind] of (liveBefore?[['manager','manager'],['live-breaks','breaks']]:[['manager-hang','manager'],['live-breaks','breaks']])){
      outage=failure
      await Promise.all([
       page.waitForRequest(req=>{
        const url=new URL(req.url())
        return url.origin===database&&(kind==='manager'
         ?url.pathname.endsWith('/upt_manager_live_sessions')
         :url.pathname.endsWith('/break_sessions')&&url.searchParams.has('work_session_id'))
       },{timeout:45000}),
       start(target),
      ])
      const panel=page.locator('[data-operations-read-retry="'+kind+'"]')
      await panel.waitFor({timeout:16000})
      if(liveBefore){
       assert.equal(await ownControl.count(),0)
       assert.equal(await accept.count(),0)
       console.log('Reproduced missing personal controls and handover',failure,locale,mobile?'mobile':'desktop')
       continue
      }
      await panel.getByRole('status').getByText(crewLiveNotice[locale][kind==='manager'?0:1],{exact:true}).waitFor()
      await assertOtherControls()
      assert.equal(await crew.locator('article').count(),kind==='manager'?0:1)
      assert.equal(await crew.locator('[data-live-activity]').count(),0,'no guessed activity badge')
      assert.equal(await crew.locator('[data-live-count]').count(),kind==='manager'?0:1,'unknown crew count is not zero')
      assert.equal(await crew.locator('[data-live-empty]').count(),0,'unknown crew is not an empty crew')
      assert.doesNotMatch(await panel.textContent(),/PRIVATE/)
      if(kind==='breaks')assert.doesNotMatch(await crew.textContent(),/Synthetic outside scope/)
      outage=''
      await evidence?.finish(page)
      await evidence?.start(page)
      await touch(panel.getByRole('link',{name:retry,exact:true}))
      await crew.locator('[data-live-activity="break"]').waitFor({timeout:45000})
      await assertOtherControls()
      assert.equal(await panel.count(),0)
      assert.equal(await crew.locator('article').count(),1)
      assert.deepEqual(changes,[])
      await evidence?.finish(page)
      console.log('PASS isolated live crew recovery preserves personal work and incoming handover',failure,locale,mobile?'mobile':'desktop')
     }
    }
    const checkAlerts=async()=>{
     liveFixture=true
     role='responsible_lead'
     const ownControl=page.locator('button[data-action="break-start"]')
     const accept=page.locator('#handover-'+unavailable+' form:has(input[name="handover_id"]) button')
     const panel=page.locator('[data-operations-read-retry="alerts"]')
     const list=page.locator('[data-operations-alerts]')
     for(const failure of (alertsBefore?['alerts']:['alerts','alerts-unreadable','alerts-hang'])){
      outage=failure
      await Promise.all([
       page.waitForRequest(req=>req.url().endsWith('/rpc/upt_operational_alerts'),{timeout:45000}),
       start(target),
      ])
      await panel.waitFor({timeout:17000})
      if(alertsBefore){
       assert.equal(await accept.count(),0)
       assert.equal(await ownControl.count(),0)
       assert.equal(await page.locator('#operations-approvals').count(),0)
       console.log('Reproduced alerts outage hiding other work sections')
       return
      }
      const assertWork=async()=>{
       await ownControl.waitFor()
       await accept.waitFor()
       await page.locator('#operations-approvals').waitFor()
       assert.equal(await ownControl.isEnabled(),true)
       assert.equal(await accept.isEnabled(),true)
       assert.equal(page.url(),target)
      }
      await panel.getByRole('status').getByText(alertNotice[locale],{exact:true}).waitFor()
      await assertWork()
      assert.equal(await list.count(),0,'refresh must not present unverified warnings as a verified list')
      assert.doesNotMatch(await panel.textContent(),/PRIVATE/)
      outage=''
      await evidence?.finish(page)
      await evidence?.start(page)
      await touch(panel.getByRole('link',{name:retry,exact:true}))
      await list.locator('article').getByText('Fixture post B',{exact:true}).waitFor({timeout:45000})
      assert.equal(await panel.count(),0)
      await assertWork()
      assert.deepEqual(changes,[])
      await evidence?.finish(page)
      console.log('PASS isolated warnings outage preserves work controls and confirmed handover',failure,locale,mobile?'mobile':'desktop')
     }
    }
    const checkDirectory=async()=>{
     directoryFixture=true
     liveFixture=true
     checkApprovals=true
     for(const [nextRole,failure,dst] of (directoryBefore?[['responsible_lead','directory-hang',target]]:[['responsible_lead','directory-hang',target],['admin','directory-error',office]])){
      role=nextRole
      outage=failure
      directoryCalls.length=0
      await Promise.all([
       page.waitForRequest(req=>/\/rpc\/upt_(?:responsible_crew_directory|visible_operational_profiles)(\?|$)/.test(req.url()),{timeout:45000}),
       start(dst),
      ])
      const approvals=page.locator('#operations-approvals')
      if(directoryBefore){
       await approvals.waitFor({timeout:5600}).then(()=>assert.fail('expected a directory hang to block work before the fix'),()=>{})
       console.log('Reproduced slow directory preventing the shift approvals from rendering')
       return
      }
      const panel=page.locator('[data-operations-read-retry="directory"]')
      const approval=approvals.locator('#operations-approval-in-earlier-pending')
      const approve=approval.locator('[data-action="in-approve"]')
      await panel.getByRole('status').getByText(directoryNotice[locale],{exact:true}).waitFor()
      await approve.waitFor()
      assert.equal(await approve.isDisabled(),true)
      await approval.getByRole('textbox').fill('Synthetic reason')
      assert.equal(await approval.getByRole('button').last().isDisabled(),true)
      await page.locator('[data-operations-live-crew]').waitFor()
      if(role==='responsible_lead'){
       await page.locator('button[data-action="break-start"]:enabled').waitFor()
       await page.locator('#handover-'+unavailable+' form:has(input[name="handover_id"]) button:enabled').waitFor()
       assert.ok(directoryCalls.every(call=>call.key==='upt_responsible_crew_directory'&&call.scopes?.event_uuid===two&&call.scopes?.workplace_uuid===workplace))
      }else assert.ok(directoryCalls.every(call=>call.key==='upt_visible_operational_profiles'))
      assert.doesNotMatch(await panel.textContent(),/PRIVATE/)
      outage=''
      await touch(panel.getByRole('link',{name:retry,exact:true}))
      await approval.getByText('Synthetic Staff Name',{exact:false}).waitFor()
      await approval.locator('button[data-action="in-approve"]:enabled').waitFor()
      assert.equal(await panel.count(),0)
      assert.equal(page.url(),dst)
      assert.deepEqual(changes,[])
      await evidence?.finish(page)
      console.log('PASS directory outage keeps work usable and holds unidentified approvals',failure,locale,mobile?'mobile':'desktop')
     }
     return
    }
    const checkDashboard=async()=>{
     dashboardFixture=true
     liveFixture=true
     for(const [nextRole,failure,dst] of [['responsible_lead','dashboard-hang',target],['admin','dashboard-error',origin+new URL(office).pathname]]){
      role=nextRole
      outage=failure
      dashboardCalls.length=0
      await start(dst)
      const dashboard=page.locator('[data-operations-driver-dashboard]')
      const recovery=page.locator('[data-operations-read-retry="driver-dashboard"]')
      await recovery.getByRole('status').getByText(dashboardNotice[locale],{exact:true}).waitFor()
      assert.doesNotMatch(await recovery.textContent(),/PRIVATE/)
      await page.locator('#operations-approvals').waitFor()
      assert.equal(page.url(),dst)
      if(role==='responsible_lead'){
       await page.locator('button[data-action="break-start"]:enabled').waitFor()
       await page.locator('#handover-'+unavailable+' form:has(input[name="handover_id"]) button:enabled').waitFor()
       assert.equal(await dashboard.count(),0)
       assert.deepEqual([...new Set(dashboardCalls)],[two])
      }else{
       await dashboard.getByText('Synthetic Driver A',{exact:true}).waitFor()
       assert.equal(await dashboard.getByText('Synthetic Driver B',{exact:true}).count(),0)
       assert.deepEqual(new Set(dashboardCalls),new Set([one,two]))
      }
      outage=''
      await touch(recovery.getByRole('link',{name:retry,exact:true}))
      await dashboard.getByText('Synthetic Driver B',{exact:true}).waitFor()
      await recovery.waitFor({state:'detached'})
      assert.equal(page.url(),dst)
      assert.deepEqual(changes,[])
      await evidence?.finish(page)
      console.log('PASS isolated driver dashboard recovery preserves verified sections',failure,locale,mobile?'mobile':'desktop')
     }
    }
    if(dashboardOnly)return await checkDashboard()
    if(directoryOnly)return await checkDirectory()
    if(alertsOnly)return await checkAlerts()
    if(liveOnly)return await checkLive()
    if(!before){
     checkApprovals=true
     for(const [path,actorRole] of [[target,'admin'],[office,'admin'],[target,'responsible_lead']]){
      role=actorRole
      reviewReads.length=0
      await goto(path)
      await page.locator('#operations-approvals').waitFor()
      await page.locator('#operations-approval-in-earlier-pending [data-action="in-approve"]').waitFor({timeout:4000})
      await page.locator('#operations-approval-out-earlier-pending [data-action="out-approve"]').waitFor({timeout:4000})
      const approvalCards=page.locator('#operations-approvals article')
      assert.equal(await approvalCards.count(),2)
      const [reasonLabel,reasonHelp]=approvalFieldCopy[locale]
      for(const row of await approvalCards.all()){
       const input=row.getByRole('textbox')
       if(reproduceApprovalField){
        assert.equal(await row.locator('label').count(),0)
        assert.equal(await input.getAttribute('aria-describedby'),null)
        continue
       }
       await row.getByRole('textbox',{name:reasonLabel,exact:true}).waitFor()
       await row.getByText(reasonHelp,{exact:true}).waitFor()
       const helpId=await input.getAttribute('aria-describedby')
       assert.ok(helpId)
       assert.equal(await row.locator('[id="'+helpId+'"]').textContent(),reasonHelp)
       const reject=row.getByRole('button').nth(1)
       assert.equal(await reject.isEnabled(),false)
       await input.fill(' ')
       assert.equal(await reject.isEnabled(),false)
       await input.fill('Synthetic reason')
       assert.equal(await reject.isEnabled(),true)
       await input.clear()
       assert.equal(await reject.isEnabled(),false)
      }
      const pending=reviewReads.filter(row=>row.selectedStatus==='pending')
      assert.equal(pending.length,2)
      assert.ok(pending.every(row=>row.order==='requested_at.asc,id.asc'&&row.userFilter==='neq.'+actorId))
      if(actorRole==='responsible_lead')assert.ok(pending.every(row=>row.workplaceFilter==='in.('+workplace+')'&&row.reviewerFilter.includes('reviewer_kind.neq.admin')))
      assert.equal(page.url(),path)
      assert.deepEqual(changes,[])
      console.log('PASS older pending start and stop requests remain actionable',new URL(path).pathname,actorRole,locale,mobile?'mobile':'desktop')
     }
     role='staff'
     reviewReads.length=0
     await goto(target)
     await page.locator('main').getByText(stopCopy[locale],{exact:true}).waitFor()
     assert.equal(await page.locator('main a[href="/qr"]').count(),0,'an already pending stop is not offered a second time')
     assert.equal(await page.locator('#operations-approvals').count(),0)
     assert.equal(reviewReads.length,2)
     assert.ok(reviewReads.every(row=>row.userFilter==='eq.'+actorId))
     assert.deepEqual(changes,[])
     console.log('PASS own approved start and pending stop remain scoped to staff',locale,mobile?'mobile':'desktop')
     checkApprovals=false
     role='admin'
     if(approvalsOnly)return
    }
    if(!before)await checkEarly()
    outage='events'
    await start(target)
    if(before){
     await page.getByText('Werkgegevens konden niet worden geladen. Probeer opnieuw.',{exact:true}).waitFor()
     assert.equal(await page.getByRole('link',{name:retry,exact:true}).count(),0)
     console.log('Reproduced operations read failure yielding instructions with no recovery control')
     role='responsible_lead'
     outage='scope'
     await goto(target)
     await page.waitForURL(/\/events(?:$|\?)/)
     console.log('Reproduced lead falsely redirected to Events on assignment read failure')
     assert.deepEqual(changes,[])
     return
    }
    const recover=async (path,kind)=>{
     const panel=page.locator('[data-operations-read-retry="'+kind+'"]')
     const link=panel.getByRole('link',{name:retry,exact:true})
     await link.waitFor()
     assert.equal(page.url(),path)
     assert.doesNotMatch(await panel.textContent(),/PRIVATE/)
     if(kind==='operations')await panel.getByText(failed,{exact:true}).waitFor()
     if(kind==='handover')await page.locator('main h1').first().waitFor()
     outage=''
     await evidence?.finish(page)
     await evidence?.start(page)
     await touch(link)
     await panel.waitFor({state:'detached'})
     await page.locator('main h1').first().waitFor()
     assert.equal(page.url(),path)
     await evidence?.finish(page)
    }
    await recover(target,'operations')
    outage='events'
    await start(office)
    await recover(office,'operations')
    role='responsible_lead'
    for(const [failure,kind] of [['scope','scope'],['handover','handover'],['manager','manager'],['alerts','alerts'],['pause','operations'],['review','pending-approvals']]){
     outage=failure
     personalPauseFixture=failure==='pause'
     await start(target)
     await recover(target,kind)
    }
    await checkLive()
    await checkAlerts()
    await checkDirectory()
    await checkDashboard()
    assert.deepEqual(changes,[])
    console.log('PASS work hours and shift handover recover on same route',locale,mobile?'mobile':'desktop')
   }finally{await ctx.close()}
  }))
  if(before||liveBefore||alertsBefore||directoryBefore||initialBefore)break
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
