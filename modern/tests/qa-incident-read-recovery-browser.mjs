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
const record=(id,name)=>({id,name,status:'draft',start_at:'2034-01-01T10:00:00Z',end_at:'2034-01-01T12:00:00Z'})
const events=[record(one,'Synthetic Alpha'),record(two,'Synthetic Beta')]
const workplace='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const incident=(id,event_id,message)=>({id,event_id,workplace_id:workplace,message,user_id:actorId,reporter_id:actorId,
 status:'open',created_at:'2034-01-01T10:00:00Z',category:'other',urgency:'normal'})
const alpha=incident('6ebe57fe-949f-4e31-bb5f-da5b0456de88',one,'Synthetic incident Alpha')
const bravo={...incident('482657fe-949f-4e31-bb5f-da5b0456de88',two,'Synthetic incident Bravo'),
 category:'technical',urgency:'high',created_at:'2034-01-02T18:35:00Z',acknowledged_at:'2034-01-02T18:41:00Z'}
const timelineOnly=process.env.UPT_INCIDENT_TIMELINE_ONLY==='1'
const acknowledgement={nl:'Erkend:',fr:'Pris en charge:',en:'Acknowledged:',de:'Bestätigt:'}
const metadata={nl:'Technisch · Hoog',fr:'Technique · Élevée',en:'Technical · High',de:'Technisch · Hoch'}
const emergencyDeadlineOnly=process.env.UPT_INCIDENT_EMERGENCY_DEADLINE_ONLY==='1'
const listDeadlineOnly=process.env.UPT_INCIDENT_LIST_DEADLINE_ONLY==='1'
const contextDeadlineOnly=process.env.UPT_INCIDENT_CONTEXT_DEADLINE_ONLY==='1'
const deadlineBefore=process.env.UPT_INCIDENT_LIST_DEADLINE_BEFORE==='1'||process.env.UPT_INCIDENT_EMERGENCY_DEADLINE_BEFORE==='1'
const replayReceipt=process.env.UPT_INCIDENT_REPLAY_RECEIPT==='1'
const removeAttachmentOnly=replayReceipt||process.env.UPT_INCIDENT_REMOVE_ATTACHMENT==='1'
const queueRetry={nl:'Opnieuw proberen',fr:'Réessayer',en:'Retry',de:'Erneut versuchen'}
const attachmentCopy={
 nl:['Bijlage verwijderen','De melding kon niet worden bewaard','Melding op dit toestel bewaard'],
 fr:['Retirer la pièce jointe','Le signalement n’a pas pu être enregistré','Signalement enregistré sur cet appareil'],
 en:['Remove attachment','The report could not be saved','Report saved on this device'],
 de:['Anhang entfernen','Die Meldung konnte nicht gespeichert werden','Meldung auf diesem Gerät gespeichert'],
}
const malformedHelpOnly=process.env.UPT_INCIDENT_MALFORMED_HELP==='1'
const malformedHelpBefore=malformedHelpOnly&&process.env.UPT_INCIDENT_MALFORMED_HELP_BEFORE==='1'
const malformedEmergencyOnly=process.env.UPT_INCIDENT_MALFORMED_EMERGENCY==='1'
const scopedEmergencyOnly=process.env.UPT_INCIDENT_SCOPED_EMERGENCY==='1'
const malformedEmergencyBefore=process.env.UPT_INCIDENT_MALFORMED_EMERGENCY_BEFORE==='1'
const emergencyContact='Synthetic first-aid desk'
const emergencyRow=event_id=>({event_id,emergency_number:'112',first_aid_contact:emergencyContact,
 security_contact:null,assembly_point:null,procedure:null,updated_at:'2026-01-01T00:00:00Z'})
