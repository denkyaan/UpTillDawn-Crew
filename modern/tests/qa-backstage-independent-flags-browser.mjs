import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const receiptBaseline=process.env.UPT_BACKSTAGE_RECEIPT_BASELINE==='1'
const malformed=receiptBaseline||process.env.UPT_BACKSTAGE_UNEXPECTED_RECEIPT==='1'
const writeBefore=process.env.UPT_BACKSTAGE_WRITE_BEFORE==='1'
const stallWrite=writeBefore||process.env.UPT_BACKSTAGE_STALL_WRITE==='1'
const port=stallWrite?55468:55467, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)

const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:malformed?'backstage-unexpected-receipt':stallWrite?'backstage-stalled-write':'backstage-independent-flags',
 tracked:['components/crew/backstage-artist-checklist.tsx','components/crew/guestlist-entrance-client.tsx'],
}):null
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const role=malformed?'admin':'responsible_lead'
const profile={id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin)
 const asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

 const searchLabels={nl:['Zoek in de gastenlijst','Artiest'],en:['Search the guest list','Artist'],fr:['Rechercher dans la liste des invités','Artiste'],de:['Gästeliste durchsuchen','Künstler']}
 const fieldNames={nl:['Drank voor artiest','Backstage- en hospitalitynotities'],fr:['Boissons pour l’artiste','Notes d’accueil en coulisses'],en:['Drinks for the artist','Backstage hospitality notes'],de:['Getränke für den Künstler','Notizen zur Backstage-Betreuung']}
 const words={nl:"Artiestenstatus opnieuw ophalen",en:"Refresh artist status",fr:"Actualiser le statut des artistes",de:"Künstlerstatus aktualisieren"}
 const event="7daecb13-45cc-4689-a306-3fcf7152c9e6",rowId="c4ca44da-88b6-44d5-aa60-57ab23577d99",workplaceId="829d120d-7f6a-4b2d-8fe1-0359edd29fa7"
 const eventRow={id:event,name:"QA Backstage Event",status:"active",start_at:"2026-01-01T00:00:00Z",end_at:"2027-01-01T00:00:00Z"}
 for(const [locale,retry] of Object.entries(words)){
  await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,serviceWorkers:"block",viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:"sb-127-auth-token",value:"base64-"+encode(session),url:origin},{name:"uptilldawn-language",value:locale,url:origin}])
   let backstageSocket,topic,guestChange,checklistChange,joinRef,entrance,tracked=[],updates=[],checklistReads=0,listReads=0,listPartial=false
   const row={id:rowId,event_id:event,name:"Élodie Noël",entry_type:"artist",spots_total:3,spots_checked_in:0,notes:null,source:"manual",source_document_name:null,last_checked_in_at:null,arrival_notified_at:null,is_active:true}
   const checklist={guestlist_entry_id:rowId,event_id:event,drinks:null,hospitality_notes:null,drinks_ready:false,artist_received:false,drinks_ready_at:null,artist_received_at:null}
   await ctx.routeWebSocket('**/*',ws=>{
    ws.onMessage(raw=>{
     const msg=typeof raw==="string"?raw:raw.toString("utf8")
     let m;try{m=JSON.parse(msg)}catch{return}
     if(Array.isArray(m))m={join_ref:m[0],ref:m[1],topic:m[2],event:m[3],payload:m[4],array:true}
     if(m.event==="phx_join"){
      const changes=(m.payload.config.postgres_changes??[]).map((filter,i)=>({...filter,id:i+1}))
      if(m.topic.includes("backstage-artists")){
       backstageSocket=ws;topic=m.topic;joinRef=m.join_ref;guestChange=changes.find(x=>x.table==="event_guestlist_entries")?.id
       checklistChange=changes.find(x=>x.table==="artist_backstage_checklists")?.id
      }
      if(m.topic.includes('guestlist:')){
       entrance={ws,topic:m.topic,joinRef:m.join_ref,change:changes.find(row=>row.table==='event_guestlist_entries')?.id}
      }
      const payload={status:"ok",response:{postgres_changes:changes}}
      ws.send(JSON.stringify(m.array?[m.join_ref,m.ref,m.topic,"phx_reply",payload]:{topic:m.topic,event:"phx_reply",payload,ref:m.ref}))
     }else if(m.event==="heartbeat"||m.event==="phx_leave"){
      const payload={status:"ok",response:{}}
      ws.send(JSON.stringify(m.array?[m.join_ref,m.ref,m.topic,"phx_reply",payload]:{topic:m.topic,event:"phx_reply",payload,ref:m.ref}))
     }
    })
   })
   await ctx.route("**/*",async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split("/").at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith("/api"))return r.continue()
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={"access-control-allow-origin":origin,"access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,HEAD,OPTIONS","access-control-expose-headers":"content-range,retry-after","retry-after":"0","content-range":"0-0/1"}
    if(method==="OPTIONS")return r.fulfill({status:204,headers})
    assert.notEqual(key,"upt_guestlist_checkin","changing hospitality must not register an entrance check-in")
    if(key==="upt_backstage_artist_checklist_update"){
     assert.equal(method,"POST")
     const args=r.request().postDataJSON()
     updates.push(args)
     if(updates.length===1){
      assert.deepEqual(args,{p_entry:rowId,p_drinks_ready:true,p_artist_received:null})
      // An independent desk recorded artist receipt after this page loaded.
      // Commit drinks, then return an uncertain network response.
      checklist.artist_received=true
      checklist.drinks_ready=true
      if(stallWrite)return
      if(malformed)return r.fulfill({status:200,json:{unexpected:true},headers})
      return r.fulfill({status:503,json:{message:"PRIVATE transport detail"},headers})
     }
     assert.deepEqual(args,{p_entry:rowId,p_drinks_ready:null,p_artist_received:false})
     checklist.artist_received=false
     return r.fulfill({status:204,headers})
    }
    let json=key==="upt_current_session_context"||key==="upt_current_profile"?[profile]:loc.pathname==="/auth/v1/user"?actor:key==="upt_chat_unread_total"||key==="upt_notification_badge_count"?0:[]
    if(key==="upt_is_admin")json=malformed
    if(key==="events")json=[eventRow]
    if(key==="responsible_assignments")json=[{event_id:event,user_id:actorId,workplace_id:workplaceId}]
    if(key==="event_guestlist_entries"){
     if(loc.searchParams.get("entry_type")==="eq.artist")tracked.push(Object.fromEntries(loc.searchParams))
     if(loc.searchParams.get('select')?.includes('source_document_name')&&r.request().headers().prefer?.includes('count=exact')){
      listReads++
      if(listPartial)headers['content-range']='0-0/2'
     }
     json=[row]
    }
    if(key==="artist_backstage_checklists"){
     assert.equal(loc.searchParams.get("event_id"),"eq."+event)
     checklistReads++
     json=[checklist]
    }
    if((r.request().headers().accept||"").includes("application/vnd.pgrst.object")&&Array.isArray(json))json=json[0]??null
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage(),errors=[]
   page.on("pageerror",error=>errors.push(error.message))
   page.setDefaultTimeout(13_000)
   if(stallWrite){
    await page.clock.install()
    await page.addInitScript(()=>{
     const nativeFetch=window.fetch.bind(window)
     window.stalledBackstageRequests=0
     window.fetch=(input,init)=>{
      const url=input instanceof Request?input.url:String(input)
      if(url.endsWith('/rpc/upt_backstage_artist_checklist_update')&&window.stalledBackstageRequests===0){
       ++window.stalledBackstageRequests
       // The request can be committed even if the client's fetch promise never settles.
       void nativeFetch(input,init).catch(()=>{})
       return new Promise(()=>{})
      }
      return nativeFetch(input,init)
     }
    })
   }
   await evidence?.start(page)
   await page.goto(origin+"/guestlist?event="+event,{waitUntil:"domcontentloaded"})
   const arrival=page.locator("[data-artist-arrival]")
   const refresh=page.getByRole("button",{name:retry,exact:true})
   await arrival.waitFor().catch(async error=>{console.error(page.url(),(await page.locator("body").innerText()).slice(0,2000));throw error})
   for(let i=0;i<60&&!guestChange;i++)await page.waitForTimeout(100)
   assert.ok(guestChange,"real compiled socket must subscribe to scoped event_guestlist_entries")
   for(let i=0;i<60&&!tracked.length;i++)await page.waitForTimeout(100)
   assert.ok(tracked.length,"real compiled reconnect read must occur")
   await refresh.waitFor()
   const data={schema:"public",table:"event_guestlist_entries",commit_timestamp:"2026-12-07T06:00:00Z",eventType:"UPDATE",type:"UPDATE",columns:[],record:{...row,spots_checked_in:1},old_record:row,errors:null}
   backstageSocket.send(JSON.stringify([joinRef,null,topic,"postgres_changes",{ids:[guestChange],data}]))
   await page.locator('[data-artist-arrival="arrived"]').waitFor()
   assert.equal(updates.length,0);assert.ok(tracked.every(p=>p.event_id==="eq."+event&&p.is_active==="eq.true"))
   const drinks=page.locator('[data-backstage-flag="drinks"]'),received=page.locator('[data-backstage-flag="received"]')
   const tap=control=>mobile?control.tap():control.click()
   assert.equal(await drinks.isChecked(),false);assert.equal(await received.isChecked(),false)
   if(malformed&&!receiptBaseline){
    const summary=page.locator('article').filter({has:arrival}).locator('details > summary')
    await tap(summary)
    for(const [index,name] of fieldNames[locale].entries()){
     const field=page.getByRole('textbox',{name,exact:true})
     await field.waitFor()
     await field.fill('Fictieve invoer')
     if(index===1)await field.fill('') // Cleared back to the last confirmed value.
     const helpId=await field.getAttribute('aria-describedby')
     assert.match(helpId||'',new RegExp(index===0?'-drinks-help$':'-notes-help$'))
     assert.ok((await page.locator('[id="'+helpId+'"]').textContent()).trim().length>20)
    }
    const drinksField=page.getByRole('textbox',{name:fieldNames[locale][0],exact:true})
    const notesField=page.getByRole('textbox',{name:fieldNames[locale][1],exact:true})
    assert.ok(checklistChange,'real compiled socket must subscribe to scoped artist backstage checklists')
    const update={schema:'public',table:'artist_backstage_checklists',commit_timestamp:'2026-12-07T06:00:00Z',eventType:'UPDATE',type:'UPDATE',columns:[],record:{...checklist,drinks:'Water aan de inkom',hospitality_notes:'Nieuwe toelichting vanaf de inkom'},old_record:{...checklist},errors:null}
    Object.assign(checklist,update.record)
    backstageSocket.send(JSON.stringify([joinRef,null,topic,'postgres_changes',{ids:[checklistChange],data:update}]))
    await page.locator('article p').filter({hasText:update.record.hospitality_notes}).waitFor()
    assert.equal(await notesField.inputValue(),update.record.hospitality_notes,'an untouched field must reflect the latest confirmed notes')
    assert.equal(await drinksField.inputValue(),'Fictieve invoer','a live update must not overwrite an in-progress edit')
    const entry=page.locator('#artist-'+rowId)
    const [searchName,typeLabel]=searchLabels[locale]
    const search=page.getByRole('textbox',{name:searchName,exact:true})
    await search.fill('not a matching record')
    await entry.waitFor({state:'detached'})
    await search.fill(typeLabel)
    assert.equal(await entry.count(),1,`the ${locale} type name must find its entrance record`)
    await search.fill('elodie noel')
    assert.equal(await entry.count(),1,'the entrance must find a name typed without accents')
    await search.fill('')
    await tap(entry.locator('details > summary'))
    const name=entry.locator('input[name=name]'),notes=entry.locator('input[name=notes]'),spots=entry.locator('input[name=spots]')
    await name.fill('Naam in bewerking')
    await notes.fill('Gewiste conceptnotitie')
    await notes.fill('')
    assert.ok(entrance?.change,'the real entrance route subscribes to this event’s guestlist')
    const next={...data.record,notes:'Bevestigde notitie van een collega',spots_total:5}
    Object.assign(row,next)
    entrance.ws.send(JSON.stringify([entrance.joinRef,null,entrance.topic,'postgres_changes',{ids:[entrance.change],data:{...data,record:next}}]))
    await entry.locator('p').filter({hasText:next.notes}).waitFor()
    assert.equal(await notes.inputValue(),next.notes,'a restored guestlist field must follow confirmed live updates')
    assert.equal(await spots.inputValue(),'5','the untouched seat count must not overwrite another desk’s change')
    assert.equal(await name.inputValue(),'Naam in bewerking','the guestlist must preserve a locally edited name')
    await search.fill('matching no one')
    await entry.waitFor({state:'hidden'})
    await search.fill('elodie noel')
    await entry.waitFor()
    assert.equal(await entry.locator('details').getAttribute('open'),'','searching for another guest must not close an in-progress editor')
    assert.equal(await name.inputValue(),'Naam in bewerking','a search must not discard an unsaved guestlist edit')
    assert.equal(await notes.inputValue(),next.notes,'confirmed fields must remain current after clearing search')
    const firstChannel=entrance
    row.notes='Bevestigd tijdens de verbindingsonderbreking'
    row.spots_total=6
    firstChannel.ws.close({code:1012,reason:'synthetic reconnect'})
    await entry.locator('p').filter({hasText:row.notes}).waitFor()
    assert.notEqual(entrance.ws,firstChannel.ws)
    assert.equal(await spots.inputValue(),'6','reconnecting must update missed seat changes')
    assert.equal(await name.inputValue(),'Naam in bewerking','checking a missed update may not erase a local edit')
    const secondChannel=entrance,beforePartial=listReads
    listPartial=true
    row.spots_total=7
    row.notes='Bevestigd na het opnieuw ophalen'
    secondChannel.ws.close({code:1012,reason:'synthetic partial snapshot'})
    for(let i=0;i<60&&listReads===beforePartial;i++)await page.waitForTimeout(100)
    assert.ok(listReads>beforePartial,'reconnect must attempt one scoped snapshot')
    const stale=page.locator('[data-guestlist-live-status="unavailable"]')
    await stale.waitFor()
    assert.equal(await spots.inputValue(),'6','an incomplete snapshot must not replace the last confirmed row')
    listPartial=false
    await tap(stale.getByRole('button'))
    await entry.locator('p').filter({hasText:row.notes}).waitFor()
    assert.equal(await spots.inputValue(),'7')
    assert.equal(await stale.count(),0)
    const spotHelp={
     nl:'Vul het totale aantal plaatsen in, ook voor wie al binnen is.',
     en:'Enter the total number of places, including anyone already checked in.',
     fr:'Indiquez le nombre total de places, y compris les personnes déjà entrées.',
     de:'Gib die Gesamtzahl der Plätze an, auch für bereits eingecheckte Personen.',
    }
    const help=await spots.getAttribute('aria-describedby')
    assert.ok(help)
    assert.equal(await entry.locator('[id="'+help+'"]').textContent(),spotHelp[locale])
    await spots.fill('')
    assert.equal(await spots.evaluate(input=>input.validity.valueMissing),true,'blank is not one place on an existing row')
    await spots.fill('1')
    assert.equal(await spots.evaluate(input=>input.checkValidity()),true,'one place remains valid when explicitly entered')
    await spots.fill('7')



   }
   const readsBefore=checklistReads
   await tap(drinks)
   if(stallWrite){
    for(let i=0;i<60&&updates.length===0;i++)await page.waitForTimeout(25)
    assert.equal(updates.length,1)
    await page.clock.fastForward(31000)
    if(writeBefore){
     assert.equal(await drinks.isDisabled(),true)
     assert.equal(await received.isDisabled(),true)
     assert.equal(checklistReads,readsBefore)
     assert.equal(await page.locator('[data-checklist-save-unconfirmed]').count(),0)
     console.log("Reproduced locked backstage toggles after an unresponsive write",locale,mobile?"mobile":"desktop")
     return
    }
   }
   const uncertain=page.locator('[data-checklist-save-unconfirmed]')
   if(receiptBaseline){
    await page.waitForFunction(()=>document.querySelector('[data-backstage-flag="drinks"]')?.checked===true)
    assert.equal(await received.isChecked(),false,'unconfirmed optimistic change hides the other desk update')
    assert.equal(await uncertain.count(),0)
    assert.equal(checklistReads,readsBefore)
    console.log("Reproduced false confirmation without event reread",locale,mobile?"mobile":"desktop")
    return
   }
   await uncertain.waitFor()
   assert.doesNotMatch(await uncertain.textContent(),/PRIVATE/)
   await page.waitForFunction(()=>['drinks','received'].every(flag=>{
    const input=document.querySelector('[data-backstage-flag="'+flag+'"]')
    return input?.checked===true&&!input.disabled
   }))
   assert.equal(updates.length,1,"uncertain save recovery may not repeat the write")
   assert.equal(checklistReads,readsBefore+1,"read the same event again")
   await tap(received)
   await page.waitForFunction(()=>document.querySelector('[data-backstage-flag="received"]')?.checked===false)
   assert.equal(await drinks.isChecked(),true,"clearing artist receipt cannot clear drinks")
   assert.equal(updates.length,2)
   assert.deepEqual(errors,[])
   await evidence?.finish(page)
   console.log("PASS independent backstage checklist toggles and safe read after lost response",locale,mobile?"mobile":"desktop")
  }finally{await ctx.close()}
  }))
 }
 if(!writeBefore)evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
