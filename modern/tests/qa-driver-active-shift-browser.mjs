import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const id=(n)=>'9523a056-e505-4a43-8c17-'+String(n).padStart(12,'0')
const [uid,event,post,shift,work,trip,ride]=Array.from({length:7},(_,i)=>id(i+1))
const actor={id:uid,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:uid,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const time=delta=>new Date(Date.now()+delta).toISOString()
const activeEvent={id:event,name:'Driver fixture event',status:'active',start_at:time(-3600000),end_at:time(3600000),latitude:50.9,longitude:4.7}
const pastShift={id:shift,event_id:event,user_id:uid,workplace_id:post,status:'confirmed',scheduled_start:time(-3600000),scheduled_end:time(-1800000)}
const workSession={id:work,event_id:event,user_id:uid,shift_id:shift,started_at:time(-3500000),ended_at:null}
const scheduledOnly=process.env.UPT_DRIVER_SCHEDULE_RECEIPT_ONLY==='1'
const scheduledBefore=scheduledOnly&&process.env.UPT_DRIVER_SCHEDULE_RECEIPT_BEFORE==='1'
const verifyStart=process.env.UPT_DRIVER_START_RECOVERY_ONLY==='1'
const verifyStop=process.env.UPT_DRIVER_STOP_RECOVERY_ONLY==='1'
const verifyAssignment=process.env.UPT_DRIVER_ASSIGNMENT_STALL_ONLY==='1'
const assignmentError={
 nl:'Niet alle ritgegevens konden worden gecontroleerd. Probeer opnieuw voor de ontbrekende informatie.',
 en:'Some trip details could not be verified. Retry to load the missing information.',
 fr:'Certaines données du trajet n’ont pas pu être vérifiées. Réessayez pour charger les informations manquantes.',
 de:'Einige Fahrtdaten konnten nicht geprüft werden. Versuche es erneut, um die fehlenden Informationen zu laden.',
}
const verifySummary=process.env.UPT_DRIVER_SUMMARY_STALL_ONLY==='1'
const reproduceSummary=verifySummary&&process.env.UPT_DRIVER_SUMMARY_STALL_BEFORE==='1'
const stop={nl:'STOP DRIVING · TERUG OP EVENT',en:'STOP DRIVING · BACK AT EVENT',fr:'STOP DRIVING · RETOUR À L’ÉVÉNEMENT',de:'STOP DRIVING · ZURÜCK AM EVENT'}
const retry={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
const type={js:'text/javascript',css:'text/css',html:'text/html',json:'application/json'}
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 try{res.setHeader('content-type',type[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
let browser
try{
 const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='all'?observedBrowserBundleEvidence({
  root:fileURLToPath(new URL('../..',import.meta.url)),dist:root,origin,
  fixture:verifySummary?'driver-summary-recovery':'driver-active-shift',
 }):null
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_DRIVER_SHIFT_BEFORE==='1'
 for(const [locale,stopLabel] of Object.entries(old||scheduledBefore?{nl:stop.nl}:stop)){
  await Promise.all((old||scheduledBefore?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let mode=scheduledBefore?'scheduled-foreign':'known',driverReads=0,badScope=0,verifyTasks=verifyAssignment,ended=null,tripStatus=verifyStart?'planned':'returning',rideExists=!verifyStart,showRide=!verifyStart
    const rideStart=time(-3000000)
    const exactShiftQueries=[],writes=[],held=[],exactTasks=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==db)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(method!=='GET'&&method!=='HEAD'&&method!=='OPTIONS'&&!key.startsWith('upt_'))writes.push(key)
     if(/upt_(start_driving|stop_driving|driver_set_trip_status)/.test(key))writes.push(key)
     if(verifyStop&&key==='upt_stop_driving'){
      assert.equal(r.request().postDataJSON().p_driver_session,ride)
      if(mode==='close')ended=time(-1000)
      return r.fulfill({status:200,json:null,headers})
     }
     if(verifyStart&&key==='upt_start_driving'){
      const input=r.request().postDataJSON()
      assert.equal(input.p_work_session,work)
      assert.equal(input.p_task,trip)
      if(mode==='committed-without-reply'){
       rideExists=true
       return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture lost write response'},headers:{...headers,'retry-after':'0'}})
      }
      return r.fulfill({status:200,json:ride,headers})
     }
     if((verifyStop||verifyStart)&&key==='upt_driver_set_trip_status'){
      const next=verifyStart?'driving':'completed'
      assert.deepEqual(r.request().postDataJSON(),{p_task:trip,p_status:next})
      assert.ok(verifyStart?rideExists:ended,'Task transition must follow confirmed ride phase')
      tripStatus=next
      if(verifyStart)showRide=true
      return r.fulfill({status:200,json:null,headers})
     }
     if(key==='driver_sessions')driverReads++
     if(key==='task_assignments'&&verifyTasks&&loc.searchParams.get('select')==='task_id,tasks!inner(event_id)'&&loc.searchParams.get('tasks.event_id')==='eq.'+event){
      const requested=loc.searchParams.get('task_id')
      if(requested) exactTasks.push([requested,loc.searchParams.get('user_id'),loc.searchParams.get('tasks.event_id')])
      if((!requested&&mode!=='known')||(requested&&mode==='assignment-unknown')){
       return new Promise(resolve=>held.push(async()=>{await r.abort().catch(()=>{});resolve()}))
      }
     }
     if(verifySummary&&['upt_work_session_time_summary','upt_driver_time_summary'].includes(key)){
      assert.deepEqual(r.request().postDataJSON(),{p_work_session:work})
      if(mode===key)return new Promise(resolve=>held.push(async()=>{await r.abort().catch(()=>{});resolve()}))
      const read=key==='upt_driver_time_summary'
       ?[{event_seconds:600,driving_seconds:1234,total_km:12.3}]
       :[{work_session_id:work,gross_seconds:1234,break_seconds:100,break_balance_seconds:1000}]
      return r.fulfill({status:200,json:read,headers})
     }
     let data=loc.pathname==='/auth/v1/user'?actor:
      key==='upt_current_session_context'?[{id:uid,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='events'?[activeEvent]:
      key==='work_sessions'?mode==='closed'?[]:[workSession]:
      key==='shifts'&&!loc.searchParams.has('scheduled_end')?[{...pastShift,
       ...(loc.searchParams.get('select')?.includes('work_sessions(')?{work_sessions:mode==='closed'?[]:[{id:work}]}:{})}]:
      key==='event_members'?[{event_id:event}]:
      key==='workplaces'?[{id:post,event_id:event,name:'Driver'}]:
      key==='driver_sessions'?rideExists&&(showRide||loc.searchParams.get('select')==='id,task_id,user_id,work_session_id,event_id,ended_at,started_at')?
       [{id:ride,task_id:trip,user_id:uid,work_session_id:work,event_id:event,started_at:rideStart,ended_at:ended}]:[]:
      key==='task_assignments'?[{task_id:trip}]:
      key==='driver_task_details'?[{task_id:trip,status:tripStatus,direction:'pickup',passenger_name:'Fixture rider',address:'Fixture street',scheduled_at:time(-3000000)}]:[]
     if(scheduledOnly&&key==='shifts'&&loc.searchParams.has('scheduled_end')){
      const scheduled={...pastShift,scheduled_end:time(3600000)}
      if(mode==='scheduled-foreign')data=[{...scheduled,event_id:id(90)}]
      if(mode==='scheduled-duplicate')data=[scheduled,scheduled]
      if(mode==='scheduled-invalid')data=[{...scheduled,workplace_id:''}]
      if(mode==='scheduled-cancelled')data=[{...scheduled,status:'cancelled'}]
      if(mode==='scheduled-known')data=[scheduled]
     }
     if(key==='shifts'&&loc.searchParams.get('id')){
      exactShiftQueries.push(loc.search)
      const q=loc.searchParams
      if(q.get('id')!=='eq.'+shift||q.get('user_id')!=='eq.'+uid||q.get('event_id')!=='eq.'+event)badScope++
      if(mode==='outage')return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture unavailable'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      data=mode==='missing'?[]:mode==='foreign'||(scheduledOnly&&mode.startsWith('scheduled-')&&mode!=='scheduled-known')?[{...pastShift,event_id:post}]:
       mode==='malformed'?[{...pastShift,workplace_id:null}]:[pastShift]
     }
     return r.fulfill({status:200,json:data,headers:{...headers,'access-control-expose-headers':'Content-Range','content-range':Array.isArray(data)&&data.length?'0-'+(data.length-1)+'/'+data.length:'*/0'}})
    })
    const page=await ctx.newPage()
    // Local startup can take longer on a shared browser runner; injected deadlines are asserted separately.
    page.setDefaultTimeout(20000)
    await evidence?.start(page)
    if(verifyStop||verifyStart)await page.addInitScript(()=>{
     const fix={timestamp:Date.now(),coords:{latitude:50.9,longitude:4.7,accuracy:10}}
     Object.defineProperty(navigator,'geolocation',{value:{
      getCurrentPosition:success=>queueMicrotask(()=>success(fix)),
      watchPosition:()=>1,
      clearWatch:()=>{},
     }})
    })
    await page.goto(origin+'/operations')
    const stopButton=page.getByRole('button',{name:stopLabel,exact:true})
    if(scheduledOnly){
     if(scheduledBefore){
      await stopButton.waitFor()
      assert.equal(exactShiftQueries.length,0)
      assert.deepEqual(writes,[])
      console.log('REPRO: a scheduled row from the wrong event bypasses the exact active shift check')
      return
     }
     await stopButton.waitFor()
     const warning=page.locator('[data-operations-read-retry="driver-shift"]')
     for(const scenario of ['scheduled-foreign','scheduled-duplicate','scheduled-invalid','scheduled-cancelled']){
      mode=scenario
      exactShiftQueries.length=0
      await page.reload()
      await warning.waitFor()
      assert.equal(await stopButton.count(),0)
      assert.equal(exactShiftQueries.length,1)
      assert.equal(badScope,0)
      mode='scheduled-known'
      await warning.getByRole('link',{name:retry[locale],exact:true})[mobile?'tap':'click']()
      await stopButton.waitFor()
      assert.equal(exactShiftQueries.length,1,'confirmed scheduled shift does not need the fallback')
      assert.equal(page.url(),origin+'/operations')
      assert.deepEqual(writes,[])
      console.log('PASS confirmed scheduled shift after rejected read',scenario,locale,mobile?'mobile':'desktop')
     }
     await evidence?.finish(page)
     return
    }
    const checkAssignments=async()=>{
     verifyTasks=true
     for(const scenario of ['assignment-wide-stall','assignment-unknown']){
      mode=scenario
      exactTasks.length=0
      const driverAssignmentRequest=page.waitForRequest(request=>{
       const url=new URL(request.url())
       return url.pathname.endsWith('/task_assignments')&&url.searchParams.get('tasks.event_id')==='eq.'+event&&
        url.searchParams.get('select')==='task_id,tasks!inner(event_id)'&&!url.searchParams.has('task_id')
      },{timeout:30000})
      await page.goto(origin+'/operations',{waitUntil:'domcontentloaded'})
      await driverAssignmentRequest
      const warning=page.locator('[data-operations-read-retry="driver-trip"]')
      await warning.getByRole('status').getByText(assignmentError[locale],{exact:true}).waitFor({timeout:14000})
      assert.ok(exactTasks.length)
      assert.ok(exactTasks.every(task=>task.join(':')===['eq.'+trip,'eq.'+uid,'eq.'+event].join(':')))
      if(scenario==='assignment-wide-stall'){
       await stopButton.waitFor()
       assert.equal(await stopButton.isEnabled(),true)
      }else{
       assert.equal(await stopButton.count(),0)
      }
      assert.equal(await page.locator('[data-action="break-start"]').isDisabled(),true)
      assert.equal(await page.locator('a[href="/qr"]').filter({hasText:/STOPUREN AANVRAGEN/}).count(),0)
      mode='known'
      const refresh=warning.getByRole('link',{name:retry[locale],exact:true})
      await (mobile?refresh.tap():refresh.click())
      await stopButton.waitFor({timeout:20000})
      await warning.waitFor({state:'detached',timeout:15000})
      assert.equal(page.url(),origin+'/operations')
      await Promise.all(held.splice(0).map(stop=>stop()))
      assert.deepEqual(writes,[])
      console.log('PASS exact driver assignment recovery and unknown state lock',scenario,locale,mobile?'mobile':'desktop')
     }
    }
    if(verifyStart){
     const label={nl:'RIT STARTEN',en:'START DRIVING',fr:'DÉMARRER LE TRAJET',de:'FAHRT STARTEN'}
     const start=page.getByRole('button',{name:label[locale],exact:true})
     const check=page.locator('[data-action="driver-check-start"]')
     const activate=control=>mobile?control.tap():control.click()
     await activate(start)
     // The recovery button is visible while the original request is still in flight.
     await check.and(page.locator(':enabled')).waitFor()
     assert.equal(await start.isDisabled(),true)
     assert.deepEqual(writes,['upt_start_driving'])
     await activate(check)
     await check.waitFor({state:'detached'})
     assert.equal(await start.isEnabled(),true)
     assert.deepEqual(writes,['upt_start_driving'])
     mode='committed-without-reply'
     await activate(start)
     await check.waitFor()
     await activate(check)
     const confirm={nl:'Actieve rit hervatten',en:'Resume active trip',fr:'Reprendre le trajet actif',de:'Aktive Fahrt fortsetzen'}
     const resume=page.getByRole('button',{name:confirm[locale],exact:true})
     // The route may already have discovered the active ride during refresh.
     const refreshedLabel={nl:'Rit hervatten',en:'Resume trip',fr:'Reprendre le trajet',de:'Fahrt fortsetzen'}
     const refreshed=page.getByRole('button',{name:refreshedLabel[locale],exact:true})
      .and(page.locator('[data-action="driver-recover-start"]'))
     const recovery=resume.or(refreshed).and(page.locator(':enabled'))
     await recovery.waitFor()
     assert.deepEqual(writes,['upt_start_driving','upt_start_driving'])
     await activate(recovery)
     const arrived={nl:'AANGEKOMEN BIJ PERSOON',en:'ARRIVED AT PERSON',fr:'ARRIVÉ CHEZ LA PERSONNE',de:'BEI PERSON ANGEKOMMEN'}
     await page.getByRole('button',{name:arrived[locale],exact:true}).waitFor()
     assert.equal(await start.count(),0)
     assert.equal(tripStatus,'driving')
     assert.deepEqual(writes,['upt_start_driving','upt_start_driving','upt_driver_set_trip_status'])
     assert.equal(page.url(),origin+'/operations')
     await evidence?.finish(page)
     console.log('PASS routed driver start requires verified state',locale,mobile?'mobile':'desktop')
     return
    }
    if(verifyStop){
     const activate=control=>mobile?control.tap():control.click()
     const check=page.locator('[data-action="driver-check-stop"]')
     await activate(stopButton)
     await check.and(page.locator(':enabled')).waitFor()
     assert.equal(await stopButton.isDisabled(),true)
     assert.deepEqual(writes,['upt_stop_driving'])
     await activate(check)
     await page.waitForFunction(()=>!document.querySelector('[data-action="driver-check-stop"]'))
     assert.equal(await stopButton.isEnabled(),true)
     assert.deepEqual(writes,['upt_stop_driving'],'Status check must not repeat stop or complete an active trip')
     mode='close'
     await activate(stopButton)
     const result={nl:'Rit afgesloten.',en:'Trip closed.',fr:'Trajet clôturé.',de:'Fahrt beendet.'}
     await stopButton.waitFor({state:'detached'})
     // Exact final state is also checked after the route refresh, which discards the local result.
     await page.waitForFunction(()=>!document.querySelector('[data-action="driver-check-stop"]'))
     assert.equal(tripStatus,'completed')
     assert.deepEqual(writes,['upt_stop_driving','upt_stop_driving','upt_driver_set_trip_status'])
     assert.equal(await page.getByRole('button',{name:stopLabel,exact:true}).count(),0)
     assert.equal(page.url(),origin+'/operations')
     await evidence?.finish(page)
     console.log('PASS routed driver stops only after verified state:',result[locale],locale,mobile?'mobile':'desktop')
     return
    }
    if(verifyAssignment)return await checkAssignments()
    if(verifySummary){
     for(const scenario of ['upt_work_session_time_summary','upt_driver_time_summary']){
      mode=scenario
      await page.goto(origin+'/operations',{waitUntil:'domcontentloaded'})
      for(let i=0;!held.length&&i<480;i++)await new Promise(r=>setTimeout(r,25))
      assert.ok(held.length)
      if(reproduceSummary){
       await assert.rejects(stopButton.waitFor({timeout:4200}),{name:'TimeoutError'})
      }else{
       await stopButton.waitFor({timeout:5200})
       assert.equal(await stopButton.isEnabled(),true)
       const warning=page.locator('[data-operations-read-retry="time-summary"]')
       await warning.waitFor()
       const km=page.getByText('12.3 km',{exact:true})
       assert.equal(await km.count(),scenario==='upt_driver_time_summary'?0:1)
       mode='known'
       const retryLink=warning.getByRole('link',{name:retry[locale],exact:true})
       await (mobile?retryLink.tap():retryLink.click())
       await km.waitFor()
       await warning.waitFor({state:'detached'})
       assert.equal(page.url(),origin+'/operations')
       await stopButton.waitFor()
      }
      await Promise.all(held.splice(0).map(stop=>stop()))
      assert.equal(badScope,0)
      assert.deepEqual(writes,[])
      console.log(reproduceSummary?'REPRO time summary blocks confirmed ride controls':'PASS driver can stop during summary outage and refresh in place',scenario,locale,mobile?'mobile':'desktop')
     }
     await evidence?.finish(page)
     return
    }
    if(old){
     await page.locator('[data-feature-hidden="true"]').waitFor()
     assert.equal(await stopButton.count(),0)
     assert.equal(driverReads,0)
     throw Error('CONFIRMED_OPEN_DRIVER_RIDE_DISAPPEARS_AFTER_SCHEDULED_END')
    }
    await stopButton.waitFor()
    assert.equal(exactShiftQueries.length,1)
    assert.equal(badScope,0)
    assert.ok(driverReads>0)
    const warning=page.locator('[data-operations-read-retry="driver-shift"]')
    for(const observed of ['outage','foreign','malformed']){
     mode=observed
     await page.reload()
     await warning.waitFor()
     assert.equal(await stopButton.count(),0)
     mode='known'
     await warning.getByRole('link',{name:retry[locale],exact:true})[mobile?'tap':'click']()
     await stopButton.waitFor()
     assert.equal(page.url(),origin+'/operations')
    }
    mode='missing'
    await page.reload()
    await page.getByRole('main').waitFor()
    assert.equal(await stopButton.count(),0)
    assert.equal(badScope,0)
    mode='closed'
    await page.reload()
    await page.locator('[data-feature-hidden="true"], [data-app-shell-ready="true"]').first().waitFor()
    assert.equal(await stopButton.count(),0)
    assert.deepEqual(writes,[])
    await checkAssignments()
    await evidence?.finish(page)
    console.log(`Driver active past scheduled shift: ${locale} ${mobile?'mobile':'desktop'}; exact own shift, retry, no foreign or live writes`)
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
