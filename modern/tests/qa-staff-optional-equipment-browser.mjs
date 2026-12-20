import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {decode} from '../../lib/migration/wire.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const id=(n)=>'9523a056-e505-4a43-8c17-'+String(n).padStart(12,'0')
const [actorId,event,other,post,target,foreign,promo,regular,check,foreignCheck]=Array.from({length:10},(_,i)=>id(i+1))
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const path=(task=target,eventId=event,workplace=post)=>'/tasks?event='+eventId+'&workplace='+workplace+'&task='+task+'#task-'+task
const task=(taskId,eventId,title,portal_scope='event_operations',user_id=actorId)=>({
 id:id(100+Number(taskId.slice(-2))),user_id,portal_scope,status:'NOT STARTED',confirmed_at:null,
 tasks:{id:taskId,title,description:null,event_id:eventId,workplace_id:post},
})
const tasks=[task(regular,event,'Fixture ordinary task',null),task(target,event,'Fixture notified task'),
 task(foreign,other,'Fixture wrong event task'),task(promo,event,'Fixture promotion task','promotion'),task(id(50),event,'Fixture other user task','event_operations',id(51))]
const locTime=(diff)=>new Date(Date.now()+diff).toISOString()
const sheet=(checkId,eventId,title)=>({id:checkId,event_id:eventId,workplace_id:post,title,description:null,kind:'opening',status:'open'})
const equipmentCopy={
 nl:['Een deel van de materiaalinformatie kon niet worden geladen.','Materiaal opnieuw laden','Aantal verwerken','Uitgegeven'],
 fr:['Impossible de charger certaines informations sur le matériel.','Recharger le matériel','Quantité à traiter','Distribué'],
 en:['Could not load some equipment information.','Reload equipment information','Quantity','Issued'],
 de:['Einige Materialinformationen konnten nicht geladen werden.','Materialinformationen neu laden','Menge bearbeiten','Ausgegeben'],
}
const settlementCopy={
 nl:['De materiaalstatus is niet beschikbaar.','Materiaalstatus opnieuw controleren'],
 fr:['Le statut du matériel est indisponible.','Revérifier le statut du matériel'],
 en:['Equipment status is unavailable.','Check equipment status again'],
 de:['Der Materialstatus ist nicht verfügbar.','Materialstatus erneut prüfen'],
}
const mediaCopy={
 nl:['Sommige bijlagen of bewijsfoto’s zijn nu niet beschikbaar.','Bijlagelinks opnieuw ophalen','Bekijk bewijsfoto'],
 fr:['Certaines pièces jointes ou photos ne sont pas disponibles pour le moment.','Recharger les liens des pièces jointes','Voir la photo'],
 en:['Some attachments or evidence photos are unavailable right now.','Reload attachment links','View evidence photo'],
 de:['Einige Anhänge oder Beweisfotos sind zurzeit nicht verfügbar.','Links zu Anhängen neu laden','Beweisfoto ansehen'],
}
const attachmentPath='fixture/task-note.html',photoPath='fixture/proof.html'
const issue=id(71),stock=id(72),movement=id(73)
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=process.env.UPT_BROWSER_EVIDENCE_ALL==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'staff-optional-equipment',allSources:true,
}):null
const attachmentOnly=process.env.UPT_STAFF_ATTACHMENT_LIST_ONLY==='1'
const attachmentBefore=process.env.UPT_STAFF_ATTACHMENT_LIST_BEFORE==='1'
const attachmentRetry={
 nl:'Taakbijlagen opnieuw laden', fr:'Recharger les pièces jointes', en:'Reload task attachments', de:'Aufgabenanhänge neu laden',
}
const checklistOnly=process.env.UPT_STAFF_CHECKLIST_ITEMS_ONLY==='1'
const checklistBefore=process.env.UPT_STAFF_CHECKLIST_ITEMS_BEFORE==='1'
const checklistRetry={nl:'Checklistpunten opnieuw laden',fr:'Recharger les points de checklist',
 en:'Reload checklist items',de:'Checklistenpunkte neu laden'}
