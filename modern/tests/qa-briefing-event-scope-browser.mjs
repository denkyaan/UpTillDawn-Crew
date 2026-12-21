import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const verifyChecklistItemShape=process.env.UPT_CHECKLIST_ITEM_SHAPE_ONLY==='1'
const beforeChecklistItemShape=verifyChecklistItemShape&&process.env.UPT_CHECKLIST_ITEM_SHAPE_BEFORE==='1'
const templateDeadlineOnly=process.env.UPT_CHECKLIST_TEMPLATE_DEADLINE_ONLY==='1'
const verifyChecklistReadShape=templateDeadlineOnly||process.env.UPT_CHECKLIST_SHAPES_ONLY==='1'
const beforeChecklistReadShape=verifyChecklistReadShape&&process.env.UPT_CHECKLIST_SHAPES_BEFORE==='1'
const verifyEventContext=process.env.UPT_BRIEFING_EVENT_CONTEXT_ONLY==='1'
const reproduceEventContext=verifyEventContext&&process.env.UPT_BRIEFING_EVENT_CONTEXT_BEFORE==='1'
const verifyScopedInstructions=process.env.UPT_BRIEFING_SCOPED_INSTRUCTIONS_ONLY==='1'
const verifyItemPages=process.env.UPT_BRIEFING_CHECKLIST_PAGES_ONLY==='1'
const reproduceItemPages=verifyItemPages&&process.env.UPT_BRIEFING_CHECKLIST_PAGES_BEFORE==='1'
const verifyAttachmentList=process.env.UPT_BRIEFING_ATTACHMENT_LIST_ONLY==='1'
const reproduceAttachmentList=verifyAttachmentList&&process.env.UPT_BRIEFING_ATTACHMENT_LIST_BEFORE==='1'
const verifyMedia=process.env.UPT_BRIEFING_MEDIA_ONLY==='1'
const verifyUnconfirmed=process.env.UPT_BRIEFING_UNCONFIRMED_ONLY==='1'
const port=55426, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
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
const postOne='6ebe57fe-949f-4e31-bb5f-da5b0456de88',postTwo='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'routed-briefing-scope',
 tracked:['components/crew/assignment-scope-fields.tsx','components/crew/checklist-template-panel.tsx','components/crew/operational-checklists.tsx'],
}):null
const assignmentLabels={
 nl:['Evenement','Werkplek','Laat leeg om het hele evenement te kiezen.'],
 fr:['Événement','Poste de travail','Laissez vide pour choisir l’ensemble de l’événement.'],
 en:['Event','Workstation','Leave blank to choose the whole event.'],
 de:['Veranstaltung','Arbeitsplatz','Lass das Feld leer, um die ganze Veranstaltung zu wählen.'],
}
const labels={
 nl:['Het gekozen evenement of de werkplek is niet beschikbaar. Er wordt geen ander evenement geopend.','Opnieuw proberen'],
 fr:['L’événement ou le poste sélectionné est indisponible. Aucun autre événement n’est ouvert.','Réessayer'],
 en:['The selected event or workplace is unavailable. No other event has been opened.','Try again'],
 de:['Die ausgewählte Veranstaltung oder der Arbeitsplatz ist nicht verfügbar. Es wird keine andere Veranstaltung geöffnet.','Erneut versuchen'],
}
const firstCatalog='catalog-a',secondCatalog='catalog-b'
const posts=[{id:postOne,event_id:one,name:'Fixture post A',catalog_workplace_id:firstCatalog},
 {id:postTwo,event_id:two,name:'Fixture post B',catalog_workplace_id:secondCatalog}]
const templates=[
 {id:'template-general',title:'General template',kind:'safety',catalog_workplace_id:null},
 {id:'template-unrelated',title:'Unrelated template',kind:'closing',catalog_workplace_id:firstCatalog},
 {id:'template-specific',title:'This workplace template',kind:'opening',catalog_workplace_id:secondCatalog},
]
const unconfirmedCopy={
 nl:'Opslaan is niet bevestigd.',
 fr:'L’enregistrement n’est pas confirmé.',
 en:'Saving could not be confirmed.',
 de:'Das Speichern ist nicht bestätigt.',
}
const templateCopy={
 nl:['Checklisttemplate','Voor deze werkplek is geen passend template beschikbaar.','De checklisttemplates konden niet worden geladen. Vernieuw deze pagina en probeer opnieuw.'],
 en:['Checklist template','No matching template is available for this workplace.','Could not load checklist templates. Refresh this page and try again.'],
 fr:['Modèle de checklist','Aucun modèle correspondant n’est disponible pour ce poste.','Impossible de charger les modèles de checklist. Actualisez cette page et réessayez.'],
 de:['Checklistenvorlage','Für diesen Arbeitsplatz ist keine passende Vorlage verfügbar.','Checklistenvorlagen konnten nicht geladen werden. Lade die Seite neu und versuche es erneut.'],
}
const lists=posts.map(({id,event_id},i)=>({id:i?'c-two':'c-one',workplace_id:id,event_id,kind:'opening',
 title:i?'Checklist Bravo':'Checklist Alpha',status:'open',created_at:'2034-01-01T10:00:00Z'}))