const mediaPartialOnly=process.env.UPT_INCIDENT_MEDIA_PARTIAL_ONLY==='1'
const mediaDeadlineOnly=process.env.UPT_INCIDENT_MEDIA_DEADLINE_ONLY==='1'
const mediaBefore=process.env.UPT_INCIDENT_MEDIA_BEFORE==='1'
const priorTargetOnly=process.env.UPT_INCIDENT_TARGET_BEFORE==='1', targetOnly=process.env.UPT_INCIDENT_TARGET_ONLY==='1'||priorTargetOnly
const targetDeadlineOnly=process.env.UPT_INCIDENT_TARGET_DEADLINE_ONLY==='1'
const targetDeadlineBefore=targetDeadlineOnly&&process.env.UPT_INCIDENT_TARGET_DEADLINE_BEFORE==='1'
const olderPhoto='fixture/older.png',recentPhoto='fixture/recent.png'
const olderFixtures=Array.from({length:100},(_,i)=>({
 ...incident('8c89a000-0000-4000-8000-'+String(i+1).padStart(12,'0'),two,'Synthetic recent incident '+i),
 photo_path:i<2?recentPhoto:null,
}))
const intakeLabels={
 nl:['Evenement','Werkplek (optioneel)','Betrokken personen (optioneel)','Wat is er aan de hand?'],
 en:['Event','Workplace (optional)','People involved (optional)','What is happening?'],
 fr:['Événement','Poste de travail (facultatif)','Personnes impliquées (facultatif)','Que se passe-t-il ?'],
 de:['Veranstaltung','Arbeitsplatz (optional)','Beteiligte Personen (optional)','Was ist passiert?'],
}
const labels={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'incident-read-recovery-routed',
 tracked:['app/(app)/incidents/page.tsx',...(contextDeadlineOnly?['modern/src/original/incident-access-redirect.tsx']:[]),...(replayReceipt?['lib/crew-queue.ts']:[])],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const before=process.env.UPT_INCIDENT_RECOVERY_BEFORE==='1'
 for(const [locale,retry] of Object.entries(labels)){
  if((deadlineBefore||malformedEmergencyBefore||malformedHelpBefore||targetDeadlineBefore)&&locale!=='nl')continue
  await Promise.all((before||deadlineBefore||malformedEmergencyBefore||malformedHelpBefore||targetDeadlineBefore?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,timezoneId:'America/New_York',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let role='admin', outage='', noContext=false, targetCase='', mediaError='', mediaMissing='', mediaHeld=false
    let contextMode='',guardReads=0,eventContextReads=0
    let holdIncidentList=false, holdEmergency=false, emergencyState='known', malformedHelp=''
    const targetReads=[],signedBatches=[],emergencyReads=[]
    const writes=[], replays=[]
    let incidentReceipt=null
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    const shift={id:'fixture-shift',event_id:two,workplace_id:workplace,scheduled_start:'2025-01-01T00:00:00Z',
     scheduled_end:'2034-01-02T00:00:00Z',events:{name:'Synthetic Beta'},workplaces:{name:'Fixture post B'}}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(replayReceipt&&key==='upt_sync_operation'&&method==='POST'){
      replays.push(r.request().postDataJSON())
      return r.fulfill({status:200,body:JSON.stringify(incidentReceipt),contentType:'application/json',headers})
     }
     if(loc.pathname==='/storage/v1/object/sign/incident-photos'&&method==='POST'){
      const {paths,expiresIn}=r.request().postDataJSON()
      assert.equal(expiresIn,300)
      assert.ok(paths.length<=50&&paths.length===new Set(paths).size)
      signedBatches.push(paths)
      if(mediaHeld)return
      return r.fulfill({status:200,json:paths.filter(path=>path!==mediaMissing).map(path=>({path,signedURL:'/object/sign/incident-photos/'+path,...(path===mediaError?{error:'PRIVATE media'}:{})})),headers})
     }
     if(loc.pathname.startsWith('/storage/v1/object/sign/incident-photos/')&&method==='GET')
      return r.fulfill({status:200,body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRysAAAAASUVORK5CYII=','base64'),contentType:'image/png',headers})
     const exact=loc.searchParams.get('id')
     if(contextDeadlineOnly&&key==='events'&&loc.searchParams.get('select')==='id'&&loc.searchParams.has('start_at')&&loc.searchParams.has('end_at')){
      guardReads++
      if(contextMode==='guard-holds')return
      if(contextMode==='guard-null')return r.fulfill({status:200,body:'null',contentType:'application/json',headers})
     }
     if(contextDeadlineOnly&&key==='events'&&loc.searchParams.get('select')==='id,name,address'){
      eventContextReads++
      if(contextMode==='page-holds')return
     }
     if(malformedHelp===key&&(key!=='events'||loc.searchParams.get('select')==='id,name,address')&&
       (key!=='responsible_assignments'||loc.searchParams.get('select')==='event_id,workplace_id')&&
       (key!=='shifts'||loc.searchParams.get('select')?.includes('events(name),workplaces(name)'))){
      const payload=key==='upt_current_work_context'||key==='events'?'null':'[null]'
      return r.fulfill({status:200,body:payload,contentType:'application/json',headers})
     }
     if(outage==='shifts'&&key==='shifts'&&loc.searchParams.get('select')?.includes('events(name),workplaces(name)'))
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(outage==='events'&&key==='events'&&loc.searchParams.get('select')==='id,name,address')
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(['responsible_assignments','event_emergency_information'].includes(outage)&&key===outage)
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(holdEmergency&&key==='event_emergency_information')return
     if(scopedEmergencyOnly&&key==='event_emergency_information'){
      const selected=loc.searchParams.get('event_id')
      emergencyReads.push(selected)
      if(emergencyState==='unavailable')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      const rows=selected==='in.('+two+')'?[emergencyRow(two)]:[emergencyRow(two),{...emergencyRow(one),updated_at:null}]
      return r.fulfill({status:200,json:rows,headers})
     }
     if(malformedEmergencyOnly&&key==='event_emergency_information'){
      if(emergencyState==='missing')return r.fulfill({status:200,body:'null',contentType:'application/json',headers})
      const rows=emergencyState==='broken'?[null]:emergencyState==='empty'?[]:[
       emergencyRow(one),emergencyRow(two)]
      return r.fulfill({status:200,json:rows,headers})
     }
     if(key==='incidents'){
      if(holdIncidentList&&loc.searchParams.get('order')==='created_at.desc')return
      const incoming=loc.searchParams.get('event_id')
      if(outage==='incidents')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
      if(targetCase&&loc.searchParams.get('order')==='id.asc'){
       assert.equal(exact,null,'the notification ID must not be sent to the database')
       assert.equal(incoming,'eq.'+two)
       assert.equal(loc.searchParams.get('workplace_id'),'eq.'+workplace)
       assert.equal(loc.searchParams.get('or'),role==='staff'?'(reporter_id.eq.'+actorId+',user_id.eq.'+actorId+')':null)
       const offset=Number(loc.searchParams.get('offset')||0)
       targetReads.push([incoming,offset])
       if(targetCase==='held'&&offset>0)return
       const old={...bravo,photo_path:olderPhoto,...(targetCase==='outside'?{user_id:unavailable,reporter_id:unavailable}:{})}
       const rows=offset===0?Array.from({length:500},(_,index)=>
        ({...olderFixtures[index%100],id:'e193b000-0000-4000-8000-'+String(index+1).padStart(12,'0')})):
        targetCase==='failed'?[]:[old]
       return r.fulfill({status:200,json:rows,headers:{...headers,'access-control-expose-headers':'Content-Range',
        'content-range':(rows.length?`${offset}-${offset+rows.length-1}`:'*')+'/501'}})
      }
      if(targetCase)return r.fulfill({status:200,json:olderFixtures,headers:{...headers,'access-control-expose-headers':'Content-Range','content-range':'0-99/101'}})
      const rows=incoming==='eq.'+unavailable?[]:[alpha,bravo] // extra row verifies defensive scope in the rendered output
      return r.fulfill({status:200,json:rows,headers:{...headers,'access-control-expose-headers':'content-range','content-range':rows.length?'0-1/2':'*/0'}})
     }
     if(method==='POST'&&/incident.*(resolve|ack|report)/.test(key))writes.push(key)
     let matching=exact?.startsWith('eq.')?events.filter(e=>e.id===exact.slice(3)):events
     if(key==='events'&&exact==='eq.'+two&&role==='admin'){
      assert.equal(loc.searchParams.has('start_at'),false,'Admin dossier includes completed non-archived events')
      matching=matching.map(e=>({...e,status:'closed'}))
     }
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null},{portal:'promotion',role:'promoter',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='upt_current_work_context'&&role!=='admin'&&!noContext?[{...shift,shift_id:shift.id,event_name:'Synthetic Beta',workplace_name:'Fixture post B'}]:
      key==='shifts'&&role!=='admin'?[shift]:
      key==='responsible_assignments'?[{event_id:two,workplace_id:workplace}]:
      key==='events'?matching:
      key==='event_emergency_information'&&emergencyDeadlineOnly?[emergencyRow(one),emergencyRow(two)]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const goto=url=>page.goto(url,{waitUntil:'domcontentloaded'}), touch=target=>mobile?target.tap():target.click()
    const query='?event='+two+'&workplace='+workplace+'&incident='+bravo.id
    const list=page.locator('#incident-'+bravo.id)
    const verifyMetadata=async()=>{
     const heading=list.locator('[data-incident-metadata]')
     await heading.waitFor()
     const text=await heading.textContent()
     assert.ok(text.includes(metadata[locale]),text)
     assert.match(text,/19:35/)
     const timeline=await list.innerText()
     assert.ok(timeline.includes(acknowledgement[locale]),timeline)
     assert.match(timeline,/19:41/)
    }
    const online=async target=>{await list.waitFor();assert.equal(page.url(),target);await verifyMetadata()}
    const start=async target=>{await evidence?.start(page);await goto(target)}
    const recover=async (target,kind)=>{
     const panel=page.locator('[data-incident-read-retry="'+kind+'"]')
     const link=panel.getByRole('link',{name:retry,exact:true})
     await link.waitFor()
     if(kind==='emergency')await list.waitFor()
     else assert.equal(await list.count(),0)
     assert.equal(page.url(),target)
     assert.doesNotMatch(await panel.textContent(),/PRIVATE/)
     outage=''
     contextMode=''
     await evidence?.finish(page)
     await evidence?.start(page)
     await touch(link)
     await online(target)
     assert.equal(await panel.count(),0)
     await evidence?.finish(page)
    }
    const target=origin+'/incidents'+query
    const office=origin+'/portals/administration/modules/incidents'+query+'&help=1'
    if(timelineOnly){
     for(const [activeRole,url] of [['responsible_lead',target],['admin',office]]){
      role=activeRole
      await start(url)
      await online(url)
      assert.equal(await list.getByText(bravo.message,{exact:true}).count(),1)
      console.log('PASS routed incident timeline language and Brussels time',activeRole,locale,mobile?'mobile':'desktop')
     }
     await evidence?.finish(page)
     return
    }
    if(targetDeadlineOnly){
     await page.clock.install()
     const secondPage=request=>{
      const url=new URL(request.url())
      return url.pathname==='/rest/v1/incidents'&&url.searchParams.get('order')==='id.asc'&&url.searchParams.get('offset')==='500'
     }
     const scenarios=[['responsible_lead',target],['admin',office]]
     for(const [activeRole,url] of (targetDeadlineBefore?scenarios.slice(0,1):scenarios)){
      role=activeRole;targetCase='held';targetReads.length=0;signedBatches.length=0
      const started=page.waitForRequest(secondPage)
      const interrupted=targetDeadlineBefore?null:page.waitForEvent('requestfailed',{predicate:secondPage})
      await start(url)
      await started
      await page.clock.fastForward(6500)
      const panel=page.locator('[data-incident-target-retry]')
      if(targetDeadlineBefore){
       await assert.rejects(panel.waitFor({timeout:2200}),{name:'TimeoutError'})
       assert.equal(await page.getByText('Synthetic recent incident 0',{exact:true}).count(),0)
       assert.deepEqual(targetReads,[['eq.'+two,0],['eq.'+two,500]])
       console.log('REPRO held second incident page blocks both the older link and recent reports')
       return
      }
      assert.match((await interrupted).failure()?.errorText??'',/abort/i)
      await panel.getByRole('alert').waitFor()
      await page.getByText('Synthetic recent incident 0',{exact:true}).waitFor()
      assert.equal(await list.count(),0)
      assert.deepEqual(targetReads,[['eq.'+two,0],['eq.'+two,500]])
      assert.deepEqual(signedBatches,[[recentPhoto]])
      assert.equal(page.url(),url)
      targetCase='older'
      await touch(panel.getByRole('link',{name:retry,exact:true}))
      await online(url)
      assert.equal(await panel.count(),0)
      assert.deepEqual(targetReads,[['eq.'+two,0],['eq.'+two,500],['eq.'+two,0],['eq.'+two,500]])
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log('PASS stalled older incident does not block the list and recovers on the same route',activeRole,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(contextDeadlineOnly){
     role='staff'
     const history=()=>page.evaluate(()=>location.pathname+location.search)
     for(const mode of ['guard-holds','guard-null','page-holds']){
      contextMode=mode
      const previousReads=guardReads,previousContext=eventContextReads
      await start(target)
      if(mode==='page-holds')await recover(target,'context')
      else{await online(target);await evidence?.finish(page)}
      assert.equal(await history(),'/incidents'+query)
      assert.ok(guardReads>previousReads,'the routed Original precheck ran')
      assert.ok(eventContextReads>previousContext,'the authoritative page actually ran')
     }
     assert.deepEqual(writes,[])
     console.log('PASS routed incidents recover unknown precheck and page scope without redirect',locale,mobile?'mobile':'desktop')
     return
    }
    if(removeAttachmentOnly){
     role='staff'
     const formUrl=origin+'/incidents'
     await start(formUrl)
     const form=page.locator('form').filter({has:page.locator('[data-action="incident-submit"]')})
     const input=form.locator('input[type="file"]'), message=form.locator('textarea[name="message"]')
     const submit=form.locator('[data-action="incident-submit"]')
     const [remove,failed,saved]=attachmentCopy[locale]
     const removeButton=form.getByRole('button',{name:remove,exact:true})
     const fixtureText='Synthetic report: remove unusable attachment'
     await message.fill(fixtureText)
     await form.locator('select[name="urgency"]').selectOption('high')
     await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}))
     assert.equal(await removeButton.count(),0)
     await input.setInputFiles({name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)})
     await touch(submit)
     await form.getByRole('status').filter({hasText:failed}).waitFor()
     assert.equal(await message.inputValue(),fixtureText)
     await touch(removeButton)
     assert.equal(await input.evaluate(el=>el.files.length),0)
     assert.equal(await input.evaluate(el=>el===document.activeElement),true)
     assert.equal(await message.inputValue(),fixtureText)
     assert.equal(await form.locator('select[name="urgency"]').inputValue(),'high')
     assert.equal(await removeButton.count(),0)
     await touch(submit)
     await form.getByRole('status').filter({hasText:saved}).waitFor()
     const readQueue=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('uptilldawn-operations',2)
      req.onerror=()=>reject(req.error)
      req.onsuccess=()=>{
       const db=req.result, tx=db.transaction(['operations','uploads'])
       const a=tx.objectStore('operations').getAll(), b=tx.objectStore('uploads').getAll()
       tx.onerror=()=>reject(tx.error)
       tx.oncomplete=()=>{db.close();resolve([a.result,b.result])}
      }
     }))
     const [operations,uploads]=await readQueue()
     assert.deepEqual(uploads,[])
     assert.equal(operations.length,1)
     assert.equal(operations[0].userId,actorId)
     assert.equal(operations[0].type,'incident')
     assert.deepEqual(operations[0].payload,{event_id:two,workplace_id:workplace,message:fixtureText,
      category:'general',urgency:'high',people_involved:''})
     assert.equal(await message.inputValue(),'')
     assert.equal(page.url(),formUrl)
     assert.deepEqual(writes,[])
     if(replayReceipt){
      const [original]=operations
      const expected={p_id:original.id,p_type:'incident',p_payload:original.payload}
      const attention=page.locator('[data-sync-state="error"]')
      const retryButton=attention.getByRole('button',{name:queueRetry[locale],exact:true})
      assert.deepEqual(replays,[])
      await page.evaluate(()=>{
       Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true})
       window.dispatchEvent(new Event('online'))
      })
      await retryButton.waitFor()
      assert.deepEqual(replays,[expected])
      const [retained]=await readQueue()
      assert.deepEqual(retained.map(({id,payload,attempts})=>({id,payload,attempts})),[
       {id:original.id,payload:original.payload,attempts:1},
      ])
      incidentReceipt={id:bravo.id}
      await touch(retryButton)
      await attention.waitFor({state:'hidden'})
      await page.locator('[data-sync-state]').waitFor({state:'hidden'})
      assert.deepEqual(replays,[expected,expected])
      assert.deepEqual(await readQueue(),[[],[]])
      assert.equal(page.url(),formUrl)
     }
     await evidence?.finish(page)
     console.log(replayReceipt?'PASS routed incident retains unknown receipt and retries the same operation':'PASS routed incident attachment removal preserves draft and queues exactly one text report',locale,mobile?'mobile':'desktop')
     return
    }
    if(malformedHelpOnly){
     const promotion=origin+'/portals/promotion/help'
     const scenarios=malformedHelpBefore?[['staff',target,'incidents','list'],['staff',promotion,'upt_current_work_context','context']]:
      [['staff',target,'incidents','list'],['admin',office,'incidents','list'],['staff',promotion,'incidents','list'],
       ['staff',promotion,'upt_current_work_context','context'],['staff',promotion,'shifts','context'],['admin',office,'events','context']]
     for(const [activeRole,base,relation,kind] of scenarios){
      role=activeRole
      malformedHelp=relation
      await start(base)
      const warning=page.locator('[data-incident-read-retry="'+kind+'"]')
      if(malformedHelpBefore){
       await assert.rejects(warning.waitFor({timeout:3000}),{name:'TimeoutError'})
       console.log('REPRO: malformed successful Help read has no retry',relation)
       continue
      }
      try{await warning.waitFor()}catch(error){throw new Error('Missing retry for '+relation+' on '+base+' ('+await page.locator('main').first().textContent().catch(()=>null)+')',{cause:error})}
      if(kind==='list'&&activeRole==='staff')await page.getByLabel(intakeLabels[locale][3],{exact:true}).waitFor()
      assert.equal(page.url(),base)
      malformedHelp=''
      await touch(warning.getByRole('link',{name:retry,exact:true}))
      await online(base)
      assert.equal(await warning.count(),0)
      await evidence?.finish(page)
     }
     assert.deepEqual(writes,[])
     if(!malformedHelpBefore)console.log('PASS malformed Help reads recover without changing portals',locale,mobile?'mobile':'desktop')
     return
    }
    if(scopedEmergencyOnly){
     for(const activeRole of ['staff','responsible_lead']){
      role=activeRole
      const base=origin+'/incidents'+query
      const warning=page.locator('[data-incident-read-retry="emergency"]')
      const contact=page.getByText(emergencyContact,{exact:true})
      emergencyReads.length=0
      emergencyState='unavailable'
      await start(base)
      await online(base)
      await warning.waitFor()
      assert.equal(await contact.count(),0)
      emergencyState='known'
      await touch(warning.getByRole('link',{name:retry,exact:true}))
      await online(base)
      await contact.waitFor()
      await warning.waitFor({state:'detached'})
      assert.deepEqual(emergencyReads,['in.('+two+')','in.('+two+')'])
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log('PASS routed emergency contact retries only the confirmed selected event',activeRole,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(malformedEmergencyOnly){
     const promotion=origin+'/portals/promotion/help'
     const scenarios=malformedEmergencyBefore?[['staff',target]]:[['staff',target],['staff',promotion],['admin',office]]
     for(const [activeRole,base] of scenarios){
      role=activeRole
      for(const value of ['missing','broken']){
       emergencyState=value
       await start(base)
       const warning=page.locator('[data-incident-read-retry="emergency"]')
       if(malformedEmergencyBefore){
        await assert.rejects(warning.waitFor({timeout:4000}),{name:'TimeoutError'})
        assert.equal(page.url(),base)
        console.log('REPRO: missing emergency payload gives no same-route retry')
        return
       }
       await warning.waitFor()
       await list.waitFor()
       if(activeRole==='staff')await page.getByLabel(intakeLabels[locale][3],{exact:true}).waitFor()
       assert.equal(page.url(),base)
       emergencyState=value==='missing'?'empty':'known'
       await touch(warning.getByRole('link',{name:retry,exact:true}))
       await warning.waitFor({state:'detached'})
       if(emergencyState==='known')await page.getByText(emergencyContact,{exact:true}).waitFor()
       assert.equal(page.url(),base)
       await evidence?.finish(page)
      }
     }
     assert.deepEqual(writes,[])
     console.log('PASS malformed emergency response preserves forms and same-route recovery',locale,mobile?'mobile':'desktop')
     return
    }
    if(listDeadlineOnly||emergencyDeadlineOnly){
     await page.clock.install()
     const scenarios=[['staff',target],['admin',office]]
     for(const [activeRole,base] of (deadlineBefore?scenarios.slice(0,1):scenarios)){
      role=activeRole
      holdIncidentList=!emergencyDeadlineOnly
      holdEmergency=emergencyDeadlineOnly
      const started=page.waitForRequest(r=>{
       const u=new URL(r.url())
       if(emergencyDeadlineOnly)return u.pathname==='/rest/v1/event_emergency_information'
       return u.pathname==='/rest/v1/incidents'&&u.searchParams.get('order')==='created_at.desc'
      })
      await start(base)
      await started
      await page.clock.fastForward(deadlineBefore?22000:6500)
      const pending=page.locator('[data-incident-read-retry="'+(emergencyDeadlineOnly?'emergency':'list')+'"]')
      if(deadlineBefore){
       await assert.rejects(pending.waitFor({timeout:2200}),{name:'TimeoutError'})
       assert.equal(await list.count(),0)
       console.log('REPRO held '+(emergencyDeadlineOnly?'emergency information':'incident list')+' has no same-route retry')
       return
      }
      await pending.waitFor()
      if(activeRole==='staff')await page.getByLabel(intakeLabels[locale][3],{exact:true}).waitFor()
      if(emergencyDeadlineOnly){
       await online(base)
       assert.equal(await page.getByText(emergencyContact,{exact:true}).count(),0)
      }else assert.equal(await list.count(),0)
      assert.equal(page.url(),base)
      holdIncidentList=false
      holdEmergency=false
      await touch(pending.getByRole('link',{name:retry,exact:true}))
      await online(base)
      if(emergencyDeadlineOnly)await page.getByText(emergencyContact,{exact:true}).waitFor()
      assert.equal(await pending.count(),0)
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log('PASS stalled '+(emergencyDeadlineOnly?'emergency information':'incident list')+' keeps appropriate controls available',activeRole,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(mediaPartialOnly){
     for(const [activeRole,base] of [['staff',target],['admin',office]]){
      role=activeRole;targetCase='older'
      for(const problem of ['error','missing']){
       mediaError=problem==='error'?olderPhoto:''
       mediaMissing=problem==='missing'?olderPhoto:''
       await goto(base)
       await list.waitFor()
       await page.locator('img[src*="'+recentPhoto+'"]').first().waitFor()
       assert.equal(await list.locator('img').count(),0)
       const recover=page.locator('[data-incident-media-retry]').getByRole('link',{name:retry,exact:true})
       await recover.waitFor({timeout:4000})
       mediaError='';mediaMissing=''
       await touch(recover)
       await list.locator('img').waitFor()
       assert.equal(await recover.count(),0)
       assert.equal(page.url(),base)
       assert.deepEqual(writes,[])
       console.log('PASS partial incident photos retain available images and offer same-page recovery',problem,activeRole,locale,mobile)
      }
     }
     return
    }
    if(!before&&!priorTargetOnly){
     await page.clock.install()
     for(const [activeRole,base] of [['staff',target],['admin',office]]){
      role=activeRole;targetCase='older';mediaHeld=true;signedBatches.length=0
      const media=page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname==='/storage/v1/object/sign/incident-photos')
      await evidence?.start(page)
      await goto(base)
      await media
      await page.clock.fastForward(mediaBefore?25000:4700)
      const recoverMedia=page.locator('[data-incident-media-retry]').getByRole('link',{name:retry,exact:true})
      if(mediaBefore){
       assert.equal(await list.count(),0,'the known incident is blocked by optional media on the old build')
       assert.equal(await recoverMedia.count(),0)
      }else{
       await recoverMedia.waitFor()
       await online(base)
       assert.equal(await list.locator('img,video').count(),0)
       mediaHeld=false
       await touch(recoverMedia)
       await list.locator('img').waitFor()
       assert.equal(await recoverMedia.count(),0)
       assert.equal(page.url(),base)
      }
      assert.ok(signedBatches.length>0&&signedBatches.every(batch=>JSON.stringify(batch)===JSON.stringify([olderPhoto,recentPhoto])))
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log(mediaBefore?'REPRO stalled attachment suppresses incident after 25 seconds':'PASS optional incident media deadline and same-portal recovery',activeRole,locale,mobile?'mobile':'desktop')
     }
     mediaHeld=false;role='admin';targetCase='';signedBatches.length=0;targetReads.length=0
     if(mediaDeadlineOnly||mediaBefore)return
    }
    if(!before){
     const scenarios=[['admin',target],['admin',office],['responsible_lead',target],['staff',target],['admin',target+'&scope=dossier']]
     const chosen=targetOnly?scenarios:[scenarios[(Object.keys(labels).indexOf(locale)+Number(mobile))%scenarios.length]]
     for(const [activeRole,base] of chosen){
      role=activeRole;targetCase='older'
      const url=base+'&older='+role
      targetReads.length=0;signedBatches.length=0
      await evidence?.start(page)
      await goto(url)
      const newest=page.getByText('Synthetic recent incident 0',{exact:true})
      await newest.waitFor()
      if(priorTargetOnly){
       assert.equal(await list.count(),0)
       assert.deepEqual(targetReads,[])
       console.log('Reproduced older incident link falling outside the recent list',locale,mobile?'mobile':'desktop',role,new URL(url).pathname)
       continue
      }
      await list.waitFor()
      assert.equal(page.url(),url)
      assert.deepEqual(targetReads,[['eq.'+two,0],['eq.'+two,500]])
      await verifyMetadata()
      const image=list.locator('img')
      await image.waitFor()
      assert.ok((await image.getAttribute('src')).endsWith('/incident-photos/'+olderPhoto))
      assert.deepEqual(signedBatches,[[olderPhoto,recentPhoto]])
      if(targetOnly&&locale==='nl'&&!mobile&&activeRole==='admin'&&base===target){
       mediaError=olderPhoto;signedBatches.length=0
       await page.reload({waitUntil:'domcontentloaded'})
       await list.waitFor()
       assert.equal(await image.count(),0,'do not render a URL supplied alongside a storage error')
       assert.deepEqual(signedBatches,[[olderPhoto,recentPhoto]])
       mediaError=''
      }
      targetCase='failed';targetReads.length=0;signedBatches.length=0
      await page.reload({waitUntil:'domcontentloaded'})
      const panel=page.locator('[data-incident-target-retry]')
      await panel.getByRole('alert').waitFor()
      await newest.waitFor()
      assert.equal(await list.count(),0)
      assert.deepEqual(signedBatches,[[recentPhoto]])
      assert.doesNotMatch(await panel.textContent(),/PRIVATE/)
      targetCase='older'
      await touch(panel.getByRole('link',{name:retry,exact:true}))
      await list.waitFor()
      assert.equal(page.url(),url)
      assert.deepEqual(targetReads,[['eq.'+two,0],['eq.'+two,500],['eq.'+two,0],['eq.'+two,500]])
      if(activeRole==='staff'){
       targetCase='outside';signedBatches.length=0
       await page.reload({waitUntil:'domcontentloaded'})
       await newest.waitFor()
       assert.equal(await list.count(),0)
       assert.equal(await panel.count(),0)
       assert.deepEqual(signedBatches,[[recentPhoto]])
      }
      if(activeRole==='responsible_lead'){
       targetCase='older';targetReads.length=0
       const outside=new URL(url)
       outside.searchParams.set('workplace',unavailable)
       await goto(outside.href)
       await newest.waitFor()
       assert.equal(await list.count(),0)
       assert.deepEqual(targetReads,[],'do not look up incidents for a workplace outside the signed assignment')
      }
      await evidence?.finish(page)
      console.log('PASS older incident link and isolated same-route retry',locale,mobile?'mobile':'desktop',role,new URL(url).pathname)
     }
     targetCase='';role='admin'
     if(targetOnly){assert.deepEqual(writes,[]);return}
    }
    outage='incidents'
    await start(target)
    if(before){
     await page.getByText('Meldingen konden niet worden geladen.',{exact:true}).waitFor()
     assert.equal(await page.getByRole('link',{name:retry,exact:true}).count(),0)
     console.log('Reproduced exact notification becoming a dead end during a temporary incident list read failure')
     role='staff'
     noContext=true
     outage='shifts'
     await goto(target)
     await page.waitForURL(/\/events(?:$|\?)/)
     console.log('Reproduced redirect to Events when the active shifts read fails')
     assert.deepEqual(writes,[])
     return
    }
    await recover(target,'list')
    outage='incidents'
    await start(office)
    await recover(office,'list')
    role='staff'
    noContext=true
    for(const kind of ['shifts','events']){
     outage=kind
     await start(target)
     await recover(target,'context')
    }
    outage='incidents'
    await start(target)
    await page.locator('form textarea[name="message"]').waitFor()
    const form=page.locator('form').filter({has:page.locator('[data-action="incident-submit"]')})
    const [eventLabel,workplaceLabel,peopleLabel,descriptionLabel]=intakeLabels[locale]
    for(const [name,label,role] of [['event',eventLabel,'combobox'],['workplace',workplaceLabel,'combobox'],
      ['people_involved',peopleLabel,'textbox'],['message',descriptionLabel,'textbox']]){
     const control=form.getByRole(role,{name:label,exact:true})
     assert.equal(await control.getAttribute('name'),name)
     assert.equal(await control.locator('xpath=ancestor::label').count(),1)
    }

    await recover(target,'list')
    outage='event_emergency_information'
    await start(target)
    await page.locator('form textarea[name="message"]').waitFor()
    await recover(target,'emergency')
    role='responsible_lead'
    outage='responsible_assignments'
    await start(target)
    await recover(target,'list')
    assert.equal(await page.getByText(alpha.message,{exact:true}).count(),0)
    role='staff'
    const promotion=origin+'/portals/promotion/help'
    outage='shifts'
    await start(promotion)
    await recover(promotion,'context')
    assert.equal(await page.getByText(alpha.message,{exact:true}).count(),0)
    assert.deepEqual(writes,[])
    console.log('PASS incident notification and office Help retry in the same selection',locale,mobile?'mobile':'desktop')
   }finally{await ctx.close()}
  }))
  if(before)break
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
