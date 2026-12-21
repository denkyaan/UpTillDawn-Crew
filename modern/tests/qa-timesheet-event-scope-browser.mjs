import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', one='41c1d478-d738-4648-8824-f9ccf21ca701'
const historical='d4e22682-f91f-4d6e-85ea-677123ef9161', unavailable='0bcf6112-51f7-4e98-b6e7-6e9a1f2cfa0d'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const first={id:one,name:'Fixture Alpha'}, previous={id:historical,name:'Fixture History'}
const readDeadline=process.env.UPT_TIMESHEET_READ_DEADLINE==='1'
const reproduceDeadline=process.env.UPT_TIMESHEET_READ_DEADLINE_BEFORE==='1'
const accelerateDeadline=readDeadline&&!reproduceDeadline&&process.env.UPT_TIMESHEET_REAL_CLOCK!=='1'
const rowsOnly=process.env.UPT_TIMESHEET_ROWS_ONLY==='1'
const beforeRows=process.env.UPT_TIMESHEET_ROWS_BEFORE==='1'
const preciseOnly=process.env.UPT_TIMESHEET_EXACT_ONLY==='1'
const actionBefore=process.env.UPT_TIMESHEET_ACTION_BEFORE==='1', actionOnly=preciseOnly||process.env.UPT_TIMESHEET_ACTION_ONLY==='1'||actionBefore
const reviewId='2aae9a09-eec9-4089-b9fa-53ed1b76c3d0', staffId='eeae4381-c1be-458c-bc65-f43c83f64561'
const ownSheet='dfa1f58a-fdf3-4a2d-b910-c666f513d254'
const sheetUpdated='2028-02-29T18:00:00.123456+00:00'
const reasonCopy={nl:'Reden van afwijzing',en:'Rejection reason',fr:'Motif du refus',de:'Ablehnungsgrund'}
const statusCopy={
 nl:{submitted:'Ingediend',approved:'Goedgekeurd',rejected:'Afgewezen',locked:'Vergrendeld'},
 en:{submitted:'Submitted',approved:'Approved',rejected:'Rejected',locked:'Locked'},
 fr:{submitted:'Soumis',approved:'Approuvé',rejected:'Refusé',locked:'Verrouillé'},
 de:{submitted:'Eingereicht',approved:'Genehmigt',rejected:'Abgelehnt',locked:'Gesperrt'},
}
const catalogueBefore=process.env.UPT_TIMESHEET_CATALOGUE_BEFORE==='1', catalogueOnly=process.env.UPT_TIMESHEET_CATALOGUE_ONLY==='1'||catalogueBefore
const catalogueRows=[first,...Array.from({length:499},(_,i)=>({id:'aa3c6350-dda9-4edd-b100-'+String(i+1).padStart(12,'0'),name:'Fixture event '+(i+2)})),previous]
const truncationOnly=process.env.UPT_TIMESHEET_TRUNCATION_ONLY==='1'
const driverDeadlineOnly=process.env.UPT_TIMESHEET_DRIVER_DEADLINE_ONLY==='1'
const priorDriver=process.env.UPT_TIMESHEET_DRIVER_BEFORE==='1', driverOnly=process.env.UPT_TIMESHEET_DRIVER_ONLY==='1'||priorDriver||driverDeadlineOnly
const driverWarning={
 nl:'Rijtijd en kilometers konden niet volledig worden gecontroleerd.',
 fr:'Impossible de vérifier complètement les temps de conduite et les kilomètres.',
 en:'Driving time and mileage could not be fully verified.',
 de:'Fahrzeit und Kilometer konnten nicht vollständig geprüft werden.',
}
const work={id:'work-1',user_id:actorId,started_at:'2026-03-03T18:00:00Z',ended_at:'2026-03-03T21:00:00Z'}
const ride={id:'ride-1',work_session_id:work.id,user_id:actorId,started_at:'2026-03-03T18:30:00Z',ended_at:'2026-03-03T19:30:00Z',actual_km:0}
const labels={
 nl:['Het gekozen evenement is niet beschikbaar. Er wordt geen ander evenement geopend.','Opnieuw proberen'],
 fr:['L’événement sélectionné est indisponible. Aucun autre événement n’est ouvert.','Réessayer'],
 en:['The selected event is unavailable. No other event has been opened.','Try again'],
 de:['Die ausgewählte Veranstaltung ist nicht verfügbar. Es wird keine andere Veranstaltung geöffnet.','Erneut versuchen'],
}
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'timesheet-event-scope-routed',
 tracked:['app/(app)/timesheets/page.tsx','components/crew/timesheet-controls.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_TIMESHEET_BEFORE==='1'
 const paths=['/timesheets','/portals/administration/timesheets','/admin/management/timesheets']
 for(const [locale,[missing,retry]] of Object.entries(labels)){
  if(reproduceDeadline&&locale!=='nl')break
  await Promise.all((old||priorDriver||actionBefore||reproduceDeadline?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let catalogueCase='',role='admin', outage=false, wrongCatalogue=false, wrongRows=false, missingPage=false, cappedSheets=false
    let rowCase='', driverCase='off', actionStatus=null, actionExpected=null, actionTest=false, staleAcknowledgement=false, resolveOnNavigation=false, receiptMode=''
    let stalling='',stalls=0,stalledRead
    const reads=[],writes=[],workOffsets=[],timesheetOffsets=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api')){
      if(resolveOnNavigation&&r.request().isNavigationRequest()&&loc.searchParams.get('event')===historical){
       actionStatus=actionExpected;resolveOnNavigation=false
      }
      return r.continue()
     }
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     const event=loc.searchParams.get('event_id')?.slice(3)
     if(['timesheets','work_sessions','driver_sessions'].includes(key))reads.push([key,event])
     if(method==='POST'&&/upt_(submit|review|lock)_timesheet/.test(key)){
      writes.push(key)
      assert.ok(actionTest&&actionExpected,'unexpected synthetic mutation')
      const body=r.request().postDataJSON()
      if(key==='upt_submit_timesheet')assert.deepEqual(body,{p_event:historical})
      if(key==='upt_review_timesheet')assert.deepEqual(body,{p_timesheet:reviewId,p_approve:actionExpected==='approved',...(actionExpected==='rejected'?{p_reason:'Fixture only'}:{})})
      if(key==='upt_lock_timesheet')assert.deepEqual(body,{p_timesheet:reviewId})
      if(receiptMode==='wrong-receipt')return r.fulfill({status:200,json:key==='upt_submit_timesheet'?reviewId:{ok:true},headers})
      if(receiptMode==='wrong-status'||receiptMode==='confirmed'){
       actionStatus=receiptMode==='confirmed'?actionExpected:actionExpected==='rejected'?'approved':'rejected'
       return r.fulfill({status:200,json:key==='upt_submit_timesheet'?ownSheet:null,headers})
      }
      if(staleAcknowledgement)return r.fulfill({status:200,json:key==='upt_submit_timesheet'?ownSheet:null,headers})
      actionStatus=actionExpected
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     }
     if(rowsOnly&&key==='timesheets'){
      const common={id:ownSheet,event_id:event,user_id:actorId,status:'open',rejection_reason:null,updated_at:sheetUpdated}
      const data=rowCase==='status'?[{...common,status:''}]:
       rowCase==='timestamp'?[{...common,updated_at:'2028-02-30T18:00:00Z'}]:
       rowCase==='reason'?[{...common,rejection_reason:{text:'not a plain reason'}}]:
       rowCase==='empty'?[]:[common]
      return r.fulfill({status:200,json:data,headers:{...headers,'content-range':data.length?'0-0/1':'*/0','access-control-expose-headers':'Content-Range'}})
     }
     if(cappedSheets&&key==='timesheets'){
      const offset=Number(loc.searchParams.get('offset')||0), limit=Number(loc.searchParams.get('limit')||1000)
      const filter=loc.searchParams.get('user_id')?.slice(3)
      const rows=Array.from({length:1001},(_,i)=>({id:i===1000?ownSheet:'11fa01a9-4c33-4651-8123-'+String(i).padStart(12,'0'),event_id:event,user_id:i===1000?actorId:'11fa01a9-4c33-4651-8124-'+String(i).padStart(12,'0'),status:i===1000?'approved':'submitted',rejection_reason:null,updated_at:sheetUpdated})).filter(row=>!filter||row.user_id===filter)
      timesheetOffsets.push(offset)
      const pageRows=missingPage&&offset>=500?[]:rows.slice(offset,offset+limit)
      return r.fulfill({status:200,json:pageRows,headers:{...headers,'content-range':`${pageRows.length?`${offset}-${offset+pageRows.length-1}`:'*'}/${rows.length}`,'access-control-expose-headers':'Content-Range'}})
     }
     if(driverCase!=='off'&&['work_sessions','driver_sessions'].includes(key)){
      const isWork=key==='work_sessions'
      if(driverCase==='hung-work'&&isWork||driverCase==='hung-rides'&&!isWork)return
      if(driverCase==='work-error'&&isWork||driverCase==='ride-error'&&!isWork)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      const offset=Number(loc.searchParams.get('offset')||0), limit=Number(loc.searchParams.get('limit')||500)
      if(isWork)workOffsets.push(offset)
      const rows=isWork&&driverCase==='large'?Array.from({length:1001},(_,i)=>i===0?{...work,event_id:event}:{...work,id:'old-'+i,event_id:event,started_at:work.ended_at}):isWork?[{...work,event_id:event}]:driverCase==='none'?[]:[{...ride,event_id:driverCase==='mixed'?one:event},{...ride,id:'ride-2',event_id:event,started_at:'2026-03-03T20:00:00Z',ended_at:'2026-03-03T20:30:00Z',actual_km:null}]
      const pageRows=rows.slice(offset,offset+limit)
      const range=(pageRows.length?`${offset}-${offset+pageRows.length-1}`:'*')+'/'+(driverCase==='truncated'&&isWork?2:rows.length)
      return r.fulfill({status:200,json:pageRows,headers:{...headers,'content-range':range,'access-control-expose-headers':'Content-Range'}})
     }
     const selected=key==='events'&&loc.searchParams.get('select')==='id,name'
     const membership=key==='event_members'&&loc.searchParams.get('select')==='event_id,events(id,name)'
     const id=selected?loc.searchParams.get('id')?.slice(3):event
     if(readDeadline&&(
      stalling==='catalogue'&&(selected||membership)&&!id&&loc.searchParams.get('limit')==='500'||
      stalling==='active-event'&&(selected||membership)&&id===historical||
      stalling==='timesheets'&&key==='timesheets'&&event===historical||
      stalling==='names'&&key==='upt_visible_operational_profiles'
     )){stalls++;stalledRead?.();return}
     if((selected||membership)&&id&&outage)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if((selected||membership)&&!id&&(loc.searchParams.get('select')??'').includes('name')){
      if(membership)assert.equal(loc.searchParams.get('user_id'),'eq.'+actorId)
      const rows=catalogueCase?catalogueRows:[first],offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||1000)
      const data=catalogueCase==='short'&&offset>0?[]:rows.slice(offset,offset+limit)
      return r.fulfill({status:200,json:membership?data.map(row=>({event_id:row.id,events:row})):data,headers:{...headers,'content-range':(data.length?`${offset}-${offset+data.length-1}`:'*')+'/'+rows.length,'access-control-expose-headers':'Content-Range'}})
     }
     const record=wrongCatalogue&&id?first:id===historical?previous:id?undefined:first
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      selected?(record?[record]:[]):
      membership?(record?[{event_id:record.id,events:record}]:[]):
      key==='timesheets'&&actionTest&&actionStatus?[{id:role==='admin'?reviewId:ownSheet,event_id:event,user_id:role==='admin'?staffId:actorId,status:actionStatus,rejection_reason:actionStatus==='rejected'?'Fixture only':null,updated_at:sheetUpdated}]:
      key==='timesheets'&&wrongRows?[{id:'foreign-sheet',event_id:one,user_id:'foreign-fixture',status:'submitted',rejection_reason:null}]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers:['driver_sessions','timesheets'].includes(key)?{...headers,'content-range':json.length?`0-${json.length-1}/${json.length}`:'*/0','access-control-expose-headers':'Content-Range'}:headers})
    })
    const lateDrivingPage=driverDeadlineOnly||(!old&&!readDeadline&&!catalogueOnly&&!actionOnly&&!truncationOnly&&!priorDriver&&locale==='nl'&&!mobile)
    if(lateDrivingPage)await ctx.addInitScript(({database,historical,actorId})=>{
     const nativeFetch=window.fetch.bind(window)
     window.timesheetLatePage=null
     window.fetch=(input,init)=>{
      const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.origin)
      if(!sessionStorage.getItem('late-driving-page')||url.origin!==database||!url.pathname.endsWith('/driver_sessions')
       ||url.searchParams.get('event_id')!=='eq.'+historical)return nativeFetch(input,init)
      const offset=Number(url.searchParams.get('offset')||0)
      const probe=window.timesheetLatePage??={offsets:[],release:null}
      probe.offsets.push(offset)
      if(offset!==0)return Promise.resolve(new Response('[]',{headers:{'content-type':'application/json','content-range':'*/501'}}))
      return new Promise(resolve=>{probe.release=()=>{
       const rows=Array.from({length:500},(_,id)=>({id:String(id),user_id:actorId,event_id:historical}))
       resolve(new Response(JSON.stringify(rows),{headers:{'content-type':'application/json','content-range':'0-499/501'}}))
      }})
     }
    },{database,historical,actorId})
    const page=await ctx.newPage()
    await evidence?.start(page)
    page.setDefaultTimeout(13000)
    if(accelerateDeadline)await page.clock.install()
    const goto=url=>page.goto(url,{waitUntil:'domcontentloaded'}), touch=target=>mobile?target.tap():target.click()
    const blocked=page.locator('[data-timesheet-scope-unavailable]')
    const submit=page.locator('[data-action="timesheet-submit"]')
    let driverClock=false
    for(const path of paths){
     const isAdminReview=path.startsWith('/admin/')
     if(isAdminReview&&!catalogueOnly&&(old||actionOnly||driverOnly||truncationOnly))continue
     const isOffice=path!=='/timesheets'
     role=isOffice?'admin':'staff'
     const urlFor=id=>origin+path+'?event='+id+(isOffice?'&mode=review':'')
     const target=urlFor(unavailable), exact=urlFor(historical)
     if(rowsOnly){
      for(const scenario of beforeRows?['status']:['status','timestamp','reason']){
       rowCase=scenario
       await goto(exact)
       if(beforeRows){
        const own=page.locator('[data-timesheet-own-status]')
        await own.waitFor()
        const open={nl:'Open',en:'Open',fr:'Ouvert',de:'Offen'}[locale]
        assert.equal(await own.textContent(),open)
        assert.equal(await submit.count(),0)
        assert.equal(await blocked.count(),0)
        console.log('REPRO stale timesheet displays Open without submit or recovery',path,locale,mobile?'mobile':'desktop')
        continue
       }
       const retryLink=blocked.getByRole('link',{name:retry,exact:true})
       await retryLink.waitFor()
       assert.equal(await page.locator('[data-timesheet-own-status]').count(),0)
       assert.equal(await submit.count(),0)
       assert.equal(await retryLink.getAttribute('href'),exact.slice(origin.length))
       rowCase=scenario==='reason'?'empty':'ready'
       await touch(retryLink)
       await submit.waitFor()
       assert.equal(page.url(),exact)
       assert.deepEqual(writes,[])
      }
      if(!beforeRows)console.log('PASS malformed timesheets recover on the same event without changing hours',path,locale,mobile?'mobile':'desktop')
      continue
     }
     if(readDeadline){
      const cases=reproduceDeadline?['catalogue']:['catalogue','active-event','timesheets','names']
      let count=0
      for(const scenario of cases){
       stalling=scenario;stalls=0
       const started=new Promise(resolve=>{stalledRead=resolve})
       await goto(exact)
       if(accelerateDeadline){
        let timer
        try{
         await Promise.race([started,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Expected signed timesheet read did not start: '+scenario)),5000)})])
        }finally{clearTimeout(timer)}
        await page.clock.fastForward(scenario==='names'?2000:4500)
       }
       await page.waitForFunction(()=>document.readyState!=='loading')
       const retryLink=blocked.getByRole('link',{name:retry,exact:true})
       if(reproduceDeadline){
        await assert.rejects(retryLink.waitFor({timeout:5800}),{name:'TimeoutError'})
        assert.ok(stalls>0,'baseline must actually reach the stalled query')
        console.log('Reproduced stalled timesheet catalogue prevents recovery',path)
        return
       }
       if(scenario==='names'){
        await submit.waitFor({timeout:6200})
        assert.equal(await blocked.count(),0,'optional profile labels must not block timesheet controls')
       }else{
        await retryLink.waitFor({timeout:6200})
        assert.equal(await submit.count(),0)
        assert.equal(await retryLink.getAttribute('href'),exact.slice(origin.length))
        stalling=''
        await touch(retryLink)
        await submit.waitFor()
       }
       assert.equal(stalls,1,'no automatic retry of any stalled read')
       assert.equal(page.url(),exact)
       assert.deepEqual(writes,[])
       count++
      }
      console.log('PASS '+count+' bounded timesheet reads',path,locale,mobile?'mobile':'desktop')
      continue
     }
     if(catalogueOnly||(!old&&!actionOnly&&!driverOnly&&!truncationOnly)){
      catalogueCase='full'
      const initial=origin+path+(isOffice?'?mode=review':'')
      await goto(initial)
      await submit.waitFor()
      const historicalLink=page.getByRole('link',{name:previous.name,exact:true})
      if(catalogueBefore){
       assert.equal(await historicalLink.count(),0)
       assert.equal(await page.getByRole('link',{name:'Fixture event 101',exact:true}).count(),0)
       console.log('Reproduced missing visible historical event beyond first 100',locale,mobile?'mobile':'desktop',path)
       continue
      }
      await touch(historicalLink)
      await page.waitForURL(exact)
      await page.getByRole('link',{name:previous.name,exact:true}).and(page.locator('[aria-current="page"]')).waitFor()
      assert.deepEqual(writes,[])
      catalogueCase='short'
      reads.length=0
      await goto(exact)
      const retryLink=blocked.getByRole('link',{name:retry,exact:true})
      await retryLink.waitFor()
      assert.equal(await submit.count(),0)
      assert.deepEqual(reads,[])
      catalogueCase='full'
      await touch(retryLink)
      await submit.waitFor()
      assert.equal(page.url(),exact)
      assert.deepEqual(writes,[])
      console.log(locale,mobile?'mobile':'desktop','timesheet event 501 is selectable; incomplete reads recover safely',path)
      catalogueCase=''
      reads.length=0
      if(catalogueOnly||isAdminReview)continue
     }
     if(truncationOnly||(!old&&!actionOnly&&!driverOnly)){
      cappedSheets=true
      timesheetOffsets.length=0
      await goto(exact)
      const state=page.locator('[data-timesheet-own-status]')
      await state.waitFor()
      assert.equal(await state.textContent(),statusCopy[locale].approved,'show confirmed timesheet beyond first REST response, not a false Open state')
      assert.equal(await submit.count(),0)
      assert.equal(writes.length,0)
      assert.deepEqual(timesheetOffsets,isOffice?[0,500,1000]:[0])
      if(isOffice){
       missingPage=true
       await goto(exact)
       await blocked.waitFor()
       assert.equal(await state.count(),0)
       assert.equal(await page.locator('[data-action="timesheet-approve"]').count(),0)
       assert.equal(new URL(await blocked.locator('a').getAttribute('href'),origin).href,exact)
       missingPage=false
      }
      console.log(locale,mobile?'mobile':'desktop','timesheet exact read covers capped response',path)
      cappedSheets=false;reads.length=0
      if(truncationOnly)continue
     }
     if(actionOnly||(!old&&!driverOnly)){
      actionTest=true
      const scenarios=preciseOnly?(isOffice?[
       ['approve','submitted','approved','wrong-status'],['approve','submitted','approved','confirmed'],
       ['reject','submitted','rejected','wrong-receipt'],['reject','submitted','rejected','confirmed'],
       ['lock','approved','locked','wrong-receipt'],['lock','approved','locked','confirmed'],
      ]:[
       ['submit','rejected','submitted','wrong-receipt'],['submit','rejected','submitted','wrong-status'],
       ['submit',null,'submitted','confirmed'],['submit','rejected','submitted','confirmed'],
      ]):isOffice?[['approve','submitted','approved'],['reject','submitted','rejected'],['lock','approved','locked']]:[['submit',null,'submitted'],...(!actionBefore?[['submit',null,'submitted','stale']]:[])]
      for(const [name,initial,result,mode] of scenarios){
       actionStatus=initial;actionExpected=result;staleAcknowledgement=mode==='stale';receiptMode=mode||''
       const before=writes.length
       await goto(exact)
       const button=page.locator('[data-action="timesheet-'+name+'"]')
       if(name==='reject'){
        const review=page.locator('[data-timesheet-id="'+reviewId+'"]')
        if(!actionBefore){
         assert.equal(await button.isDisabled(),true)
         await review.getByText(reasonCopy[locale],{exact:true}).waitFor()
         await review.getByLabel(reasonCopy[locale],{exact:true}).fill('Fixture only')
        }else await review.locator('input').fill('Fixture only')
       }
       const readback=(staleAcknowledgement||mode==='wrong-status'||mode==='confirmed')?page.waitForResponse(response=>response.request().method()==='GET'&&new URL(response.url()).pathname.endsWith('/timesheets')&&new URL(response.url()).origin===database):null
       await touch(button)
       if(readback)await readback
       if(actionBefore){
        await page.getByText('[object Object]',{exact:true}).waitFor()
        assert.equal(await button.isEnabled(),true)
        assert.equal(writes.length,before+1)
        console.log('Reproduced unconfirmed timesheet still actionable',path,name)
        continue
       }
       const check=page.locator('[data-timesheet-action-recheck]')
       if(mode==='confirmed'){
        const status=isOffice?page.locator('[data-timesheet-id="'+reviewId+'"]').getByText(statusCopy[locale][result],{exact:true}):
         page.locator('[data-timesheet-own-status]').filter({hasText:statusCopy[locale][result]})
        await status.waitFor()
        assert.equal(await check.count(),0)
        assert.equal(writes.length,before+1)
        assert.equal(page.url(),exact)
        continue
       }
       if(mode==='wrong-status'){
        const actual=result==='rejected'?'approved':'rejected'
        const status=isOffice?page.locator('[data-timesheet-id="'+reviewId+'"]').getByText(statusCopy[locale][actual],{exact:true}):
         page.locator('[data-timesheet-own-status]').filter({hasText:statusCopy[locale][actual]})
        await status.waitFor()
       }
       await check.waitFor()
       if(await button.count())assert.equal(await button.isDisabled(),true)
       else assert.equal(mode,'wrong-status')
       assert.equal(new URL(await check.getAttribute('href'),origin).href,exact)
       assert.doesNotMatch(await check.locator('..').textContent(),/PRIVATE diagnostic|object Object/)
       if(staleAcknowledgement||mode==='wrong-status'){
        assert.equal(await check.locator('..').getByRole('status').count(),1)
        resolveOnNavigation=true
       }else{
        assert.equal(await check.locator('..').getByRole('alert').count(),1)
        if(mode==='wrong-receipt')resolveOnNavigation=true
       }
       await touch(check)
       const status=isOffice?page.locator('[data-timesheet-id="'+reviewId+'"]').getByText(statusCopy[locale][result],{exact:true}):
        page.locator('[data-timesheet-own-status]').filter({hasText:statusCopy[locale][result]})
       await status.waitFor()
       assert.equal(page.url(),exact)
       assert.equal(await button.count(),0)
       assert.equal(await page.locator('[data-timesheet-action-recheck]').count(),0)
       assert.equal(writes.length,before+1,'rechecking the same route must not repeat the write')
      }
      actionTest=false;actionStatus=null;staleAcknowledgement=false;receiptMode='';writes.length=0
      console.log(locale,mobile?'mobile':'desktop','timesheet exact write outcome recovery',path)
      if(actionOnly)continue
     }
     if(driverOnly||!old){
      const warning=page.getByText(driverWarning[locale],{exact:true}), report=page.locator('[data-timesheet-driver-totals]')
      if(!priorDriver){
       if(!driverClock){await page.clock.install();driverClock=true}
       for(const [problem,table] of [['hung-rides','driver_sessions'],['hung-work','work_sessions']]){
        driverCase=problem
        const held=page.waitForRequest(request=>{
         const url=new URL(request.url())
         return url.pathname.endsWith('/'+table)&&url.searchParams.get('event_id')==='eq.'+historical
        })
        await goto(exact)
        await held
        await page.clock.fastForward(5500)
        await warning.waitFor()
        await submit.waitFor()
        assert.equal(await report.count(),0)
        assert.equal(page.url(),exact)
        driverCase='ok'
        await touch(page.locator('[data-timesheet-driver-unavailable]').getByRole('link',{name:retry,exact:true}))
        await report.waitFor()
        assert.equal(await warning.count(),0)
        assert.equal(page.url(),exact)
        assert.deepEqual(writes,[])
        console.log('PASS stalled driving reads preserve the selected timesheet',problem,path,locale,mobile?'mobile':'desktop')
       }
       if(lateDrivingPage&&(driverDeadlineOnly||path==='/timesheets')){
        await page.evaluate(()=>sessionStorage.setItem('late-driving-page','true'))
        await goto(exact)
        await page.waitForFunction(()=>typeof window.timesheetLatePage?.release==='function')
        await page.clock.fastForward(5500)
        await warning.waitFor()
        await page.evaluate(()=>window.timesheetLatePage.release())
        await page.clock.runFor(250)
        const offsets=await page.evaluate(()=>{
         sessionStorage.removeItem('late-driving-page')
         return [...window.timesheetLatePage.offsets]
        })
        assert.deepEqual(offsets,[0],'a successful response after the deadline must not fetch page two')
        assert.equal(await report.count(),0)
        assert.equal(page.url(),exact)
        assert.deepEqual(writes,[])
        console.log('PASS late driving page is discarded without a second read',path,locale,mobile?'mobile':'desktop')
        driverCase='off'
        if(driverDeadlineOnly)continue
       }
      }
      driverCase='work-error'
      await goto(exact)
      if(priorDriver){
       const bogus=page.locator('article').filter({hasText:/1[uh] 30m/})
       await bogus.first().waitFor()
       assert.equal(await warning.count(),0)
       console.log('Reproduced driving-only hours incorrectly reported as total',path,await bogus.first().textContent())
       continue
      }
      await warning.waitFor()
      await submit.waitFor()
      assert.equal(await report.count(),0)
      assert.doesNotMatch(await page.locator('[data-timesheet-driver-unavailable]').textContent(),/PRIVATE diagnostic/)
      driverCase='ok'
      await touch(page.locator('[data-timesheet-driver-unavailable]').getByRole('link',{name:retry,exact:true}))
      await report.waitFor()
      assert.equal(page.url(),exact)
      assert.match(await report.textContent(),/1[uh] 30m.*1[uh] 30m.*3[uh] 0m/)
      assert.match(await report.textContent(),/0[,.]0.*2/)
      for(const problem of ['ride-error','truncated','mixed']){
       driverCase=problem
       await goto(exact)
       await warning.waitFor()
       assert.equal(await report.count(),0)
       assert.equal(page.url(),exact)
      }
      if(locale==='nl'&&!mobile&&!isOffice){
       driverCase='large'
       workOffsets.length=0
       await goto(exact)
       await report.waitFor()
       assert.deepEqual(workOffsets,[0,500,1000])
       assert.match(await report.textContent(),/3u 0m/)
      }
      driverCase='none'
      workOffsets.length=0
      await goto(exact)
      await submit.waitFor()
      assert.equal(await warning.count(),0)
      assert.equal(await report.count(),0)
      assert.deepEqual(workOffsets,[])
      assert.deepEqual(writes,[])
      driverCase='off'
      if(driverOnly)continue
     }
     reads.length=0
     await goto(target)
     if(old){
      await submit.waitFor()
      assert.equal(page.url(),target)
      assert.ok(reads.some(([table,id])=>table==='timesheets'&&id===one),JSON.stringify(reads))
      console.log('Reproduced prior writable timesheet for a different event',path)
      continue
     }
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.equal(page.url(),target)
     assert.equal(await submit.count(),0)
     assert.deepEqual(reads,[])
     await touch(blocked.getByRole('link',{name:first.name,exact:true}))
     await submit.waitFor()
     assert.equal(page.url(),urlFor(one))
     assert.ok(reads.some(([table,id])=>table==='timesheets'&&id===one))

     reads.length=0
     await goto(urlFor('invalid'))
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.deepEqual(reads,[])

     outage=true
     await goto(exact)
     const retryLink=blocked.getByRole('link',{name:retry,exact:true})
     await retryLink.waitFor()
     assert.equal(await submit.count(),0)
     assert.deepEqual(reads,[])
     assert.doesNotMatch(await blocked.textContent(),/PRIVATE/)
     outage=false
     await touch(retryLink)
     await submit.waitFor()
     assert.equal(page.url(),exact)
     assert.equal(await page.getByRole('link',{name:previous.name,exact:true}).getAttribute('aria-current'),'page')
     assert.ok(reads.some(([table,id])=>table==='timesheets'&&id===historical))
     assert.ok(reads.every(([,id])=>id===historical),JSON.stringify(reads))

     wrongCatalogue=true
     reads.length=0
     await goto(exact)
     await retryLink.waitFor()
     assert.equal(await submit.count(),0)
     assert.deepEqual(reads,[])
     wrongCatalogue=false

     wrongRows=true
     await goto(exact)
     await retryLink.waitFor()
     assert.equal(await submit.count(),0)
     assert.equal(await page.locator('[data-action="timesheet-approve"]').count(),0)
     assert.deepEqual(reads,[['timesheets',historical]])
     assert.deepEqual(writes,[])
     wrongRows=false
    }
    console.log(locale,mobile?'mobile':'desktop','Crew and Office timesheet scope / driving source recovery')
    await evidence?.finish(page)
   }finally{await ctx.close()}
  }))
  if(old||priorDriver||actionBefore)break
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