const checklistHealthCopy={
 nl:['Nieuwe checklist','Werkplek','Soort checklist','Checklistnaam','Omschrijving (optioneel)','Bewijsfoto','Checklists konden niet worden geladen.','Checklistpunten konden niet worden geladen.'],
 en:['New checklist','Workplace','Checklist type','Checklist name','Description (optional)','Evidence photo','Could not load checklists.','Could not load checklist items.'],
 fr:['Nouvelle checklist','Poste de travail','Type de checklist','Nom de la checklist','Description (facultative)','Photo justificative','Impossible de charger les checklists.','Impossible de charger les points de la checklist.'],
 de:['Neue Checkliste','Arbeitsplatz','Checklistenart','Name der Checkliste','Beschreibung (optional)','Nachweisfoto','Checklisten konnten nicht geladen werden.','Checklistenpunkte konnten nicht geladen werden.'],
}
const briefingId='23465119-46ae-4a56-a8ca-f7ac330aee7e'
const photoFixture={id:'fixture-briefing-photo',briefing_id:briefingId,storage_path:'fixture/briefing.png',mime_type:'image/png'}
const mediaCopy={
 nl:['Bijlage niet beschikbaar.','Bijlage opnieuw laden','Foto bij instructie'],
 en:['Attachment unavailable.','Reload attachment','Instruction photo'],
 fr:['Pièce jointe indisponible.','Recharger la pièce jointe','Photo de l’instruction'],
 de:['Anhang nicht verfügbar.','Anhang neu laden','Foto zur Anweisung'],
}
const attachmentListCopy={
 nl:'Sommige bijlagen konden niet worden geladen. De instructies blijven beschikbaar.',
 en:'Some attachments could not be loaded. The instructions are still available.',
 fr:'Certaines pièces jointes n’ont pas pu être chargées. Les instructions restent disponibles.',
 de:'Einige Anhänge konnten nicht geladen werden. Die Anweisungen bleiben verfügbar.',
}
const personalId='2d4d62fa-6922-4c45-ae99-fd61c7afec8c'
const personalPhoto={id:'fixture-personal-photo',personal_instruction_id:personalId,storage_path:'fixture/personal.png',mime_type:'image/png'}
const photoItem={id:'fixture-check-photo',checklist_id:'c-two',label:'Fixture required checklist photo',required:true,requires_photo:true,
 sort_order:1,completed_at:null,completed_by:null,photo_path:null}
