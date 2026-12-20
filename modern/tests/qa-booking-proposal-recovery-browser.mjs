import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeBookingNotesGet} from '../src/api/native-booking-notes.ts'

const dbOrigin='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,dbOrigin,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='635fed14-00f9-4add-ae55-000000000001',bookingId='635fed14-00f9-4add-ae55-000000000002'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,approved:true,account_blocked:false,is_owner:false,full_name:'Synthetic staff',verified_email:actor.email}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const sess={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const old='Fixture: musician arrives at the stage door'
const draft='Fixture: caller has confirmed access'
const verifySave=process.env.UPT_BOOKING_SAVE_RECOVERY_ONLY==='1'
const saveCopy={
 nl:['Bevestigen en opslaan','Opnieuw laden','Opslaan niet bevestigd. Controleer de huidige boeking voordat je opnieuw opslaat.','Opgeslagen notities gecontroleerd. Er is niets opnieuw verstuurd.'],
 fr:['Confirmer et enregistrer','Recharger','Enregistrement non confirmé. Vérifiez la réservation actuelle avant de réessayer.','Notes enregistrées vérifiées. Rien n’a été renvoyé.'],
 en:['Confirm and save','Reload','Saving was not confirmed. Check the current booking before saving again.','Saved notes verified. Nothing was sent again.'],
 de:['Bestätigen und speichern','Neu laden','Speichern nicht bestätigt. Prüfe die aktuelle Buchung, bevor du erneut speicherst.','Gespeicherte Notizen geprüft. Nichts wurde erneut gesendet.'],
}
const verifyBookingId=process.env.UPT_BOOKING_CHOICE_ID_ONLY==='1'
const beforeBookingId=process.env.UPT_BOOKING_CHOICE_ID_BEFORE==='1'
const manualCopy={nl:['Boeking-ID','Boeking ophalen'],fr:['Identifiant de réservation','Charger la réservation'],en:['Booking ID','Load booking'],de:['Buchungs-ID','Buchung laden']}
const verifyAdminAccess=process.env.UPT_OFFICE_ADMIN_AI_ACCESS_ONLY==='1'
const verifyChat=process.env.UPT_ADMINISTRATION_AI_CHAT_ONLY==='1'
const beforeChat=process.env.UPT_ADMINISTRATION_AI_CHAT_BEFORE==='1'
const chatSend={nl:'Vraag stellen',fr:'Envoyer',en:'Ask AI',de:'KI fragen'}
const verifyHistory=process.env.UPT_BOOKING_HISTORY_ONLY==='1'
const historyCopy={
 nl:['Recente wijzigingen konden niet worden geladen.','Opnieuw laden','Recente wijzigingen'],
 fr:['Impossible de charger les modifications récentes.','Recharger','Modifications récentes'],
 en:['Recent changes could not be loaded.','Reload','Recent changes'],
 de:['Die letzten Änderungen konnten nicht geladen werden.','Neu laden','Letzte Änderungen'],
}
const verifyList=process.env.UPT_BOOKING_CHOICES_ONLY==='1'
const beforeList=process.env.UPT_BOOKING_CHOICES_BEFORE==='1'
const listCopy={nl:['Boekingen laden','De wijziging kon niet worden uitgevoerd. Herlaad de boeking.'],fr:['Charger les réservations','Modification impossible. Rechargez la réservation.'],en:['Load bookings','Update failed. Reload the booking.'],de:['Buchungen laden','Änderung fehlgeschlagen. Buchung neu laden.']}
const replacement='Fixture: musician uses the stage door'
const booking={id:bookingId,status:'confirmed',artist_name:'Synthetic booking',internal_notes:old}
const names={
 nl:['AI-voorstel maken','Nieuwe interne notities','Geen AI-voorstel ontvangen. Je notities zijn behouden. Probeer opnieuw.'],
 fr:['Générer une proposition IA','Nouvelles notes internes','Aucune proposition IA reçue. Vos notes sont conservées. Réessayez.'],
 en:['Generate AI proposal','New internal notes','No AI proposal received. Your notes are unchanged. Try again.'],
 de:['KI-Vorschlag erstellen','Neue interne Notizen','Kein KI-Vorschlag erhalten. Deine Notizen sind unverändert. Versuche es erneut.']
}
let origin
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(dist,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

 for(const [locale,[generate,notes,error]] of Object.entries(names))await Promise.all([false,true].map(async mobile=>{
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(sess),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let proposals=0,writes=0,listReads=0,listMode='valid',release,chats=[],adminAccess='stalled',adminReads=0
   let recoveryReads=0,currentNotes=old,historyReads=0
   const permit=new Promise(resolve=>{release=resolve})
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST')return r.fulfill({json:{value:[]}})
    if(verifyChat&&loc.origin===origin&&loc.pathname==='/api/administration/assistant'&&method==='POST'){
     chats.push(r.request().postDataJSON())
     if(chats.length===1)await permit
     return r.fulfill({json:{answer:'Fictional administration response '+chats.length}})
    }
    if(loc.origin===origin&&loc.pathname==='/api/administration/assistant/booking-notes'&&method==='GET'){
     if(verifyList&&!loc.searchParams.has('bookingId')){
      listReads++
      const row={id:bookingId,artist_name:booking.artist_name,status:booking.status}
      if(listMode==='unknown-status'||listMode==='valid'){
       const filters=[]
       const q={select:()=>q,neq:()=>q,ilike:(field,value)=>{filters.push([field,value]);return q},
        order:()=>q,range:()=>q,retry:()=>q,
        abortSignal:async()=>({data:[{...row,status:listMode==='unknown-status'?'archived':row.status}],error:null})}
       const result=await nativeBookingNotesGet({from:()=>q},new Request(loc))
       assert.equal(result.status,listMode==='unknown-status'?503:200)
       if(loc.searchParams.get('search'))assert.deepEqual(filters,[['artist_name','%Synthetic%']])
       else assert.deepEqual(filters,[])
       return r.fulfill({status:result.status,body:await result.text(),contentType:'application/json'})
      }
      const variants={malformed:[null],duplicate:[row,row]}
      return r.fulfill({json:{bookings:variants[listMode],hasMore:false,page:0}})
     }
     const received=loc.searchParams.get('bookingId')
     if(verifyBookingId)assert.equal(beforeBookingId?received.toLowerCase():received,bookingId)
     else assert.equal(received,bookingId)
     if(verifyHistory){
      historyReads++
      const row={id:actorId,booking_id:historyReads===1?actorId:bookingId,actor_id:null,
       changed_at:'2035-02-01T10:00:00Z',previous_length:1,new_length:2}
      const q={select:()=>q,eq:()=>q,filter:()=>q,order:()=>q,limit:()=>q,retry:()=>q,
       abortSignal:()=>q,maybeSingle:async()=>({data:booking,error:null}),
       then(resolve,reject){return Promise.resolve({data:[row],error:null}).then(resolve,reject)}}
      const response=await nativeBookingNotesGet({from:()=>q},new Request(loc))
      assert.equal(response.status,200)
      return r.fulfill({status:response.status,body:await response.text(),contentType:'application/json'})
     }
     if(verifySave){
      recoveryReads++
      return r.fulfill({json:{booking:{...booking,internal_notes:currentNotes},audit:[]}})
     }
     return r.fulfill({json:{booking,audit:[]}})
    }
    if(verifySave&&loc.origin===origin&&loc.pathname==='/api/administration/assistant/booking-notes'&&method==='POST'){
     writes++
     assert.deepEqual(r.request().postDataJSON(),{bookingId,expectedNotes:old,notes:draft,confirmed:true})
     currentNotes=draft
     return r.fulfill({status:503,json:{error:'Write not confirmed'}})
    }
    if(loc.origin===origin&&loc.pathname==='/api/administration/assistant/booking-notes/propose'&&method==='POST'){
     proposals++
     const body=r.request().postDataJSON()
     assert.equal(body.bookingId,bookingId)
     assert.equal(body.expectedNotes,old)
     assert.equal(body.locale,locale)
     if(proposals===1){await permit;return r.fulfill({status:503,json:{error:'AI unavailable'}})}
     return r.fulfill({json:{notes:replacement,bookingId,expectedNotes:old,unchanged:false}})
    }
    if(!['GET','HEAD','OPTIONS'].includes(method)&&(loc.origin===origin||!loc.pathname.includes('/rpc/')))writes++
    if(loc.origin!==dbOrigin)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(verifyAdminAccess&&key==='upt_is_admin'&&(loc.searchParams.has('uid')||r.request().postDataJSON()?.uid===actor.id)){
     adminReads++
     if(adminAccess==='stalled')return
     return r.fulfill({headers,json:adminAccess==='allowed'})
    }
    const json=key==='upt_current_session_context'?[{...profile,role:verifyAdminAccess?'admin':'staff',effective_role:verifyAdminAccess?'admin':'staff',real_is_admin:verifyAdminAccess}]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_can_manage_administration'?true:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:[]
    return r.fulfill({json,headers})
   })
   const p=await ctx.newPage();p.setDefaultTimeout(13_000)
   p.on('dialog',dialog=>dialog.accept())
   const target=origin+'/portals/administration/modules/ai?bookingId='+(verifyBookingId?bookingId.toUpperCase():bookingId)
   if(verifyAdminAccess)await p.addInitScript(()=>{const timer=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>timer(fn,[3200,5000].includes(ms)?650:ms,...a)})
   await p.goto(target,{waitUntil:'domcontentloaded'})
   if(verifyAdminAccess){
    const labels={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
    const recovery=p.locator('[data-qa-control="office-admin-ai-retry"]')
    const admin=p.locator('main > details > summary')
    const core=p.getByRole('button',{name:chatSend[locale],exact:true})
    await recovery.getByRole('alert').waitFor({timeout:6000})
    await core.waitFor()
    assert.equal(await admin.count(),0)
    assert.equal(adminReads,1)
    adminAccess='allowed'
    const retry=recovery.getByRole('link',{name:labels[locale],exact:true})
    await (mobile?retry.tap():retry.click())
    await admin.waitFor()
    await core.waitFor()
    assert.equal(p.url(),target)
    assert.equal(adminReads,2)
    assert.equal(await recovery.count(),0)
    adminAccess='denied'
    await p.reload({waitUntil:'domcontentloaded'})
    await core.waitFor()
    assert.equal(adminReads,3)
    assert.equal(await recovery.count(),0)
    assert.equal(await admin.count(),0)
    assert.equal(p.url(),target)
    assert.equal(writes,0)
    console.log('PASS office Admin AI access recovers without redirect or losing the Office assistant',locale,mobile?'mobile':'desktop')
    return
   }
   if(verifyChat){
    const send=p.getByRole('button',{name:chatSend[locale],exact:true})
    const input=p.locator('textarea[rows="5"]').first()
    const first='Fixture question before network wait'
    const next='Fixture new draft typed during network wait'
    const tap=target=>mobile?target.tap():target.click()
    await input.fill(first)
    const received=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/administration/assistant'&&r.method()==='POST')
    await tap(send)
    await received
    await input.fill(next)
    release()
    await p.getByRole('log').getByText('Fictional administration response 1',{exact:true}).waitFor()
    if(beforeChat){
     assert.equal(await input.inputValue(),'')
     console.log('REPRO: administration reply erases a newer unsent draft',locale,mobile?'mobile':'desktop')
     return
    }
    assert.equal(await input.inputValue(),next)
    assert.equal(chats.length,1)
    await tap(send)
    await p.getByRole('log').getByText('Fictional administration response 2',{exact:true}).waitFor()
    assert.equal(await input.inputValue(),'')
    assert.deepEqual(chats,[
     {message:first,locale,history:[]},
     {message:next,locale,history:[{role:'user',content:first},{role:'assistant',content:'Fictional administration response 1'}]}
    ])
    assert.equal(writes,0)
    assert.equal(p.url(),target)
    console.log('PASS administration reply preserves an unsent draft without resending',locale,mobile?'mobile':'desktop')
    return
   }
   const area=p.getByRole('textbox',{name:notes,exact:true})
   if(verifyBookingId){
    const [label,submitLabel]=manualCopy[locale]
    const manual=p.getByRole('textbox',{name:label,exact:true})
    if(beforeBookingId){
     const result=p.getByRole('status').getByText(listCopy[locale][1],{exact:true})
     await result.waitFor()
     assert.equal(await area.count(),0)
     console.log('REPRO: valid uppercase booking ID shows an error instead of its notes',locale,mobile?'mobile':'desktop')
     return
    }
    await area.waitFor()
    assert.equal(await area.inputValue(),old)
    assert.equal(await manual.inputValue(),bookingId)
    await manual.fill(bookingId.toUpperCase())
    const submit=p.getByRole('button',{name:submitLabel,exact:true})
    const requested=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/administration/assistant/booking-notes'&&r.method()==='GET')
    await (mobile?submit.tap():submit.click())
    assert.equal(new URL((await requested).url()).searchParams.get('bookingId'),bookingId)
    await area.waitFor()
    assert.equal(await area.inputValue(),old)
    assert.equal(p.url(),target)
    assert.equal(writes,0)
    console.log('PASS valid pasted uppercase booking ID loads the same confirmed booking',locale,mobile?'mobile':'desktop')
    return
   }
   if(verifyHistory){
    const [warn,retry,title]=historyCopy[locale]
    await area.waitFor()
    assert.equal(await area.inputValue(),old)
    const alert=p.getByRole('alert').filter({hasText:warn})
    await alert.waitFor()
    assert.equal(await p.getByRole('heading',{name:title,exact:true}).count(),0)
    await area.fill(draft)
    const reload=alert.getByRole('button',{name:retry,exact:true})
    await (mobile?reload.tap():reload.click())
    await p.getByRole('heading',{name:title,exact:true}).waitFor()
    await p.locator('time[datetime="2035-02-01T10:00:00Z"]').waitFor()
    assert.equal(await area.inputValue(),draft)
    assert.equal(historyReads,2)
    assert.equal(writes,0)
    assert.equal(p.url(),target)
    console.log(JSON.stringify({locale,mobile,unconfirmedHistoryHidden:true,confirmedHistoryRestored:true,localDraftPreserved:true}))
    return
   }
   const button=p.getByRole('button',{name:generate,exact:true})
   if(verifyList){
    const [label,failed]=listCopy[locale]
    const submit=p.getByRole('button',{name:label,exact:true})
    const option=p.locator('option[value="'+bookingId+'"]')
    const tap=target=>mobile?target.tap():target.click()
    await area.fill(draft)
    await tap(submit)
    await option.waitFor({state:'attached'})
    listMode='malformed'
    await tap(submit)
    if(beforeList){
     await area.waitFor({state:'detached',timeout:3000})
     assert.equal(listReads,2)
     console.log('REPRO: malformed booking catalogue unmounts editing and loses the draft',locale,mobile)
     return
    }
    await p.getByRole('status').getByText(failed,{exact:true}).waitFor()
    await option.waitFor({state:'attached'})
    assert.equal(await area.inputValue(),draft)
    listMode='unknown-status'
    const invalidStatus=p.waitForResponse(r=>r.url().includes('/booking-notes?')||r.url().endsWith('/booking-notes'))
    await tap(submit)
    assert.equal((await invalidStatus).status(),503)
    await p.getByRole('status').getByText(failed,{exact:true}).waitFor()
    assert.equal(await option.count(),1)
    assert.equal(await area.inputValue(),draft)
    listMode='duplicate'
    await tap(submit)
    await p.getByRole('status').getByText(failed,{exact:true}).waitFor()
    assert.equal(await option.count(),1)
    listMode='valid'
    const search=p.getByRole('textbox',{name:{nl:'Zoek artiest',fr:'Rechercher un artiste',en:'Search artist',de:'Künstler suchen'}[locale],exact:true})
    await search.fill('  Synthetic  ')
    const retry=p.waitForResponse(r=>new URL(r.url()).searchParams.get('search')==='Synthetic')
    await tap(submit)
    assert.equal((await retry).status(),200)
    await p.getByRole('status').getByText(failed,{exact:true}).waitFor({state:'detached'})
    assert.equal(await area.inputValue(),draft)
    assert.equal(listReads,5)
    assert.equal(writes,0)
    assert.equal(p.url(),target)
    console.log('PASS booking catalogue rejects malformed and duplicate rows, preserves the draft and retries',locale,mobile?'mobile':'desktop')
    return
   }
   if(verifySave){
    const [save,reload,uncertain,verified]=saveCopy[locale]
    const submit=p.getByRole('button',{name:save,exact:true})
    const alert=p.getByRole('alert').filter({hasText:uncertain})
    const tap=target=>mobile?target.tap():target.click()
    await area.waitFor()
    assert.equal(await area.inputValue(),old)
    await area.fill(draft)
    await tap(submit)
    await alert.waitFor()
    assert.equal(await area.inputValue(),draft)
    assert.equal(await submit.isEnabled(),false)
    assert.equal(writes,1)
    assert.equal(recoveryReads,1)
    await tap(alert.getByRole('button',{name:reload,exact:true}))
    await p.getByRole('status').getByText(verified,{exact:true}).waitFor()
    await alert.waitFor({state:'detached'})
    assert.equal(await area.inputValue(),draft)
    assert.equal(await submit.isEnabled(),false)
    assert.equal(proposals,0)
    assert.equal(writes,1)
    assert.equal(recoveryReads,2)
    assert.equal(p.url(),target)
    console.log('PASS booking note save verifies a lost confirmation without replaying',locale,mobile?'mobile':'desktop')
    return
   }
   const prompt=p.locator('section').filter({has:button}).last().locator('textarea[rows="2"]')
   await area.waitFor()
   assert.equal(await area.inputValue(),old)
   await area.fill(draft)
   await prompt.fill('Fixture: summarize the access notes')
   const tap=target=>mobile?target.tap():target.click()
   await tap(button)
   await p.waitForFunction(()=>document.querySelector('textarea[rows="5"][aria-label]')?.readOnly===true)
   assert.equal(await area.inputValue(),draft)
   release()
   await p.getByRole('status').getByText(error,{exact:true}).waitFor()
   assert.equal(await area.inputValue(),draft)
   assert.equal(await area.isEditable(),true)
   assert.equal(await prompt.inputValue(),'Fixture: summarize the access notes')
   assert.equal(proposals,1)
   await tap(button)
   await p.waitForFunction(expected=>document.querySelector('textarea[rows="5"][aria-label]')?.value===expected,replacement)
   assert.equal(await area.isEditable(),true)
   assert.equal(p.url(),target)
   assert.equal(proposals,2)
   assert.equal(writes,0)
   console.log('PASS booking proposal retry preserves draft and does not save',locale,mobile?'mobile':'desktop')
  }finally{await ctx.close()}
 }))
}finally{await browser?.close();await new Promise(r=>server.close(r))}
