import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'

const port=55425, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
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
const labels={
 nl:['Het gekozen evenement is niet beschikbaar. Kies zelf een ander evenement.','Kies een evenement','Evenement openen','Opnieuw proberen'],
 fr:['L’événement sélectionné est indisponible. Choisissez un autre événement.','Choisir un événement','Ouvrir l’événement','Réessayer'],
 en:['The selected event is unavailable. Choose another event.','Choose an event','Open event','Try again'],
 de:['Die gewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung.','Veranstaltung wählen','Veranstaltung öffnen','Erneut versuchen'],
}
const labelled={
 nl:['Evenement voor de guestlist','Naam gast of artiest','Type op de guestlist','Aantal plaatsen','Notitie (optioneel)','Werkplek voor backstage','Bestand voor de guestlist','Tel de gast of artiest zelf mee.'],
 fr:['Événement de la liste d’invités','Nom de l’invité ou de l’artiste','Type sur la liste','Nombre de places','Note (facultative)','Poste pour les coulisses','Fichier de liste d’invités','Comptez aussi l’invité ou l’artiste.'],
 en:['Guest list event','Guest or artist name','Guest list category','Number of places','Note (optional)','Backstage workstation','Guest list file','Include the guest or artist in the count.'],
 de:['Veranstaltung der Gästeliste','Name des Gasts oder Künstlers','Kategorie der Gästeliste','Anzahl der Plätze','Notiz (optional)','Arbeitsplatz für den Backstage-Bereich','Datei für die Gästeliste','Zähle den Gast oder Künstler mit.'],
}
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript',css:'text/css',html:'text/html',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_GUESTLIST_BEFORE==='1'
 const paths=['/guestlist','/portals/administration/modules/guestlist']
 for(const [locale,[missing,select,open,retry]] of Object.entries(labels)){
  await Promise.all((old?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let role='admin', outage=false, corrupt=null, shellMembershipDefect=false, confirmedShift=false
    const reads=[],writes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(['event_guestlist_entries','artist_backstage_checklists','event_guestlist_settings'].includes(key)){
      reads.push([key,loc.searchParams.get('event_id')])
     }
     if(method==='POST'&&/guestlist.*(set|checkin|import)/.test(key))writes.push(key)
     if(key==='events'&&outage)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(corrupt?.source===key&&loc.searchParams.get('select')===({
      events:'id,name,status,start_at,end_at',event_members:'event_id',
     })[key])return r.fulfill({status:200,json:corrupt.rows,headers})
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='event_members'?(shellMembershipDefect&&loc.searchParams.get('select')==='event_id,event_role'?[{event_id:two},null]:[{event_id:two}]):
      key==='shifts'&&confirmedShift?[{event_id:two,scheduled_start:events[1].start_at,scheduled_end:events[1].end_at,
       workplace_id:unavailable,work_sessions:[],status:'published',response_status:'accepted'}]:
      key==='events'?(role==='admin'?events:[events[1]]):[]
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(12000)
    const goto=url=>page.goto(url,{waitUntil:'domcontentloaded'}), touch=target=>mobile?target.tap():target.click()
    const blocked=page.locator('[data-guestlist-event-unavailable]')
    const forms=page.locator('input[name=event_id]')
    async function corruptedScope(target,source,rows){
     corrupt={source,rows}
     reads.length=0
     await goto(target)
     const retryLink=blocked.getByRole('link',{name:retry,exact:true})
     await retryLink.waitFor()
     assert.equal(page.url(),target)
     assert.equal(await forms.count(),0)
     assert.deepEqual(reads,[],'no guest-list data may be read before event scope is confirmed')
     corrupt=null
     await touch(retryLink)
     await page.locator('[data-guestlist-event-unavailable]').waitFor({state:'detached'})
     const activeEvent=page.locator('main header select[name=event]')
     await activeEvent.waitFor()
     assert.equal(await activeEvent.inputValue(),two)
     assert.equal(page.url(),target)
     assert.ok(reads.length>0&&reads.every(([,id])=>id==='eq.'+two))
     assert.deepEqual(writes,[])
    }
    if(process.env.UPT_GUESTLIST_SHELL_MEMBERSHIP_ONLY==='1'){
     role='staff'
     shellMembershipDefect=true
     await goto(origin+'/guestlist?event='+two)
     await page.locator('[data-feature-hidden]').waitFor()
     assert.equal(await forms.count(),0,'malformed membership does not establish access to a feature')
     assert.deepEqual(reads,[])
     confirmedShift=true
     await page.reload({waitUntil:'domcontentloaded'})
     const activeEvent=page.locator('main header select[name=event]')
     await activeEvent.waitFor()
     assert.equal(await activeEvent.inputValue(),two)
     assert.equal(page.url(),origin+'/guestlist?event='+two)
     assert.ok(reads.length>0&&reads.every(([,id])=>id==='eq.'+two))
     assert.deepEqual(writes,[])
     console.log('PASS invalid shell membership does not block a verified shift',locale,mobile?'mobile':'desktop')
     return
    }
    if(!old){
     // An impossible calendar date must not look like a different, usable day.
     for(const path of paths){
      await corruptedScope(origin+path+'?event='+two,'events',[
       {...events[1],start_at:'2034-02-29T10:00:00Z',end_at:'2034-03-01T12:00:00Z'},
      ])
     }
     console.log('PASS invalid event calendar data is rejected and retry stays in the same portal',locale,mobile?'mobile':'desktop')
     if(process.env.UPT_GUESTLIST_CALENDAR_ONLY==='1')return
    }
    if(process.env.UPT_GUESTLIST_MALFORMED_ONLY==='1'){
     for(const path of paths)await corruptedScope(origin+path+'?event='+two,'events',[events[1],null])
     role='staff'
     await corruptedScope(origin+'/guestlist?event='+two,'event_members',[{event_id:two},null])
     await corruptedScope(origin+'/guestlist?event='+two,'events',events)
     console.log('PASS invalid event or assignment data stays in the same guest list',locale,mobile?'mobile':'desktop')
     return
    }
    for(const path of paths){
     const target=origin+path+'?event='+unavailable
     reads.length=0
     await goto(target)
     if(old){
      await forms.first().waitFor({state:'attached'})
      assert.equal(page.url(),target)
      assert.ok(reads.some(([key,filter])=>key==='event_guestlist_entries'&&filter==='eq.'+one))
      assert.equal(await forms.first().inputValue(),one)
      console.log('Reproduced prior wrong-event guestlist read and form',path)
      continue
     }
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.equal(page.url(),target)
     assert.equal(await forms.count(),0)
     assert.deepEqual(reads,[])
     const picker=blocked.getByLabel(select)
     assert.equal(await picker.inputValue(),'')
     await picker.selectOption(two)
     await touch(blocked.getByRole('button',{name:open,exact:true}))
     await forms.first().waitFor({state:'attached'})
     assert.equal((await forms.first().inputValue()),two)
     assert.equal(new URL(page.url()).pathname,path)
     assert.equal(new URL(page.url()).searchParams.get('event'),two)
     assert.ok(reads.length>=2&&reads.every(([,id])=>id==='eq.'+two))
     const [eventLabel,nameLabel,kindLabel,spotsLabel,notesLabel,backstageLabel,fileLabel,spotsHelp]=labelled[locale]
     const eventField=page.getByRole('combobox',{name:eventLabel,exact:true})
     const nameField=page.getByRole('textbox',{name:nameLabel,exact:true})
     const kindField=page.getByRole('combobox',{name:kindLabel,exact:true})
     const spotsField=page.getByRole('spinbutton',{name:spotsLabel,exact:true})
     const notesField=page.getByRole('textbox',{name:notesLabel,exact:true})
     await page.getByRole('combobox',{name:backstageLabel,exact:true}).waitFor()
     await page.getByLabel(fileLabel,{exact:true}).waitFor()
     assert.equal(await eventField.inputValue(),two)
     assert.equal(await kindField.inputValue(),'guest')
     assert.equal(await spotsField.inputValue(),'1')
     assert.equal(await spotsField.evaluate(control=>document.getElementById(control.getAttribute('aria-describedby')).textContent),spotsHelp)
     assert.ok((await notesField.getAttribute('aria-describedby')).length)
     await nameField.fill('Fictieve gast')
     await notesField.fill('Fictieve notitie')
     assert.equal(await nameField.inputValue(),'Fictieve gast')
     assert.equal(await notesField.inputValue(),'Fictieve notitie')
     assert.equal(await page.getByText(nameLabel,{exact:true}).isVisible(),true)
     assert.deepEqual(writes,[],'labels and editing fields do not save any guestlist records')

     outage=true
     reads.length=0
     await page.reload()
     const retryLink=blocked.getByRole('link',{name:retry,exact:true})
     await retryLink.waitFor()
     assert.equal(await forms.count(),0)
     assert.deepEqual(reads,[])
     assert.doesNotMatch(await blocked.textContent(),/PRIVATE/)
     outage=false
     await touch(retryLink)
     await forms.first().waitFor({state:'attached'})
     assert.equal(await forms.first().inputValue(),two)
     assert.ok(reads.length>=2&&reads.every(([,id])=>id==='eq.'+two))
    }
    if(!old){
     role='staff'
     reads.length=0
     await goto(origin+'/guestlist?event='+one)
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.deepEqual(reads,[])
     const options=await blocked.locator('select option').evaluateAll(nodes=>nodes.map(node=>node.value))
     assert.deepEqual(options,['',two])
     assert.equal(await forms.count(),0)
     assert.deepEqual(writes,[])
     for(const path of paths){
      role='admin'
      await corruptedScope(origin+path+'?event='+two,'events',[events[1],null])
     }
     role='staff'
     await corruptedScope(origin+'/guestlist?event='+two,'event_members',[{event_id:two},null])
     await corruptedScope(origin+'/guestlist?event='+two,'events',events)
     console.log('PASS guestlist exact event, explicit reselection and same-portal retry; staff sees only assigned options',locale,mobile?'mobile':'desktop')
    }
   }finally{await ctx.close()}
  }))
  if(old)break
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