const manyItems=Array.from({length:201},(_,i)=>({...photoItem,
 id:'fixture-check-page-'+i,label:i===200?'Last required checklist point':'Completed fixture point '+i,
 sort_order:1,requires_photo:false,completed_at:i===200?null:'2034-01-01T10:00:00Z',completed_by:i===200?null:actorId,
}))
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const old=process.env.UPT_BRIEFING_BEFORE==='1'||beforeChecklistItemShape
 const paths=['/briefings','/portals/administration/modules/briefings']
 for(const [locale,[missing,retry]] of Object.entries(labels)){
  await Promise.all((old?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    let role='admin', outage=false,templateMode='normal',checklistMode='normal',mediaAttempts=0,mediaActive=false
    const [templateField,notMatched,templateFailed]=templateCopy[locale]
    const reads=[],writes=[],actionPosts=[],itemWindows=[]
    let failItemPage=false, attachmentsStalled=false
    const attachmentReads=[], pendingAttachmentRoutes=[]
    const instructionScopes=[]
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(verifyUnconfirmed&&loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
      const id=r.request().headers()['x-uptilldawn-action-hint']
      assert.equal(id,'lib/actions/uptilldawn.ts#createBriefing')
      actionPosts.push(id)
      return r.fulfill({status:409,json:{code:'work_attachment_unconfirmed',error:unconfirmedCopy[locale]}})
     }

     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(verifyAttachmentList&&key==='work_attachments'){
      assert.equal(method,'GET')
      const general=loc.searchParams.get('briefing_id')
      const personal=loc.searchParams.get('personal_instruction_id')
      assert.deepEqual([general,personal],general?['in.('+briefingId+')',null]:[null,'in.('+personalId+')'])
      attachmentReads.push(general?'general':'personal')
      if(general&&attachmentsStalled)return new Promise(resolve=>pendingAttachmentRoutes.push(async()=>{await r.abort().catch(()=>{});resolve()}))
      return r.fulfill({status:200,json:general?[photoFixture]:[personalPhoto],headers})
     }
     if(verifyAttachmentList&&key==='personal_instructions')return r.fulfill({status:200,json:[{
      id:personalId,event_id:two,workplace_id:postTwo,user_id:actorId,title:'Fixture personal instructions',body:'Personal instructions remain visible',version:1,
     }],headers})
     if((mediaActive||verifyAttachmentList)&&loc.pathname.includes('/storage/v1/object/sign/work-media')){
      if(verifyAttachmentList){
       const paths=attachmentsStalled?[personalPhoto.storage_path]:[photoFixture.storage_path,personalPhoto.storage_path]
       if(method==='POST'){
        assert.equal(loc.pathname,'/storage/v1/object/sign/work-media')
        assert.deepEqual(r.request().postDataJSON().paths,paths)
        return r.fulfill({status:200,json:paths.map(path=>({path,signedURL:'/object/sign/work-media/'+path+'?token=fixture-only'})),headers})
       }
       assert.equal(method,'GET')
       assert.ok(paths.some(path=>loc.pathname.endsWith('/'+path)))
       assert.equal(loc.searchParams.get('token'),'fixture-only')
       return r.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZsAAAAASUVORK5CYII=','base64'),headers})
      }
      const signed='/object/sign/work-media/'+photoFixture.storage_path+'?token=fixture-only'
      if(method==='POST'){
       if(loc.pathname.endsWith('/work-media')){
        assert.deepEqual(r.request().postDataJSON().paths,[photoFixture.storage_path])
        return r.fulfill({status:200,json:[{path:photoFixture.storage_path,error:'PRIVATE signing diagnostic'}],headers})
       }
       assert.equal(loc.pathname,'/storage/v1/object/sign/work-media/'+photoFixture.storage_path)
       mediaAttempts++
       return r.fulfill({status:mediaAttempts===1?403:200,json:mediaAttempts===1?{message:'PRIVATE signing diagnostic'}:{signedURL:signed},headers})
      }
      assert.equal(method,'GET')
      assert.equal(loc.searchParams.get('token'),'fixture-only')
      return r.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZsAAAAASUVORK5CYII=','base64'),headers})
     }
     if(verifyScopedInstructions&&['briefings','personal_instructions'].includes(key)){
      const [eventId,workplaceId,personId]=['event_id','workplace_id','user_id'].map(name=>loc.searchParams.get(name))
      instructionScopes.push([key,eventId,workplaceId,personId])
      const target={id:briefingId,event_id:two,workplace_id:postTwo,user_id:actorId,title:key==='briefings'?'Older scoped briefing':'Older scoped personal instruction',body:'Instructions for this event',version:1}
      const crowded=Array.from({length:200},(_,i)=>({id:'archived-brief-'+i,event_id:one,workplace_id:postOne,title:'Other event briefing '+i,body:'Other event',version:1}))
      return r.fulfill({status:200,json:eventId==='eq.'+two&&workplaceId==='eq.'+postTwo?[target]:crowded,headers})
     }
     if(verifyItemPages&&key==='checklist_items'){
      assert.equal(method,'GET')
      assert.equal(loc.searchParams.get('checklist_id'),'in.(c-two)')
      const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||200)
      itemWindows.push([offset,limit,loc.searchParams.get('order')])
      if(failItemPage&&offset>=100)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
      return r.fulfill({status:200,json:manyItems.slice(offset,offset+Math.min(limit,200)),headers})
     }
     if((key==='operational_checklists'&&checklistMode==='list')||(key==='checklist_items'&&checklistMode==='items'))
      return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
       headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     if(key==='operational_checklists')reads.push([loc.searchParams.get('event_id'),loc.searchParams.get('workplace_id')])
     if(method==='POST'&&/checklist.*(set|create|complete|apply)|briefing.*create/.test(key))writes.push(key)
     if(key==='operational_checklist_templates'&&templateMode==='stall'){
      await new Promise(resolve=>setTimeout(resolve,9000))
      return r.fulfill({status:200,json:templates,headers}).catch(()=>{})
     }
     if(key==='operational_checklist_templates'&&templateMode==='outage')return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const scopeCatalogue=key==='events'&&loc.searchParams.get('select')?.includes('timezone')
     if(scopeCatalogue&&outage)return r.fulfill({status:503,json:{code:'PGRST000',message:'PRIVATE diagnostic'},
      headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     let json=key==='upt_current_session_context'?[{id:actorId,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?role==='admin':
      key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='responsible_assignments'?[{event_id:two,workplace_id:postTwo}]:
      key==='event_members'?[{event_id:two,user_id:actorId}]:
      (mediaActive||verifyAttachmentList)&&key==='briefings'?[{id:briefingId,event_id:two,workplace_id:postTwo,title:'Fixture briefing with photo',body:'Read these instructions',version:1}]:
      mediaActive&&key==='work_attachments'?[photoFixture]:
      key==='events'?(role==='admin'?events:[events[1]]):
      key==='workplaces'?(role==='admin'?posts:[posts[1]]):
      key==='operational_checklists'?(checklistMode==='malformed'?[null]:checklistMode==='missing'?null:lists):key==='checklist_items'?(checklistMode==='invalid-requirement'?[{...photoItem,required:null}]:[photoItem]):key==='operational_checklist_templates'?(templateMode==='malformed'?[null]:templateMode==='missing'?null:templateMode==='foreign'?[templates[1]]:templates):[]
     // The real checklist register requires PostgREST's exact-count header.
     // Preserve other fixture modes but return scoped counts in this recovery case.
     if(verifyChecklistItemShape&&['operational_checklists','operational_checklist_templates','checklist_items'].includes(key)&&Array.isArray(json)){
      if(key==='operational_checklists')json=json.filter(row=>row.event_id===two&&row.workplace_id===postTwo)
      const total=json.length
      return r.fulfill({status:200,json,headers:{...headers,'content-range':total?'0-'+(total-1)+'/'+total:'*/0','access-control-expose-headers':'Content-Range'}})
     }
     // An extra row deliberately proves UI validation as well as the actual query's event filter.
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(14000)
    const goto=url=>page.goto(url,{waitUntil:'domcontentloaded'}), touch=target=>mobile?target.tap():target.click()
    const blocked=page.locator('[data-briefing-scope-unavailable]')
    const create=page.locator('form').filter({has:page.locator('[data-briefing-create]')})
    const chooser=create.locator('select[name=event_id]')
    const checklist=page.locator('[data-operational-checklist-ready]')
    if(verifyChecklistItemShape){
     const path=origin+'/briefings?event='+two+'&workplace='+postTwo
     checklistMode='invalid-requirement'
     await goto(path)
     if(beforeChecklistItemShape){
      const close=checklist.getByRole('button',{name:'CHECKLIST AFRONDEN',exact:true})
      await close.waitFor()
      assert.equal(await close.isEnabled(),true)
      console.log('REPRO: missing required-flag enables closing an unfinished checklist')
      return
     }
     const failure=page.locator('[data-operational-checklist-error]')
     await failure.getByRole('status').filter({hasText:checklistHealthCopy[locale][7]}).waitFor()
     assert.equal(await checklist.count(),0)
     checklistMode='normal'
     await Promise.all([page.waitForNavigation(),touch(failure.locator('a'))])
     await checklist.getByRole('heading',{name:'Checklist Bravo',exact:true}).waitFor()
     const [title,close,complete,itemName]={
      nl:['Operationele checklists','CHECKLIST AFRONDEN','PUNT VOLTOOIEN','Nieuw checklistpunt'],
      en:['Operational checklists','CLOSE CHECKLIST','COMPLETE ITEM','New checklist item'],
      fr:['Checklists opérationnelles','CLÔTURER LA CHECKLIST','TERMINER LE POINT','Nouveau point de checklist'],
      de:['Betriebliche Checklisten','CHECKLISTE ABSCHLIESSEN','PUNKT ABSCHLIESSEN','Neuer Checklistenpunkt'],
     }[locale]
     await checklist.getByRole('heading',{name:title,exact:true}).waitFor()
     await checklist.getByRole('button',{name:complete,exact:true}).waitFor()
     assert.equal(await checklist.getByRole('button',{name:close,exact:true}).isEnabled(),false)
     await checklist.getByRole('textbox',{name:itemName,exact:true}).waitFor()
     assert.equal(page.url(),path)
     assert.deepEqual(writes,[])
     console.log('PASS unknown required flag blocks checklist controls until verified localized retry',locale,mobile?'mobile':'desktop')
     return
    }
    if(verifyChecklistReadShape){
     const path=origin+'/briefings?event='+two+'&workplace='+postTwo+'&templates=1'
     const failure=page.locator('[data-operational-checklist-error]')
     const template=page.locator('[data-checklist-template-panel]')
     for(const mode of templateDeadlineOnly?['stall']:['malformed','missing']){
      templateMode=mode
      await goto(path)
      if(beforeChecklistReadShape){
       await template.getByText(notMatched,{exact:true}).or(page.getByText(/niet laden|unexpected error/i)).first().waitFor({timeout:4000}).catch(()=>{})
       assert.equal(await template.getByText(templateFailed,{exact:true}).count(),0)
       console.log('REPRO: malformed template was not isolated as a read failure',locale)
       return
      }
      await template.getByRole('status').filter({hasText:templateFailed}).waitFor({timeout:templateDeadlineOnly?5500:undefined})
      await checklist.getByRole('heading',{name:'Checklist Bravo',exact:true}).waitFor()
      assert.equal(await template.locator('select').count(),0)
      templateMode='normal'
      const summary=template.locator(':scope > summary')
      if(await template.getAttribute('open')===null)await touch(summary)
      await Promise.all([page.waitForNavigation(),touch(template.locator('a'))])
      await template.locator('select').waitFor({state:'attached'})
      if(templateDeadlineOnly)break
      checklistMode=mode
      await goto(path)
      await failure.getByRole('status').filter({hasText:checklistHealthCopy[locale][6]}).waitFor()
      assert.equal(await checklist.count(),0)
      checklistMode='normal'
      await Promise.all([page.waitForNavigation(),touch(failure.locator('a'))])
      await checklist.getByRole('heading',{name:'Checklist Bravo',exact:true}).waitFor()
      assert.equal(page.url(),path)
     }
     assert.deepEqual(writes,[])
     console.log('PASS checklist and template read failures stay isolated and retry exact scope',locale,mobile?'mobile':'desktop')
     return
    }
    if(verifyEventContext){
     await page.addInitScript(({one,two,postOne,actorId})=>{
      if(new URLSearchParams(location.search).get('event')===two&&location.pathname.endsWith('/events'))
       localStorage.setItem('uptilldawn-admin-selection-v1',JSON.stringify(location.search.includes('legacy_scope=1')
        ?{eventId:two,workplaceId:postOne,userId:actorId,shiftId:null,focus:'inventory'}
        :{eventId:one,workplaceId:postOne,userId:actorId,shiftId:null,focus:'inventory',scoped:1}))
     },{one,two,postOne,actorId})
     for(const [managerPath,briefingPath] of [
      ['/events?event='+two,'/briefings'],
      ['/portals/administration/modules/events?view=management&event='+two,'/portals/administration/modules/briefings'],
     ])for(const legacy of [false,true]){
      await evidence?.start(page)
      await goto(origin+managerPath+(legacy?'&legacy_scope=1':''))
      const link=page.locator('#eventbeheer details[open] a[href^="'+briefingPath+'"]').first()
      await link.waitFor()
      if(reproduceEventContext)await page.waitForFunction(({briefingPath,postOne})=>{
       const a=document.querySelector('#eventbeheer details[open] a[href^="'+briefingPath+'"]')
       return a&&new URL(a.href).searchParams.get('workplace')===postOne
      },{briefingPath,postOne})
      else await page.waitForFunction(()=>Array.from(document.querySelectorAll('a')).some(a=>{
       const url=new URL(a.href)
       return url.searchParams.get('focus')==='briefing'&&url.searchParams.has('event')
      }))
      await touch(link)
      await page.waitForURL(url=>url.pathname===briefingPath&&url.searchParams.get('event')===two)
      assert.equal(new URL(page.url()).searchParams.get('event'),two)
      assert.equal(new URL(page.url()).pathname,briefingPath)
      if(reproduceEventContext){
       await blocked.waitFor()
       assert.equal(new URL(page.url()).searchParams.get('workplace'),postOne)
      }else{
       await chooser.waitFor()
       await checklist.waitFor()
       const params=new URL(page.url()).searchParams
       assert.equal(params.has('workplace'),false)
       assert.equal(params.has('user'),false)
       assert.equal(params.get('focus'),'briefing')
       assert.equal(await chooser.inputValue(),two)
       assert.equal(await blocked.count(),0)
       await goto(origin+briefingPath+'?event='+two+'&workplace='+postTwo)
       await checklist.waitFor()
       assert.equal(await blocked.count(),0)
       assert.equal(new URL(page.url()).searchParams.get('workplace'),postTwo)
       assert.equal(await chooser.inputValue(),two)
      }
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log(reproduceEventContext?'REPRO old workplace blocks a new event briefing':'PASS a different event clears stale context; explicit workplace scope still works',managerPath,legacy?'legacy':'current',locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(verifyAttachmentList){
     for(const path of paths){
      attachmentsStalled=true
      attachmentReads.length=0
      const target=origin+path+'?event='+two+'&workplace='+postTwo
      await evidence?.start(page)
      await goto(target)
      await page.waitForFunction(()=>document.readyState!=='loading')
      for(let attempt=0;!attachmentReads.includes('general')&&attempt<100;attempt++)await new Promise(r=>setTimeout(r,25))
      assert.ok(attachmentReads.includes('general'))
      const instruction=page.locator('article p.whitespace-pre-wrap').filter({hasText:'Read these instructions'})
      if(reproduceAttachmentList){
       await assert.rejects(instruction.waitFor({timeout:4300}),{name:'TimeoutError'})
       assert.deepEqual(attachmentReads,['general'])
       console.log('REPRO stalled attachment list hides briefing text',path,locale,mobile?'mobile':'desktop')
       await evidence?.finish(page)
       await Promise.all(pendingAttachmentRoutes.splice(0).map(stop=>stop()))
       continue
      }
      await instruction.waitFor({timeout:4700})
      await page.locator('article p.whitespace-pre-wrap').filter({hasText:'Personal instructions remain visible'}).waitFor()
      await page.waitForFunction(()=>Array.from(document.images).some(img=>img.src.includes('/fixture/personal.png')&&img.naturalWidth===1))
      await checklist.waitFor()
      assert.deepEqual([...attachmentReads].sort(),['general','personal'])
      const alert=page.locator('[data-briefing-attachment-list-unavailable]')
      await alert.waitFor()
      assert.ok((await alert.innerText()).startsWith(attachmentListCopy[locale]))
      assert.equal(page.url(),target)
      attachmentsStalled=false
      await touch(alert.getByRole('link',{name:retry,exact:true}))
      await instruction.waitFor()
      await page.waitForFunction(()=>Array.from(document.images).some(img=>img.src.includes('/fixture/briefing.png')&&img.naturalWidth===1))
      assert.equal(page.url(),target)
      await alert.waitFor({state:'detached'})
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      await Promise.all(pendingAttachmentRoutes.splice(0).map(stop=>stop()))
      console.log('PASS attachment list recovery preserves instructions and scope',path,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(verifyScopedInstructions){
     for(const path of paths){
      instructionScopes.length=0
      const target=origin+path+'?event='+two+'&workplace='+postTwo+'&user='+actorId
      await evidence?.start(page)
      await goto(target)
      await page.getByRole('heading',{name:'Older scoped briefing · '+(locale==='de'?'V1':'v1'),exact:true}).waitFor()
      await page.getByRole('heading',{name:/Older scoped personal instruction/}).waitFor()
      assert.equal(await page.getByRole('heading',{name:/Other event briefing/}).count(),0)
      assert.ok(instructionScopes.some(([key,e,w,u])=>key==='briefings'&&e==='eq.'+two&&w==='eq.'+postTwo&&u===null))
      assert.ok(instructionScopes.some(([key,e,w,u])=>key==='personal_instructions'&&e==='eq.'+two&&w==='eq.'+postTwo&&u==='eq.'+actorId))
      assert.equal(page.url(),target)
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log('PASS older selected-event instructions reach both scoped panels',path,locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(verifyItemPages){
     for(const path of paths){
      const target=origin+path+'?event='+two+'&workplace='+postTwo
      itemWindows.length=0
      await evidence?.start(page)
      await goto(target)
      const list=checklist.locator('article').filter({has:page.getByRole('heading',{name:'Checklist Bravo',exact:true})})
      await list.waitFor()
      const last=list.getByText('Last required checklist point',{exact:true})
      const close=list.locator('div.border-t form button')
      if(reproduceItemPages){
       assert.equal(await last.count(),0)
       assert.equal(await close.isEnabled(),true)
       assert.deepEqual(itemWindows,[[0,200,'sort_order.asc']])
      }else{
       await last.waitFor()
       assert.equal(await close.isDisabled(),true)
       const item=list.locator('form').filter({has:page.locator('input[name=item_id][value=fixture-check-page-200]')})
       assert.ok(await item.count()>0,'last item can be operated')
       assert.deepEqual(itemWindows,[[0,100,'sort_order.asc,id.asc'],[100,100,'sort_order.asc,id.asc'],[200,100,'sort_order.asc,id.asc']])
      }
      assert.equal(page.url(),target)
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log(reproduceItemPages?'REPRO hidden required point and misleading close button':'PASS last required point visible; close stays disabled',path,locale,mobile?'mobile':'desktop')
     }
     if(!reproduceItemPages){
      const target=origin+paths[0]+'?event='+two+'&workplace='+postTwo
      failItemPage=true
      await evidence?.start(page)
      await goto(target)
      const error=page.locator('[data-operational-checklist-error]')
      await error.getByRole('status').getByText(checklistHealthCopy[locale][7],{exact:true}).waitFor()
      assert.equal(await checklist.count(),0,'incomplete pages may not show completion controls')
      assert.doesNotMatch(await error.textContent(),/PRIVATE/)
      failItemPage=false
      await touch(error.getByRole('link',{name:retry,exact:true}))
      await checklist.getByText('Last required checklist point',{exact:true}).waitFor()
      assert.equal(page.url(),target)
      assert.deepEqual(writes,[])
      await evidence?.finish(page)
      console.log('PASS incomplete checklist page offers retry without action',locale,mobile?'mobile':'desktop')
     }
     return
    }
    if(!old&&!verifyUnconfirmed){
     mediaActive=true
     for(const path of paths){
      mediaAttempts=0
      const target=origin+path+'?event='+two+'&workplace='+postTwo
      await goto(target)
      await chooser.waitFor()
      const article=page.locator('article').filter({hasText:'Fixture briefing with photo'})
      await article.locator('p.whitespace-pre-wrap').filter({hasText:'Read these instructions'}).waitFor()
      const [unavailable,reload,photo]=mediaCopy[locale]
      const draft=article.locator('textarea[name=body]')
      await draft.fill('Unsaved edit')
      await article.getByText(unavailable,{exact:true}).waitFor({timeout:3500})
      const retryButton=article.getByRole('button',{name:reload,exact:true})
      const [denied]=await Promise.all([
       page.waitForResponse(response=>response.request().method()==='POST'&&
        new URL(response.url()).pathname==='/storage/v1/object/sign/work-media/'+photoFixture.storage_path),
       touch(retryButton),
      ])
      assert.equal(denied.status(),403)
      await retryButton.and(article.locator('button:not(:disabled)')).waitFor()
      assert.equal(mediaAttempts,1)
      assert.doesNotMatch(await article.textContent(),/PRIVATE/)
      await touch(article.getByRole('button',{name:reload,exact:true}))
      const image=article.getByRole('img',{name:photo,exact:true})
      await image.waitFor()
      await page.waitForFunction(()=>Array.from(document.images).some(img=>img.src.includes('/fixture/briefing.png')&&img.naturalWidth===1))
      assert.equal(await draft.inputValue(),'Unsaved edit')
      assert.equal(page.url(),target)
      assert.equal(mediaAttempts,2)
      assert.deepEqual(writes,[])
      console.log('PASS scoped attachment retry preserves briefing edit',path,locale,mobile?'mobile':'desktop')
     }
     mediaActive=false
     if(verifyMedia)return
    }
    if(verifyUnconfirmed){
     const target=origin+'/briefings?event='+two
     await goto(target)
     await chooser.waitFor()
     await create.locator('input[name=title]').fill('Synthetic attachment test')
     await create.locator('textarea[name=body]').fill('Refresh before trying again')
     await create.locator('input[name=briefing_document]').setInputFiles({
      name:'fixture.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic attachment test\nRefresh before trying again')
     })
     await create.locator('input[name=briefing_document]:not(:disabled)').waitFor()
     await touch(create.locator('[data-briefing-create]'))
     const boundary=page.locator('[data-app-error=true]')
     await boundary.getByText(unconfirmedCopy[locale],{exact:true}).waitFor()
     assert.equal(page.url(),target)
     assert.equal(actionPosts.length,1)
     await touch(boundary.locator('button').first())
     await chooser.waitFor()
     assert.equal(page.url(),target)
     assert.equal(actionPosts.length,1,'reload may not resubmit an unconfirmed action')
     assert.deepEqual(writes,[])
     console.log('PASS uncertain attachment stays on the current briefing and refresh does not replay',locale,mobile?'mobile':'desktop')
     return
    }
    for(const path of paths){
     const target=origin+path+'?event='+unavailable
     reads.length=0
     await goto(target)
     if(old){
      await chooser.waitFor()
      await checklist.getByText('Checklist Alpha',{exact:true}).waitFor()
      assert.equal(page.url(),target)
      assert.equal(await chooser.inputValue(),one)
      assert.ok(reads.some(([event])=>event===null))
      console.log('Reproduced prior wrong-event briefing creation and unscoped checklists',path)
      continue
     }
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.equal(page.url(),target)
     assert.equal(await create.count(),0)
     assert.deepEqual(reads,[])
     await goto(origin+path+'?event='+two+'&workplace='+postOne)
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.equal(await create.count(),0)
     assert.deepEqual(reads,[])

     const exact=origin+path+'?event='+two+'&workplace='+postTwo
     await evidence?.start(page)
     await goto(exact)
     await chooser.waitFor()
     assert.equal(await chooser.inputValue(),two)
     assert.deepEqual(await chooser.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['',two])
     const [eventLabel,workplaceLabel,optionalHint]=assignmentLabels[locale]
     assert.equal(await create.getByRole('combobox',{name:eventLabel,exact:true}).inputValue(),two)
     const scopeField=create.getByRole('combobox',{name:workplaceLabel,exact:true})
     assert.equal(await scopeField.inputValue(),postTwo)
     assert.equal(await scopeField.evaluate(control=>document.getElementById(control.getAttribute('aria-describedby')).textContent),optionalHint)
     await checklist.getByText('Checklist Bravo',{exact:true}).waitFor()
     assert.equal(await checklist.getByText('Checklist Alpha',{exact:true}).count(),0)
     assert.ok(reads.length>0&&reads.every(([event,post])=>event==='eq.'+two&&post==='eq.'+postTwo))
     assert.equal(await page.locator('select[name=template_id]').count(),1,'one template action for the selected workplace')
     const panel=checklist.locator('[data-checklist-template-panel]')
     const pick=panel.getByLabel(templateField,{exact:true})
     await pick.waitFor()
     assert.ok(await pick.getAttribute('aria-describedby'))
     await pick.selectOption(templates[2].id)
     assert.deepEqual(await pick.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),
      ['',templates[0].id,templates[2].id])
     const form=panel.locator('form')
     assert.deepEqual(await form.evaluate(node=>Object.fromEntries(new FormData(node))),{
      event_id:two,workplace_id:postTwo,template_id:templates[2].id,
     })
     assert.deepEqual(writes,[],'selecting does not apply the template')

     await evidence?.finish(page)
     outage=true
     reads.length=0
     await page.reload()
     const retryLink=blocked.getByRole('link',{name:retry,exact:true})
     await retryLink.waitFor()
     assert.equal(await create.count(),0)
     assert.deepEqual(reads,[])
     assert.doesNotMatch(await blocked.textContent(),/PRIVATE/)
     outage=false
     await touch(retryLink)
     await chooser.waitFor()
     assert.equal(page.url(),exact)
     assert.equal(await chooser.inputValue(),two)
     templateMode='foreign'
     await goto(exact)
     await checklist.getByText(notMatched,{exact:true}).waitFor()
     assert.equal(await page.locator('select[name=template_id]').count(),0)
     for(const failureMode of ['outage','malformed','missing']){
      templateMode=failureMode
      await goto(exact)
      await checklist.getByRole('status').getByText(templateFailed,{exact:true}).waitFor()
      assert.equal(await page.locator('select[name=template_id]').count(),0)
      await checklist.getByRole('heading',{name:'Checklist Bravo',exact:true}).waitFor()
      assert.doesNotMatch(await checklist.textContent(),/PRIVATE/)
      assert.equal(page.url(),exact)
      templateMode='normal'
      await touch(checklist.locator('[data-checklist-template-panel]').getByRole('link',{name:retry,exact:true}))
      await checklist.getByLabel(templateField,{exact:true}).waitFor()
      assert.equal(page.url(),exact)
     }
     assert.deepEqual(writes,[])
    }
    if(!old){
     const [newLabel,workplaceLabel,kindLabel,titleLabel,descriptionLabel,photoLabel,readFailed,itemsFailed]=checklistHealthCopy[locale]
     const exact=origin+'/briefings?event='+two+'&workplace='+postTwo
     await evidence?.start(page)
     await goto(exact)
     const create=checklist.locator('[data-checklist-create]')
     await touch(create.getByText(newLabel,{exact:true}))
     const workplace=create.getByLabel(workplaceLabel,{exact:true})
     const kind=create.getByLabel(kindLabel,{exact:true})
     const title=create.getByLabel(titleLabel,{exact:true})
     const description=create.getByLabel(descriptionLabel,{exact:true})
     assert.deepEqual(await workplace.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['',postTwo])
     await workplace.selectOption(postTwo)
     await kind.selectOption('safety')
     await title.fill('Synthetic scoped checklist')
     await description.fill('Only the fixture workplace')
     const createForm=create.locator('form')
     assert.deepEqual(await createForm.evaluate(node=>Object.fromEntries(new FormData(node))),{
      workplace_id:postTwo,kind:'safety',title:'Synthetic scoped checklist',description:'Only the fixture workplace',
     })
     assert.ok(await description.getAttribute('aria-describedby'))
     const photo=checklist.getByLabel(photoLabel,{exact:true})
     assert.equal(await photo.getAttribute('accept'),'image/jpeg,image/png,image/webp')
     assert.ok(await photo.getAttribute('aria-describedby'))
     assert.equal(await photo.evaluate(node=>node.validity.valueMissing),true)
     assert.deepEqual(writes,[])
     await evidence?.finish(page)
     const failure=page.locator('[data-operational-checklist-error]')
     for(const [mode,description] of [['list',readFailed],['malformed',readFailed],['missing',readFailed],['invalid-requirement',itemsFailed],['items',itemsFailed]]){
      checklistMode=mode
      await evidence?.start(page)
      await goto(exact)
      await failure.getByRole('status').getByText(description,{exact:true}).waitFor()
      assert.equal(await checklist.count(),0)
      assert.doesNotMatch(await failure.textContent(),/PRIVATE/)
      await evidence?.finish(page)
      checklistMode='normal'
      await touch(failure.getByRole('link',{name:retry,exact:true}))
      await checklist.getByText('Checklist Bravo',{exact:true}).waitFor()
      assert.equal(page.url(),exact)
      assert.deepEqual(writes,[])
     }
     role='responsible_lead'
     reads.length=0
     await goto(origin+'/briefings?event='+one)
     await blocked.getByText(missing,{exact:true}).waitFor()
     assert.deepEqual(reads,[])
     await evidence?.start(page)
     await goto(origin+'/briefings?event='+two)
     await chooser.waitFor()
     await checklist.getByText('Checklist Bravo',{exact:true}).waitFor()
     assert.equal(await chooser.inputValue(),two)
     assert.ok(reads.length>0&&reads.every(([event,post])=>event==='eq.'+two&&post===null))
     assert.deepEqual(writes,[])
     await evidence?.finish(page)
     console.log('PASS briefing event/workplace scope, retry and responsible role',locale,mobile?'mobile':'desktop')
    }
   }finally{await ctx.close()}
  }))
  if(old)break
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
