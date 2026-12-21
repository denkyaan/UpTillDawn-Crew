import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {adminAdministrationHref,adminAdministrationLabel} from '../../lib/admin-administration-navigation.ts'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4',eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
const staffId="5c8d4478-71db-4d3e-a9bf-bfc1918c24cd",sheetId="b2750f5e-ca56-4d3e-83cf-63ccaeb2a722";
const event={id:eventId,name:'Fictief evenement',status:'draft',venue:'Fictieve zaal',created_by:actorId,start_at:'2035-01-01T10:00:00Z',end_at:'2035-01-01T12:00:00Z'}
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
const rosterPath=adminAdministrationHref('admin-rosters'), timesheetsPath=adminAdministrationHref('admin-timesheets')
const timesheetReadOnly=process.env.UPT_TIMESHEET_READ_ONLY==='1'
const rosterOnly=process.env.UPT_ROSTER_CATALOGUE_ONLY==='1'
const recoveryOnly=process.env.UPT_ROSTER_RECOVERY_ONLY==='1'
const recoveryPart=process.env.UPT_ROSTER_RECOVERY_PART
const stalledBefore=process.env.UPT_ROSTER_STALLED_BEFORE==='1'
const stalledOnly=stalledBefore||process.env.UPT_ROSTER_STALLED_ONLY==='1'
const malformedOnly=process.env.UPT_ROSTER_MALFORMED_ONLY==='1'
const malformedBefore=malformedOnly&&process.env.UPT_ROSTER_MALFORMED_BEFORE==='1'
const pagingOnly=process.env.UPT_ROSTER_PAGING_ONLY==='1'
const rosterEvidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'administration-roster-routed',
 tracked:['app/(app)/portals/administration/rosters/page.tsx'],
}):null
const permittedId='05574bc2-a83e-4e00-b07a-2d55bb63b374'
const postId='b67211d4-be27-4529-ac55-a699f725bea5'
const draftId='a03ea317-41a3-4ba2-96d2-62910e5d7ccb'
const shiftId='1931c441-028e-46ff-9e83-6216b09097d0'
const catalogueCopy={
 nl:['Evenementen konden niet worden geladen.','Opnieuw proberen','Voorleggen aan Admin','Het gekozen personeelslid of de werkplek is niet meer beschikbaar. Maak een nieuwe keuze.'],
 fr:['Impossible de charger les événements.','Réessayer','Soumettre','Le membre du personnel ou le poste choisi n’est plus disponible. Faites un nouveau choix.'],
 en:['Unable to load events.','Try again','Submit to Admin','The selected staff member or workplace is no longer available. Choose again.'],
 de:['Veranstaltungen konnten nicht geladen werden.','Erneut versuchen','Einreichen','Der gewählte Mitarbeiter oder Arbeitsplatz ist nicht mehr verfügbar. Wähle erneut.'],
}
const recoveryCopy={
 nl:['Roostervoorstellen konden niet worden geladen.','De beschikbare shifts konden niet worden geladen.','Werkposten of personeelsleden konden niet worden geladen.','Opnieuw proberen'],
 fr:['Impossible de charger les propositions de planning.','Impossible de charger les services disponibles.','Impossible de charger les postes ou les membres du personnel.','Réessayer'],
 en:['Could not load roster proposals.','Could not load eligible shifts.','Could not load workplaces or crew members.','Try again'],
 de:['Dienstplanvorschläge konnten nicht geladen werden.','Verfügbare Schichten konnten nicht geladen werden.','Arbeitsplätze oder Mitarbeiter konnten nicht geladen werden.','Erneut versuchen'],
}
const pagingCopy={
 nl:['Vorige','Volgende','Geen voorstellen op deze pagina.'],
 fr:['Précédent','Suivant','Aucune proposition sur cette page.'],
 en:['Previous','Next','No proposals on this page.'],
 de:['Zurück','Weiter','Keine Vorschläge auf dieser Seite.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ((stalledBefore||malformedBefore)?['nl']:['nl','fr','en','de']))for(const mobile of ((stalledBefore||malformedBefore)?[false]:[false,true])){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
  const page=await context.newPage()
  page.setDefaultTimeout(12_000)
  let readCase='',rosterWrites=0,reviewWrites=0,reviewed=false,catalogueOutage=false,restoreStaff=false,catalogueFixture=false,existingShiftFixture=false,pagingFixture=false,failedRosterRead="",malformedRead="",malformedValue=null
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS','access-control-expose-headers':'Content-Range'}
  try{
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   if(stalledOnly)await context.addInitScript(()=>{
    const fetchOriginal=fetch.bind(window),schedule=setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===6200&&window.rosterFixture.key?850:ms,...args)
    const key=sessionStorage.getItem('fixture-roster-resume')===location.pathname+location.search?null:new URL(location.href).searchParams.get('stalled')
    window.rosterFixture={calls:0,aborts:0,key}
    window.fetch=(input,init)=>{
     const url=new URL(input instanceof Request?input.url:String(input),location.href)
     const state=window.rosterFixture
     if(state.key&&url.pathname.endsWith('/'+state.key)&&(state.key!=='events'||url.searchParams.get('select')==='id,name')){
      state.calls++
      const signal=init?.signal||(input instanceof Request?input.signal:null)
      signal?.addEventListener('abort',()=>{state.aborts++},{once:true})
      return new Promise(()=>{})
     }
     return fetchOriginal(input,init)
    }
   })
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
     assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'app/(app)/portals/administration/rosters/page.tsx#createProposal')
     rosterWrites++
     return r.fulfill({status:200,json:{value:['undefined'],refresh:true}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(timesheetReadOnly&&key==='timesheets'){
     const rows=[{id:sheetId,event_id:eventId,user_id:staffId,status:'submitted'}]
     return r.fulfill({status:200,json:readCase==='missing-list'?null:readCase==='empty-with-total'?[]:rows,headers:{...headers,...(readCase==='missing-count'?{}:{'content-range':'0-0/1'})}})
    }
    if(timesheetReadOnly&&key==='upt_administration_timesheet_labels'&&readCase==='missing-labels')
     return r.fulfill({status:200,json:[null],headers})
    if(key==='upt_review_timesheet'){
     assert.deepEqual(r.request().postDataJSON(),{p_timesheet:sheetId,p_approve:true})
     reviewWrites++;reviewed=true
     // The deployed review RPC returns void; PostgREST confirms it with JSON null.
     return r.fulfill({status:200,json:null,headers})
    }
    if(pagingFixture&&key==='admin_roster_proposals'){
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||100)
     const rows=Array.from({length:101},(_,index)=>({
      id:'roster-fixture-'+index,title:index===100?'Fixture oldest proposal':'Fixture current proposal '+index,
      status:index===100?'submitted':'approved',event_id:eventId,created_by:staffId,
      proposed_start:'2035-01-01T10:00:00Z',proposed_end:'2035-01-01T12:00:00Z',
     })).slice(offset,offset+limit)
     const range=(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/101'
     return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':range}})
    }
    if(malformedRead&&key===malformedRead&&(key!=='events'||loc.searchParams.get('select')==='id,name'))
     return r.fulfill({status:200,json:[malformedValue],headers:{...headers,'content-range':'0-0/1'}})
    if(failedRosterRead&&key===failedRosterRead)
     return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
    if(catalogueFixture&&key==='events'&&loc.searchParams.get('select')==='id,name'){
     if(catalogueOutage)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||1000)
     const catalog=Array.from({length:501},(_,n)=>n===500?event:{...event,id:'synthetic-event-'+n,name:'Another event '+n})
     const rows=catalog.slice(offset,offset+limit)
     const range=(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/'+catalog.length
     return r.fulfill({status:200,json:rows,headers:{...headers,'content-range':range}})
    }
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?true:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[event]:
     existingShiftFixture&&key==='admin_roster_proposals'?[{id:draftId,title:'Fixture existing shift proposal',status:'draft',event_id:eventId,proposed_start:'2035-01-01T10:00:00Z',proposed_end:'2035-01-01T12:00:00Z',target_shift_id:shiftId}]:
     existingShiftFixture&&key==='upt_admin_roster_shift_options'?[{id:shiftId,event_id:eventId,scheduled_start:'2035-01-01T10:00:00Z',scheduled_end:'2035-01-01T12:00:00Z'}]:
     catalogueFixture&&key==='admin_roster_proposals'?[{id:draftId,title:'Fixture unavailable crew',status:'draft',event_id:eventId,proposed_start:'2035-01-01T10:00:00Z',proposed_end:'2035-01-01T12:00:00Z',plan_kind:'create',planned_user_id:staffId,planned_workplace_id:postId,planned_role_name:'Crew',planned_shift_kind:'event'}]:
     catalogueFixture&&key==='upt_admin_roster_staff_options'?[{event_id:eventId,user_id:permittedId,full_name:'Fixture available crew'},...(restoreStaff?[{event_id:eventId,user_id:staffId,full_name:'Fixture original crew'}]:[])]:
     catalogueFixture&&key==='upt_admin_roster_workplace_options'?[{event_id:eventId,workplace_id:postId,name:'Fixture post'}]:
     key==='timesheets'?[{id:sheetId,event_id:eventId,user_id:staffId,status:reviewed?'approved':'submitted',submitted_at:'2034-01-03T14:00:00Z',rejection_reason:null,updated_at:'2034-01-03T14:00:00Z'}]:
     key==='upt_administration_timesheet_labels'?[{event_id:eventId,event_name:event.name,user_id:staffId,crew_name:'Fixture medewerker'}]:
     key==='admin_roster_proposals'&&rosterWrites?[{id:'ca33f575-24f3-4f11-829e-8ee3ae3b416e',title:'Fixture roster',status:'draft',event_id:eventId,proposed_start:'2035-01-01T10:00:00Z',proposed_end:'2035-01-01T12:00:00Z'}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers:{...headers,'content-range':key==='timesheets'&&!loc.searchParams.get('select')?.includes('updated_at')?'0-0/26':Array.isArray(json)?(json.length?`0-${json.length-1}/${json.length}`:'*/0'):'0-0/1'}})
   })
   const tap=target=>mobile?target.tap({timeout:15_000}):target.click({timeout:15_000})
   if(malformedOnly){
    existingShiftFixture=true
    catalogueFixture=true
    restoreStaff=true
    const [proposalError,shiftError,candidateError,retry]=recoveryCopy[locale]
    const reads=[
     ['admin_roster_proposals',proposalError,null],
     ['admin_roster_proposals',proposalError,{id:draftId,title:'Malformed proposal',status:'draft',event_id:eventId,proposed_start:'invalid date',proposed_end:'2035-01-01T12:00:00Z'}],
     ['upt_admin_roster_shift_options',shiftError,{id:shiftId,event_id:eventId,scheduled_start:'invalid date',scheduled_end:'2035-01-01T12:00:00Z'}],
     ['upt_admin_roster_staff_options',candidateError,null],
     ['upt_admin_roster_workplace_options',candidateError,{event_id:eventId,workplace_id:postId,name:{invalid:true}}],
     ['events',catalogueCopy[locale][0],{id:eventId,name:null}],
    ]
    await rosterEvidence?.start(page)
    for(const route of [rosterPath,'/portals/administration/rosters']){
     for(const [table,message,value] of (malformedBefore?reads.slice(0,1):reads)){
      malformedRead=table
      malformedValue=value
      const url=origin+route+'?fixture=malformed&page=2'
      await page.goto(url,{waitUntil:'domcontentloaded'})
      const alert=page.getByRole('alert').filter({hasText:message})
      if(malformedBefore){
       // The previous renderer throws before either the heading/form or local recovery can appear.
       await page.waitForTimeout(1200)
       assert.equal(await alert.count(),0)
       assert.equal(await page.locator('select[name="event"]').count(),0)
       console.log('REPRO: a successful transport with a null proposal row crashes the roster')
       break
      }
      await alert.waitFor()
      assert.equal(page.url(),url)
      const draft=page.locator('article').filter({hasText:'Fixture existing shift proposal'})
      assert.equal(await draft.count(),table==='admin_roster_proposals'?0:1)
      assert.equal(await page.locator('select[name="event"]').isDisabled(),table==='events')
      malformedRead=''
      await tap(page.getByRole('link',{name:retry,exact:true}).first())
      await page.getByText('Fixture existing shift proposal',{exact:true}).waitFor()
      assert.equal(page.url(),url)
      assert.equal(await alert.count(),0)
      assert.equal(rosterWrites,0)
     }
     if(malformedBefore)break
     console.log('PASS six malformed roster responses recover in the same portal',route,locale,mobile?'mobile':'desktop')
    }
    await rosterEvidence?.finish(page)
    continue
   }
   if(stalledOnly){
    await rosterEvidence?.start(page)
    existingShiftFixture=true
    catalogueFixture=true
    restoreStaff=true
    const [proposalError,shiftError,candidateError,retry]=recoveryCopy[locale]
    const reads=[['events',catalogueCopy[locale][0]],['admin_roster_proposals',proposalError],['upt_admin_roster_shift_options',shiftError],
     ['upt_admin_roster_staff_options',candidateError],['upt_admin_roster_workplace_options',candidateError]]
    for(const route of [rosterPath,'/portals/administration/rosters']){
     for(const [table,message] of reads){
      const url=origin+route+'?fixture=reads&stalled='+table+'#keep'
      await page.goto(url,{waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>window.rosterFixture.calls>0)
      const alert=page.getByRole('alert').filter({hasText:message})
      if(stalledBefore){
       await page.waitForTimeout(1000)
       assert.equal(await alert.count(),0)
       assert.equal(await page.locator('select[name="event"]').count(),0)
       console.log('REPRO: stalled event read holds the entire roster screen')
       break
      }
      await alert.waitFor({timeout:4600})
      assert.equal(page.url(),url)
      assert.equal(await page.evaluate(()=>window.rosterFixture.calls),1)
      assert.equal(await page.evaluate(()=>window.rosterFixture.aborts),1)
      const draft=page.locator('article').filter({hasText:'Fixture existing shift proposal'})
      assert.equal(await draft.count(),table==='admin_roster_proposals'?0:1)
      assert.equal(await page.locator('select[name="event"]').isDisabled(),table==='events')
      await page.evaluate(()=>{window.sessionStorage.setItem('fixture-roster-resume',location.pathname+location.search)})
      await tap(page.getByRole('link',{name:retry,exact:true}).first())
      await page.getByText('Fixture existing shift proposal',{exact:true}).waitFor()
      assert.equal(page.url().split('#')[0],url.split('#')[0])
      assert.equal(await alert.count(),0)
      assert.equal(rosterWrites,0)
     }
     if(stalledBefore)break
     console.log('PASS five independent roster read timeouts recover in the same portal',route,locale,mobile?'mobile':'desktop')
    }
    await rosterEvidence?.finish(page)
    continue
   }
   const path=target=>page.waitForURL(u=>u.pathname===target,{timeout:12_000})
   const nav=mobile?page.locator('nav').filter({has:page.locator('#role-navigation-subtabs')}):page.locator('aside nav')
   const group=key=>page.locator(`nav [data-role-category="${key}"]:visible`)
   const open=async(category,key)=>{
    await tap(group(category))
    const link=nav.getByRole('link',{name:adminAdministrationLabel(key,locale),exact:true})
    assert.equal(await link.getAttribute('href'),adminAdministrationHref(key))
    await tap(link)
    await path(adminAdministrationHref(key))
   }
   const checkRoster=async routes=>{
    catalogueFixture=true
    const [warn,retry,submit,unavailable]=catalogueCopy[locale]
    for(const route of routes){
     const url=origin+route+'?fixture=events'
     catalogueOutage=false;restoreStaff=false
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const form=page.locator('main form').filter({has:page.locator('input[name="title"]')})
     const selector=form.locator('select[name="event"]')
     await selector.waitFor()
     assert.equal(await selector.locator(`option[value="${eventId}"]`).count(),1,'the 501st event remains selectable')
     const draft=page.locator('article').filter({hasText:'Fixture unavailable crew'})
     await draft.waitFor()
     assert.equal(await draft.getByRole('button',{name:submit,exact:true}).count(),0,'do not invite submission of an unavailable assignment')
     await draft.getByText(unavailable,{exact:true}).waitFor()
     catalogueOutage=true;restoreStaff=true
     await page.reload({waitUntil:'domcontentloaded'})
     await page.getByText(warn,{exact:true}).waitFor()
     assert.equal(await form.locator('button').isDisabled(),true)
     catalogueOutage=false
     await tap(page.getByRole('link',{name:retry,exact:true}).first())
     await selector.waitFor()
     await draft.getByRole('button',{name:submit,exact:true}).waitFor()
     assert.equal(page.url(),url)
     assert.equal(rosterWrites,0)
     console.log('PASS roster complete event list, same-portal retry and unavailable candidate recovery',route,locale,mobile?'mobile':'desktop')
    }
    catalogueFixture=false
   }
   if(timesheetReadOnly){
    const retry=recoveryCopy[locale][3]
    for(const route of [timesheetsPath,'/portals/administration/timesheets']){
     const url=origin+route+'?event='+eventId+'&status=submitted'
     for(const mode of ['missing-list','missing-count','missing-labels','empty-with-total']){
      readCase=mode
      await page.goto(url)
      const again=page.getByRole('button',{name:retry,exact:true})
      await again.waitFor()
      await page.getByRole('alert').first().waitFor()
      assert.equal(await page.locator('main article').count(),mode==='missing-list'||mode==='empty-with-total'?0:1)
      if(mode==='missing-count'||mode==='empty-with-total')assert.ok(!(await page.locator('main').last().innerText()).includes(({nl:'Totaal:',fr:'Total:',en:'Total:',de:'Gesamt:'})[locale]))
      readCase='valid'
      await tap(again)
      await page.getByText('Fixture medewerker',{exact:true}).waitFor()
      assert.equal(page.url(),url)
      assert.equal(await again.count(),0)
     }
    }
    assert.equal(rosterWrites+reviewWrites,0)
    console.log('PASS timesheet read recovery preserves event/status without writes',locale,mobile?'mobile':'desktop')
    continue
   }
   if(!rosterOnly&&!recoveryOnly){
    pagingFixture=true
    const [previous,next,emptyPage]=pagingCopy[locale]
    for(const route of [rosterPath,'/portals/administration/rosters']){
     await page.goto(origin+route,{waitUntil:'domcontentloaded'})
     const oldest=page.locator('article').filter({hasText:'Fixture oldest proposal'})
     await page.getByText('Fixture current proposal 0',{exact:true}).waitFor()
     assert.equal(await oldest.count(),0)
     await tap(page.getByRole('link',{name:next,exact:true}))
     await page.waitForURL(origin+route+'?page=2')
     await oldest.waitFor()
     assert.equal(await oldest.locator('button[value="approve"]').count(),1)
     assert.equal(await page.getByRole('link',{name:next,exact:true}).count(),0)
     await tap(page.getByRole('link',{name:previous,exact:true}))
     await page.waitForURL(origin+route)
     await page.getByText('Fixture current proposal 0',{exact:true}).waitFor()
     assert.equal(await oldest.count(),0)
     await page.goto(origin+route+'?page=3',{waitUntil:'domcontentloaded'})
     await page.getByText(emptyPage,{exact:true}).waitFor()
     await tap(page.getByRole('link',{name:previous,exact:true}))
     await page.waitForURL(origin+route)
     await page.getByText('Fixture current proposal 0',{exact:true}).waitFor()
     assert.equal(rosterWrites,0)
     console.log('PASS roster old proposal remains reachable',route,locale,mobile?'mobile':'desktop')
    }
    pagingFixture=false
    if(pagingOnly)continue
   }
   if(!rosterOnly){
    existingShiftFixture=true
    catalogueFixture=true
    restoreStaff=true
    const [proposalError,shiftError,candidateError,retry]=recoveryCopy[locale]
    const rosterReads=[
     ['admin_roster_proposals',proposalError],['upt_admin_roster_shift_options',shiftError],
     ['upt_admin_roster_staff_options',candidateError],['upt_admin_roster_workplace_options',candidateError],
    ]
    const reads=recoveryOnly&&recoveryPart==='candidates'?rosterReads.slice(2):rosterReads
    for(const route of [rosterPath,'/portals/administration/rosters']){
     const url=origin+route+'?fixture=reads'
     for(const [table,message] of reads){
      failedRosterRead=table
      await page.goto(url,{waitUntil:'domcontentloaded'})
      const alert=page.getByRole('alert').filter({hasText:message})
      await alert.waitFor()
      assert.equal(await page.getByText('PRIVATE diagnostic').count(),0)
      const draft=page.locator('article').filter({hasText:'Fixture existing shift proposal'})
      const submit=draft.getByRole('button',{name:catalogueCopy[locale][2],exact:true})
      if(table==='admin_roster_proposals')assert.equal(await draft.count(),0)
      else{
       await draft.waitFor()
       if(table==='upt_admin_roster_shift_options'){
        assert.equal(await submit.count(),0,'no submission while the linked shift is unavailable')
       }else{
        await submit.waitFor()
        assert.equal(await draft.locator('select[name="staff"]').count(),0,'do not render incomplete new-shift options')
       }
      }
      failedRosterRead=''
      await tap(page.getByRole('link',{name:retry,exact:true}).first())
      await submit.waitFor()
      await alert.waitFor({state:'hidden'})
      assert.equal(page.url(),url)
      assert.equal(rosterWrites,0)
      console.log('PASS roster read recovery',table,route,locale,mobile?'mobile':'desktop')
     }
    }
    existingShiftFixture=false
    if(recoveryOnly)continue
   }
   await rosterEvidence?.start(page)
   await checkRoster(rosterOnly?[rosterPath,'/portals/administration/rosters']:[rosterPath])
   await rosterEvidence?.finish(page)
   if(rosterOnly)continue
   const otherPortals=[]
   page.on('framenavigated',frame=>{if(frame===page.mainFrame()&&frame.url().startsWith(origin+'/portals/'))otherPortals.push(frame.url())})
   await page.goto(origin+'/admin')
   await page.locator('main h1.font-black').waitFor({state:'visible'})
   await open('events','admin-rosters')
   const form=page.locator('main form').filter({has:page.locator('input[name="title"]')})
   await form.locator('input[name="title"]').fill('Fixture roster')
   await form.locator('input[name="start"]').fill('2035-01-01T11:00')
   await form.locator('input[name="end"]').fill('2035-01-01T13:00')
   await tap(form.locator('button'))
   await page.getByText('Fixture roster',{exact:true}).waitFor()
   assert.equal(rosterWrites,1)
   await open('work','admin-timesheets')
   await tap(page.locator(`main a[href="${timesheetsPath}?page=2"]`))
   await page.waitForURL(u=>u.pathname===timesheetsPath&&u.searchParams.get('page')==='2')
   await tap(page.locator(`main article a[href*="mode=review"]`))
   await page.locator('[data-timesheet-id="'+sheetId+'"]').waitFor()
   assert.equal(new URL(page.url()).searchParams.get('event'),eventId)
   await tap(page.locator('[data-action="timesheet-approve"]'))
   await page.locator('[data-action="timesheet-lock"]').waitFor()
   assert.equal(reviewWrites,1)
   await tap(page.locator(`a[href="${timesheetsPath}?event=${eventId}"]:visible`).first())
   await page.waitForURL(u=>u.pathname===timesheetsPath&&!u.searchParams.has('mode')&&u.searchParams.get('event')===eventId)
   await tap(page.locator('a[href*="mode=corrections"]:visible'))
   await page.waitForURL(u=>u.pathname===timesheetsPath&&u.searchParams.get('mode')==='corrections')
   await page.locator("main h1.font-black").waitFor({state:"visible"})
   const correctionBack=page.locator(`a[href="${timesheetsPath}"]:visible`)
   assert.equal(await correctionBack.count(),1)
   await tap(correctionBack)
   await page.waitForURL(u=>u.pathname===timesheetsPath&&!u.searchParams.has("mode"))
   assert.deepEqual(otherPortals,[])
   console.log('PASS roster create/refresh and timesheet page/review/approve/back/corrections',locale,mobile?'mobile':'desktop')
  }catch(error){console.error('Admin-only roster/timesheet fixture failure',locale,mobile?'mobile':'desktop',new URL(page.url()).pathname);throw error}
  finally{await context.close()}
 }
 rosterEvidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