const settlementWriteOnly=process.env.UPT_STAFF_SETTLEMENT_WRITE_ONLY==='1'
const settlementWriteBefore=process.env.UPT_STAFF_SETTLEMENT_WRITE_BEFORE==='1'
const settlementWriteCopy={
 nl:['BESCHADIGD MELDEN','MELDING ANNULEREN','Notitie (optioneel)','Materiaalstatus controleren'],
 fr:['SIGNALER UN DOMMAGE','ANNULER LA DÉCLARATION','Note (facultatif)','Vérifier le statut du matériel'],
 en:['REPORT DAMAGE','CANCEL REPORT','Note (optional)','Check equipment status'],
 de:['SCHADEN MELDEN','MELDUNG STORNIEREN','Notiz (optional)','Materialstatus prüfen'],
}
const fieldHelpBefore=process.env.UPT_STAFF_EQUIPMENT_HELP_BEFORE==='1'
const equipmentFieldHelp={
 nl:['Vul het aantal stuks in.','Voeg uitleg toe over deze wijziging.'],
 fr:['Indiquez le nombre de pièces.','Ajoutez des précisions sur cette modification.'],
 en:['Enter the number of items.','Add context about this change.'],
 de:['Gib die Stückzahl an.','Ergänze eine Erklärung zu dieser Änderung.'],
}
const checklistReopenOnly=process.env.UPT_STAFF_CHECKLIST_REOPEN_ONLY==='1'
const checklistReopenBefore=process.env.UPT_STAFF_CHECKLIST_REOPEN_BEFORE==='1'
const reopenCopy={
 nl:['PUNT HEROPENEN','Checkliststatus controleren','PUNT VOLTOOIEN','Wijziging kon niet worden opgeslagen.'],
 fr:['ROUVRIR LE POINT','Vérifier le statut de la checklist','TERMINER LE POINT',"Impossible d'enregistrer la modification."],
 en:['REOPEN ITEM','Check checklist status','COMPLETE ITEM','Could not save change.'],
 de:['PUNKT WIEDER ÖFFNEN','Checklistenstatus prüfen','PUNKT ABSCHLIESSEN','Änderung konnte nicht gespeichert werden.'],
}
const optionalShapeOnly=process.env.UPT_STAFF_EQUIPMENT_SHAPE_ONLY==='1'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of Object.keys(equipmentCopy)){
  await Promise.all((attachmentBefore||checklistBefore||settlementWriteBefore||checklistReopenBefore?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let materialMode='unavailable',settlementMode='healthy',mediaMode=attachmentOnly||checklistOnly?'healthy':'stalled'
    let attachmentsMode=attachmentOnly?'unavailable':'healthy'
    let writtenReport=false,writeMode='report',itemReopened=false,itemRace='none'
    let checklistMode=checklistOnly?'malformed':'healthy'
    const checklistOffsets=[]
    const mediaReads=[],openedMedia=[]
    let settlementReads=0
    const materialReads=[]
    const reads=[],actions=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(checklistReopenOnly&&loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
      const input=await new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()}).formData()
      const action=String(input.get('_id')).split('#').at(-1)
      if(action!=='reopenOperationalChecklistItem')return r.fulfill({status:404,json:{}})
      const [fd]=decode(JSON.parse(input.get('_args')),input)
      assert.deepEqual(Object.fromEntries(fd),{item_id:id(75)})
      actions.push(action)
      if(itemRace==='unavailable')return r.fulfill({status:409,json:{code:'checklist_item_write_unconfirmed',error:'fixture receipt lost'}})
      itemReopened=true
      return r.fulfill({status:409,json:{code:'checklist_item_write_unconfirmed',error:'fixture receipt lost'}})
     }
     if(settlementWriteOnly&&loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
      const input=await new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()}).formData()
      const action=String(input.get('_id')).split('#').at(-1)
      if(!['requestInventorySettlement','cancelInventorySettlement'].includes(action))return r.fulfill({status:404,json:{}})
      const [fd]=decode(JSON.parse(input.get('_args')),input)
      if(writeMode==='report'||writeMode==='confirmed-report'){
       assert.equal(action,'requestInventorySettlement')
       assert.deepEqual(Object.fromEntries(fd),{issue_id:issue,quantity:'2',notes:'Fixture draft note',condition:'damaged'})
       writtenReport=true
      }else{
       assert.equal(action,'cancelInventorySettlement')
       assert.deepEqual(Object.fromEntries(fd),{request_id:id(76)})
       writtenReport=false
      }
      actions.push(action)
      if(writeMode==='confirmed-report')return r.fulfill({status:200,json:{value:['undefined'],refresh:true}})
      return r.fulfill({status:409,json:{code:'inventory_write_unconfirmed',error:'fixture receipt lost'}})
     }
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(loc.pathname==='/storage/v1/object/sign/work-media'&&method==='POST'){
      const input=r.request().postDataJSON()
      assert.equal(input.expiresIn,300)
      if(checklistReopenOnly&&!itemReopened){
       assert.ok(input.paths.includes(attachmentPath))
       assert.ok(input.paths.length===1||(input.paths.length===2&&input.paths[1]===photoPath))
      }else assert.deepEqual(input.paths,(checklistOnly||itemReopened)?[attachmentPath]:attachmentOnly&&attachmentsMode!=='healthy'?[photoPath]:[attachmentPath,photoPath])
      mediaReads.push(mediaMode)
      if(mediaMode==='stalled')return
      return r.fulfill({status:200,headers,json:input.paths.map(path=>mediaMode==='partial'&&path===photoPath
       ?{path,error:'not available',signedURL:null}
       :{path,error:null,signedURL:'/object/sign/work-media/'+path+'?token=fixture'})})
     }
     if(loc.pathname==='/storage/v1/object/sign/work-media/'+photoPath&&method==='GET'){
      assert.equal(loc.searchParams.get('token'),'fixture')
      openedMedia.push(photoPath)
      return r.fulfill({status:200,headers,contentType:'text/html',body:'<main>Fixture proof file</main>'})
     }
     if(['task_assignments','operational_checklists','work_attachments','checklist_items'].includes(key))reads.push([key,loc.search])
     if(key==='checklist_items'&&checklistOnly){
      assert.equal(loc.searchParams.get('checklist_id'),'in.('+check+')')
      const offset=Number(loc.searchParams.get('offset')||0)
      checklistOffsets.push(offset)
      if(checklistMode==='malformed')return r.fulfill({status:200,headers,json:null})
      assert.equal(loc.searchParams.get('order'),'sort_order.asc,id.asc')
      assert.equal(loc.searchParams.get('limit'),'100')
      if(offset&&checklistMode==='incomplete')return r.fulfill({status:403,headers,json:{message:'fixture second page failed'}})
      const list=(from,count)=>Array.from({length:count},(_,i)=>({id:id(400+from+i),checklist_id:check,
       label:'Fixture item '+(from+i+1),required:true,requires_photo:false,completed_at:null,completed_by:null,photo_path:null}))
      return r.fulfill({status:200,headers,json:offset===0?list(0,100):list(100,1)})
     }
     if(key==='checklist_items'&&checklistReopenOnly&&itemRace==='offline')
      return r.fulfill({status:503,headers,json:{message:'fixture unavailable'}})
     if(key==='work_attachments'&&attachmentsMode!=='healthy'){
      assert.ok(loc.searchParams.get('task_id')?.includes(target))
      assert.ok(!loc.searchParams.get('task_id')?.includes(foreign))
      if(attachmentsMode==='unavailable')return r.fulfill({status:403,headers,json:{message:'fixture unavailable'}})
      if(attachmentsMode==='malformed')return r.fulfill({status:200,headers,json:[{id:id(74),task_id:foreign,storage_path:attachmentPath}]})
      if(attachmentsMode==='stalled')return
     }
     if(method==='POST'&&/upt_(confirm_task_assignment|update_task_status|set_operational_checklist_item|request_inventory_settlement|cancel_inventory_settlement)/.test(key))actions.push(key)
     const shift=(event_id)=>({event_id,workplace_id:post,scheduled_start:locTime(-1800000),scheduled_end:locTime(1800000)})
     if(['inventory_items','inventory_movements'].includes(key)){
      materialReads.push(key)
      if(key==='inventory_movements'&&materialMode==='unavailable'){
       return r.fulfill({status:503,json:{code:'PGRST000',message:'fixture unavailable'},headers:{...headers,'retry-after':'0'}})
      }
      if(key==='inventory_movements'&&materialMode==='stalled')return
      if(key==='inventory_items'&&materialMode==='malformed-items')return r.fulfill({status:200,json:null,headers})
      if(key==='inventory_movements'&&materialMode==='malformed-movements')return r.fulfill({status:200,json:[null],headers})
     }
     if(key==='inventory_settlement_requests'){
      settlementReads++
      if(settlementMode==='stalled')return
      if(settlementMode==='unavailable')return r.fulfill({status:403,json:{code:'PGRST000',message:'fixture unavailable'},headers})
      if(settlementMode==='malformed')return r.fulfill({status:200,json:null,headers})
      if(settlementMode==='malformed-report')return r.fulfill({status:200,headers,json:[{
       id:id(76),issue_id:issue,user_id:actorId,quantity:1,condition:'returned',status:'unknown',notes:null,decision_note:null,
      }]})
     }
     let json=key==='upt_current_session_context'?[{id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?false:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?1:
      key==='event_members'?[{event_id:event}]:
      key==='events'?[{id:event,name:'Fixture event',start_at:locTime(-7200000),end_at:locTime(7200000)},{id:other,name:'Other event',start_at:locTime(-7200000),end_at:locTime(7200000)}]:
      key==='shifts'?[shift(event),shift(other)]:
      key==='task_assignments'?tasks:
      key==='work_attachments'?[{id:id(74),task_id:target,storage_path:attachmentPath,mime_type:'text/html'}]:
      key==='checklist_items'?[{id:id(75),checklist_id:check,label:'Fixture completed item',required:true,requires_photo:true,completed_at:itemReopened?null:locTime(-1000),completed_by:itemReopened?null:actorId,photo_path:itemReopened?null:photoPath}]:
      key==='inventory_settlement_requests'&&writtenReport?[{id:id(76),issue_id:issue,user_id:actorId,quantity:2,
       condition:'damaged',status:'pending',notes:'Fixture draft note',decision_note:null}]:
      key==='inventory_issues'?[{id:issue,item_id:stock,user_id:actorId,quantity:4,outstanding_quantity:3,notes:null}]:
      key==='inventory_items'?[{id:stock,name:'Fixture assigned walkie'}]:
      key==='inventory_movements'?[{id:movement,item_id:stock,movement_type:'issued',notes:null,created_at:locTime(0),quantity:4}]:
      key==='operational_checklists'?[sheet(check,event,'Fixture current checklist'),sheet(foreignCheck,other,'Fixture other checklist')]:[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    await evidence?.start(page)
    const goto=url=>page.goto(origin+url,{waitUntil:'domcontentloaded'}),touch=link=>mobile?link.tap():link.click()
    const [warn,retryMaterial,quantity,issued]=equipmentCopy[locale]
    await goto(path())
    if(checklistReopenOnly){
     const [label,checkLabel,completeLabel,oldFailure]=reopenCopy[locale]
     const task=page.getByText('Fixture notified task',{exact:true})
     const reopen=page.getByRole('button',{name:label,exact:true})
     const recheck=page.getByRole('button',{name:checkLabel,exact:true})
     const complete=page.getByRole('button',{name:completeLabel,exact:true})
     await task.waitFor()
     itemRace='unavailable'
     await touch(reopen)
     if(checklistReopenBefore){
      await page.getByText(oldFailure,{exact:true}).waitFor()
      assert.equal(await reopen.isEnabled(),true)
      console.log('Reproduced: lost checklist receipt enables immediate resubmission without a status read')
      return
     }
     await recheck.waitFor()
     assert.equal(await reopen.isEnabled(),false)
     assert.equal(await complete.count(),0)
     itemRace='offline'
     await touch(recheck)
     const offline=page.locator('[data-staff-checklist-items-retry]')
     await offline.waitFor()
     assert.equal(await reopen.count(),0)
     assert.equal(await complete.count(),0)
     assert.ok(await task.isVisible())
     itemRace='lost'
     await touch(offline.getByRole('button',{name:checklistRetry[locale],exact:true}))
     await reopen.waitFor()
     assert.equal(await reopen.isEnabled(),true)
     await touch(reopen)
     await recheck.waitFor()
     assert.equal(await reopen.isEnabled(),false)
     await touch(recheck)
     await complete.waitFor()
     assert.equal(await reopen.count(),0)
     assert.deepEqual(actions,['reopenOperationalChecklistItem','reopenOperationalChecklistItem'])
     assert.equal(page.url(),origin+path())
     await evidence?.finish(page)
     console.log('PASS uncertain checklist reopening reconciles without replay',locale,mobile?'mobile':'desktop')
     return
    }
    if(settlementWriteOnly){
     const [reportLabel,cancelLabel,noteLabel,recheckLabel]=settlementWriteCopy[locale]
     const report=page.getByRole('button',{name:reportLabel,exact:true})
     const cancel=page.getByRole('button',{name:cancelLabel,exact:true})
     const noteInput=page.getByRole('textbox',{name:noteLabel,exact:true})
     const amount=page.getByRole('spinbutton',{name:quantity,exact:true})
     const baselineReads=()=>reads.filter(([key])=>key==='task_assignments'||key==='operational_checklists').length
     const panel=page.locator('[data-staff-material-write-unconfirmed]')
     const recheck=panel.getByRole('button',{name:recheckLabel,exact:true})
     await page.getByText('Fixture notified task',{exact:true}).waitFor()
     await report.waitFor()
     const description=field=>field.evaluate(element=>document.getElementById(element.getAttribute('aria-describedby'))?.textContent)
     if(fieldHelpBefore){
      assert.equal(await description(amount),undefined)
      assert.equal(await description(noteInput),undefined)
      console.log('Reproduced missing input instructions on staff equipment forms',locale,mobile?'mobile':'desktop')
      return
     }
     assert.deepEqual(await Promise.all([description(amount),description(noteInput)]),equipmentFieldHelp[locale])
     const limit=Number(await amount.getAttribute('max'))
     await amount.fill(String(limit+1))
     assert.equal(await amount.evaluate(element=>element.validity.rangeOverflow),true)
     assert.deepEqual(actions,[])
     const initial=baselineReads()
     await amount.fill('2')
     await noteInput.fill('Fixture draft note')
     await touch(report)
     if(settlementWriteBefore){
      await page.getByText('Wijziging kon niet worden opgeslagen.',{exact:true}).waitFor()
      assert.equal(await report.isEnabled(),true)
      console.log('Reproduced: uncertain material report can be resubmitted without a fresh read')
      return
     }
     await recheck.waitFor()
     assert.equal(await report.isEnabled(),false)
     assert.equal(await noteInput.inputValue(),'Fixture draft note')
     assert.equal(await amount.inputValue(),'2')
     assert.deepEqual(actions,['requestInventorySettlement'])
     settlementMode='unavailable'
     await touch(recheck)
     const offline=page.locator('[data-staff-settlement-retry]')
     await offline.waitFor()
     assert.equal(await report.count(),0)
     settlementMode='healthy'
     await touch(offline.getByRole('button',{name:settlementCopy[locale][1],exact:true}))
     await cancel.waitFor()
     assert.equal(await report.count(),0,'confirmed pending report is not presented as unsent')
     writeMode='cancel'
     await touch(cancel)
     await recheck.waitFor()
     assert.equal(await cancel.isEnabled(),false)
     await touch(recheck)
     await report.waitFor()
     assert.equal(await cancel.count(),0)
     assert.deepEqual(actions,['requestInventorySettlement','cancelInventorySettlement'])
     writeMode='confirmed-report'
     await amount.fill('2')
     await noteInput.fill('Fixture draft note')
     await touch(report)
     await cancel.waitFor()
     assert.equal(await panel.count(),0)
     assert.deepEqual(actions,['requestInventorySettlement','cancelInventorySettlement','requestInventorySettlement'])
     assert.equal(baselineReads(),initial)
     assert.equal(page.url(),origin+path())
     await evidence?.finish(page)
     console.log('PASS uncertain material report and cancellation recover without replay',locale,mobile?'mobile':'desktop')
     return
    }
    if(checklistOnly){
     const visibleTask=page.getByText('Fixture notified task',{exact:true})
     const title=page.getByText('Fixture current checklist',{exact:true})
     await visibleTask.waitFor()
     await title.waitFor()
     const panel=page.locator('[data-staff-checklist-items-retry]')
     if(checklistBefore){
      assert.equal(await panel.count(),0)
      assert.equal(await page.locator('input[name="item_id"]').count(),0)
      console.log('Reproduced: missing checklist payload appeared as a checklist with no items')
      return
     }
     const retry=panel.getByRole('button',{name:checklistRetry[locale],exact:true})
     await retry.waitFor()
     assert.equal(await page.locator('input[name="item_id"]').count(),0)
     await page.locator('a[href*="task-note.html"]').waitFor()
     const initial=reads.filter(([k])=>k!=='checklist_items').length
     checklistMode='incomplete'
     await touch(retry)
     await retry.waitFor()
     assert.deepEqual(checklistOffsets,[0,0,100])
     assert.equal(await page.getByText('Fixture item 1',{exact:true}).count(),0,'do not render an incomplete list')
     assert.ok(await visibleTask.isVisible())
     assert.ok(await title.isVisible())
     assert.equal(await page.locator('input[name="item_id"]').count(),0)
     checklistMode='healthy'
     await touch(retry)
     await page.getByText('Fixture item 101',{exact:true}).waitFor()
     assert.equal(await panel.count(),0)
     assert.equal(await page.locator('input[name="item_id"]').count(),101)
     assert.deepEqual(checklistOffsets,[0,0,100,0,100])
     assert.equal(reads.filter(([k])=>k!=='checklist_items').length,initial)
     assert.equal(page.url(),origin+path())
     assert.deepEqual(actions,[])
     await evidence?.finish(page)
     console.log('PASS checklist pagination rejects missing pages while tasks remain usable',locale,mobile?'mobile':'desktop')
     return
    }
    if(attachmentOnly){
     if(attachmentBefore){
      await page.getByText('Taken konden niet worden geladen.',{exact:false}).first().waitFor()
      assert.equal(await page.getByText('Fixture notified task',{exact:true}).count(),0)
      console.log('Reproduced: task attachment list outage hid the signed task and checklist')
      return
     }
     const panel=page.locator('[data-staff-attachment-list-retry]')
     const retry=panel.getByRole('button',{name:attachmentRetry[locale],exact:true})
     const shownTask=page.getByText('Fixture notified task',{exact:true})
     const proof=page.getByRole('link',{name:mediaCopy[locale][2],exact:true})
     await shownTask.waitFor()
     await page.getByText('Fixture current checklist',{exact:true}).waitFor()
     await proof.waitFor()
     await retry.waitFor()
     assert.equal(await page.locator('a[href*="task-note.html"]').count(),0)
     const coreReads=()=>reads.filter(([key])=>key!=='work_attachments').length
     const baseline=coreReads()
     for(const mode of ['malformed','stalled']){
      attachmentsMode=mode
      await Promise.all([page.waitForRequest(req=>req.url().includes('/rest/v1/work_attachments')),touch(retry)])
      await retry.waitFor()
      assert.ok(await shownTask.isVisible())
      assert.ok(await proof.isVisible())
      assert.equal(await page.locator('a[href*="task-note.html"]').count(),0)
     }
     attachmentsMode='healthy'
     await touch(retry)
     await page.locator('a[href*="task-note.html"]').waitFor()
     assert.equal(await panel.count(),0)
     assert.equal(coreReads(),baseline,'retry must only reread signed attachment metadata')
     assert.equal(page.url(),origin+path())
     assert.deepEqual(actions,[])
     await evidence?.finish(page)
     console.log('PASS attachment list recovery retains tasks, checklist and proof',locale,mobile?'mobile':'desktop')
     return
    }
    const notice=page.getByRole('status').filter({hasText:warn})
    const field=page.getByRole('spinbutton',{name:quantity,exact:true})
    const checkOptionalShape=async()=>{
     const retry=notice.getByRole('button',{name:retryMaterial,exact:true})
     const name=page.getByText('Fixture assigned walkie',{exact:true})
     const history=page.locator('[data-staff-equipment-movements]')
     for(const mode of ['malformed-items','malformed-movements']){
      materialMode=mode
      const previous=materialReads.length
      await touch(retry)
      await page.waitForFunction(()=>document.querySelector('[data-staff-equipment-retry] button')?.disabled===false)
      assert.ok(materialReads.length>previous)
      await notice.waitFor()
      await name.waitFor()
      assert.equal(await field.inputValue(),'2')
      assert.equal(actions.length,0)
      assert.equal(page.url(),origin+path())
      if(mode==='malformed-movements')await history.waitFor()
     }
     materialMode='healthy'
     await touch(retry)
     await notice.waitFor({state:'hidden'})
     await history.waitFor()
     assert.equal(await field.inputValue(),'2')
    }
    await notice.waitFor()
    await page.getByText('Fixture notified task',{exact:true}).waitFor()
    await page.getByText('Fixture current checklist',{exact:true}).waitFor()
    await page.getByText('Fixture assigned walkie',{exact:true}).waitFor()
    await field.fill('2')
    if(optionalShapeOnly){
     await checkOptionalShape()
     await evidence?.finish(page)
     console.log('PASS malformed optional equipment response preserves known rows and draft',locale,mobile?'mobile':'desktop')
     return
    }
    const originalReads=reads.length
    const [mediaWarning,retryMedia,proof]=mediaCopy[locale]
    const links=page.locator('[data-staff-media-retry]')
    const mediaNotice=links.filter({hasText:mediaWarning})
    const linkRetry=mediaNotice.getByRole('button',{name:retryMedia,exact:true})
    const proofLink=page.getByRole('link',{name:proof,exact:true})
    await mediaNotice.waitFor({timeout:8000})
    assert.equal(await proofLink.count(),0)
    mediaMode='partial'
    await touch(linkRetry)
    const attachment=page.locator('a[href$="'+attachmentPath+'?token=fixture"]')
    await attachment.waitFor()
    await mediaNotice.waitFor()
    assert.equal(await proofLink.count(),0)
    mediaMode='healthy'
    await touch(linkRetry)
    await proofLink.waitFor()
    await mediaNotice.waitFor({state:'hidden'})
    assert.deepEqual(mediaReads,['stalled','partial','healthy'])
    const [popup]=await Promise.all([page.waitForEvent('popup'),touch(proofLink)])
    await popup.getByText('Fixture proof file',{exact:true}).waitFor()
    await popup.close()
    assert.deepEqual(openedMedia,[photoPath])
    assert.equal(await field.inputValue(),'2')
    assert.equal(reads.length,originalReads,'the attachment retry must not reload task data')
    const beforeRetry=materialReads.length
    materialMode='stalled'
    await touch(notice.getByRole('button',{name:retryMaterial,exact:true}))
    await page.waitForFunction(()=>document.querySelector('[data-staff-equipment-retry] button')?.disabled===true)
    await notice.getByRole('button',{name:retryMaterial,exact:true}).and(page.locator('button:not(:disabled)')).waitFor()
    assert.equal(await field.inputValue(),'2')
    assert.equal(reads.length,originalReads,'the optional retry must not reload task data')
    assert.ok(materialReads.length>beforeRetry)
    materialMode='healthy'
    await touch(notice.getByRole('button',{name:retryMaterial,exact:true}))
    await notice.waitFor({state:'hidden'})
    assert.equal(await field.inputValue(),'2')
    const movementHistory=page.locator('[data-staff-equipment-movements]')
    await touch(movementHistory.locator('summary'))
    await movementHistory.getByText('Fixture assigned walkie · '+issued+' · 4',{exact:false}).waitFor()
    assert.equal(page.url(),origin+path())
    assert.equal(reads.length,originalReads)
    assert.deepEqual(actions,[])
    materialMode='unavailable'
    await page.reload({waitUntil:'domcontentloaded'})
    await notice.waitFor()
    await field.fill('2')
    await checkOptionalShape()
    settlementMode='stalled'
    await page.reload({waitUntil:'domcontentloaded'})
    // A material outage must not remove the independently valid notification
    // target, tasks, or checklist. The form must remain unavailable.
    await page.getByText('Fixture notified task',{exact:true}).waitFor({timeout:8000})
    await page.getByText('Fixture current checklist',{exact:true}).waitFor()
    const settlementNotice=page.locator('[data-staff-settlement-retry]')
    const [statusMessage,statusRetry]=settlementCopy[locale]
    const settlementButton=settlementNotice.getByRole('button',{name:statusRetry,exact:true})
    const activateStatusRetry=()=>Promise.all([
     page.waitForRequest(req=>req.method()==='GET'&&new URL(req.url()).pathname==='/rest/v1/inventory_settlement_requests'),
     touch(settlementButton),
    ])
    await settlementNotice.filter({hasText:statusMessage}).waitFor({timeout:8000})
    assert.equal(await field.count(),0,'unconfirmed settlement state cannot enable a material report')
    const noTaskReload=reads.length
    for(const mode of ['unavailable','malformed','malformed-report']){
     const previous=settlementReads
     settlementMode=mode
     await activateStatusRetry()
     await settlementNotice.waitFor()
     assert.ok(settlementReads>previous,'retry rereads the signed settlement status')
     assert.equal(await field.count(),0)
     await page.getByText('Fixture notified task',{exact:true}).waitFor()
    }
    settlementMode='healthy'
    await activateStatusRetry()
    await field.waitFor()
    assert.equal(await field.inputValue(),'3')
    assert.equal(reads.length,noTaskReload,'settlement retry does not reload tasks or checklists')
    assert.equal(page.url(),origin+path())
    assert.deepEqual(actions,[])
    await evidence?.finish(page)
    console.log('PASS optional equipment recovery leaves staff tasks and draft usable',locale,mobile?'mobile':'desktop')
   }finally{await ctx.close()}
  }))
  if(attachmentBefore||checklistBefore||settlementWriteBefore)break
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
