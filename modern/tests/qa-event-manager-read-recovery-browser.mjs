import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'
import {eventArchiveCopy} from '../../lib/events/event-archive-copy.ts'
import {decode} from '../../lib/migration/wire.ts'

const verifyArchivePreview=process.env.UPT_EVENT_ARCHIVE_PREVIEW==='1'
const reproduceArchivePreview=verifyArchivePreview&&process.env.UPT_EVENT_ARCHIVE_PREVIEW_BEFORE==='1'
const malformedEventLists=process.env.UPT_EVENT_LIST_OBSERVATION==='1'
const reproduceEventLists=process.env.UPT_EVENT_LIST_BEFORE==='1'
const verifyEmergency=process.env.UPT_EVENT_EMERGENCY_OBSERVATION==='1'
const reproduceEmergency=verifyEmergency&&process.env.UPT_EVENT_EMERGENCY_BEFORE==='1'
const verifySetup=process.env.UPT_EVENT_WORKPLACE_SETUP_ONLY==='1'
const reproduceSetup=verifySetup&&process.env.UPT_EVENT_WORKPLACE_SETUP_BEFORE==='1'

const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:actorId,email:'admin@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve beheerder',email:actor.email,verified_email:actor.email}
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

const evidence=verifyArchivePreview?observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:'event-archive-and-facebook'}):null
const archiveId='4c1b6201-4044-478e-b90f-c1f4195ebfc1'
const fbUrl='https://www.facebook.com/events/5000'
const fbDate='2026-07-14T18:00:00.000Z'
const preview={sourceUrl:fbUrl,name:'Synthetic Facebook preview title',venue:'Synthetic hall',address:null,startAt:fbDate,endAt:null,imageUrl:null}
const emptyPreview={event:{sourceUrl:fbUrl,name:null,venue:null,address:null,startAt:null,endAt:null,imageUrl:null}}
const badPreview={event:{...preview,address:{label:'not a text address'}}}

const eventId='4c1b6201-4044-478e-b90f-c1f4195ebfc0'
const eventName='Synthetic scheduled event'
const event={id:eventId,name:eventName,venue:'Fixture venue',address:null,start_at:new Date(Date.now()+86400000).toISOString(),end_at:new Date(Date.now()+104400000).toISOString(),status:'draft',max_joiners:null}
const archived={...event,id:archiveId,name:'Synthetic archived event',status:'archived',archived_at:'2026-01-03T19:00:00Z',pre_archive_status:'closed',archive_reason:'Synthetic archive reason'}
const copy={
 nl:['Evenementen konden niet worden geladen.','Opnieuw proberen','De evenementsjablonen konden niet worden geladen.'],
 fr:['Impossible de charger les événements.','Réessayer','Impossible de charger les modèles d’événement.'],
 en:['Unable to load events.','Try again','Unable to load event templates.'],
 de:['Veranstaltungen konnten nicht geladen werden.','Erneut versuchen','Veranstaltungsvorlagen konnten nicht geladen werden.'],
}
const workplaceCopy={
 nl:['Werkplekken konden niet worden geladen.','Naam werkplek','Omschrijving (optioneel)'],
 fr:['Impossible de charger les postes.','Nom du poste','Description (facultative)'],
 en:['Could not load workplaces.','Workplace name','Description (optional)'],
 de:['Arbeitsplätze konnten nicht geladen werden.','Name des Arbeitsplatzes','Beschreibung (optional)'],
}
const emergencyCopy={
 nl:'Noodinformatie kon niet worden geladen.',
 fr:'Impossible de charger les informations d’urgence.',
 en:'Unable to load emergency information.',
 de:'Notfallinformationen konnten nicht geladen werden.',
}
const emergencyContact='Synthetic first-aid desk'
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[error,retry,templatesError]] of Object.entries(copy)){
  if((reproduceEmergency||reproduceEventLists||reproduceArchivePreview)&&locale!=='nl')continue
  await Promise.all((reproduceEmergency||reproduceEventLists||reproduceArchivePreview?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,timezoneId:'America/Los_Angeles',viewport:{width:mobile?390:1280,height:844},serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
   let down=false,templatesDown=false,writes=0,admin=true, stalled=null, emergency='absent'
   const pending=[],submissions=[]
   let previewResponse=badPreview, previewStatus=200, archiveEmpty=false, previewReads=0
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(verifyArchivePreview&&loc.origin===origin&&method==='GET'&&loc.pathname==='/api/facebook-event'){
      assert.equal(loc.searchParams.get('url'),fbUrl)
      previewReads++
      return r.fulfill({status:previewStatus,json:previewResponse})
     }
     if(verifySetup&&loc.origin===origin&&method==='POST'&&loc.pathname==='/api/migration/actions'){
      assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'lib/actions/uptilldawn.ts#addWorkplace')
      const body=await new Response(r.request().postDataBuffer(),{headers:{'content-type':r.request().headers()['content-type']}}).formData()
      const [fields]=decode(JSON.parse(body.get('_args')),body)
      assert.equal(fields.get('event_id'),eventId)
      assert.equal(fields.get('name'),'Synthetic work station')
      const hours=['default_shift_start','default_shift_end'].map(field=>fields.get(field))
      submissions.push(hours)
      if(reproduceSetup){
       assert.deepEqual(hours,[null,null])
       return r.fulfill({status:422,json:{error:'Fixture missing required workplace hours'}})
      }
      assert.deepEqual(hours,[event.start_at,event.end_at])
      assert.equal(fields.get('sort_order'),null)
      return r.fulfill({status:200,json:{value:['undefined']}})
     }
     if((loc.origin===origin&&method==='POST')||(loc.origin===database&&(method==='PATCH'||method==='DELETE'||method==='PUT'||method==='POST'&&!loc.pathname.startsWith('/rest/v1/rpc/'))))writes++
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     const exactWorkplaceList=key==='workplaces'&&loc.searchParams.get('select')?.includes('catalog_workplace_id')
     if(stalled&&(key===stalled||stalled==='workspace'&&exactWorkplaceList))
      return new Promise(resolve=>pending.push(async()=>{await r.abort().catch(()=>{});resolve()}))
     if(malformedEventLists&&(key==='events'&&down||key==='event_templates'&&templatesDown))
      return r.fulfill({status:200,body:key==='events'?'null':'[null]',contentType:'application/json',headers})
     if((key==='events'&&down)||(key==='event_templates'&&templatesDown))return r.fulfill({status:400,headers,json:{code:'PGRST000',message:'PRIVATE diagnostic'}})
     if(verifyEmergency&&key==='event_emergency_information'){
      if(emergency==='down')return r.fulfill({status:400,headers,json:{code:'PGRST000',message:'PRIVATE diagnostic'}})
      if(emergency==='absent')return r.fulfill({status:200,body:'null',contentType:'application/json',headers})
      const rows=emergency==='invalid'?[null]:emergency==='empty'?[]:[
       {event_id:event.id,emergency_number:'112',first_aid_contact:emergencyContact,security_contact:null,assembly_point:null,procedure:null,updated_at:'2026-01-01T00:00:00Z'}]
      return r.fulfill({status:200,json:rows,headers})
     }
     const context=admin?profile:{...profile,role:'responsible_lead',effective_role:'responsible_lead'}
     const json=key==='upt_current_session_context'?[context]:loc.pathname==='/auth/v1/user'?actor:
      key==='profiles'?[context]:key==='upt_current_profile_completion'?[{required:false,completed:true}]:
      key==='upt_is_admin'?admin:key==='upt_can_manage_administration'?admin:
      key==='upt_my_portal_assignments'&&admin?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
      key==='events'?(verifyArchivePreview&&!archiveEmpty?[event,archived]:[event]):key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
     const result=(r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)?json[0]??null:json
     return r.fulfill({status:200,json:result,headers})
    })
    for(const mode of verifyArchivePreview?(reproduceArchivePreview?['admin']:['administration','admin']):reproduceEmergency||reproduceEventLists?['administration']:verifySetup?['administration','admin']:['administration','admin','responsible']){
     admin=mode!=='responsible'
     const office=mode==='administration'
     const path=(office?'/portals/administration/modules/events?view=management&':'/events?')+'event='+eventId+(admin?'&workplace_setup=retry':'')
     const page=await ctx.newPage()
     page.setDefaultTimeout(7500)
     try{
      const scope=page.locator('#eventbeheer')
      const row=scope.locator('details[open]').getByRole('heading',{name:eventName,exact:true})
      down=false
      if(verifyArchivePreview)await evidence?.start(page)
      await page.goto(origin+path)
      await row.waitFor()
      if(verifyArchivePreview){
       const archive=eventArchiveCopy(locale), heading=scope.getByRole('heading',{name:archive('title'),exact:true})
       const article=scope.locator('[data-archived-event-id="'+archiveId+'"]')
       const history=article.getByRole('link',{name:archive('history'),exact:true})
       await heading.waitFor()
       await article.waitFor()
       assert.ok((await history.getAttribute('href')).startsWith(office?'/portals/administration/':'/events/'))
       const search=scope.getByRole('searchbox',{name:archive('search'),exact:true})
       await search.fill('not this event')
       await scope.getByText(archive('empty'),{exact:true}).waitFor()
       await search.fill('Synthetic archived')
       await article.waitFor()
       const activate=element=>mobile?element.tap():element.click()
       await activate(article.getByRole('button',{name:archive('restore'),exact:true}))
       const dialog=article.getByRole('dialog')
       await dialog.getByRole('textbox',{name:archive('restoreNote'),exact:true}).fill('Synthetic; no restore')
       await activate(dialog.getByRole('button',{name:archive('cancel'),exact:true}))
       assert.equal(await dialog.count(),0)
       down=true
       await page.reload()
       const warning=scope.getByRole('alert').filter({hasText:error})
       const retryLink=warning.getByRole('link',{name:retry,exact:true})
       await retryLink.waitFor()
       if(reproduceArchivePreview){
        assert.equal(await heading.count(),1)
        await scope.getByText(archive('empty'),{exact:true}).waitFor()
        console.log('REPRO: failed event read incorrectly shows a confirmed empty archive')
       }else{
        assert.equal(await heading.count(),0)
        assert.equal(await scope.getByText(archive('empty'),{exact:true}).count(),0)
       }
       down=false
       await activate(retryLink)
       await article.waitFor()
       assert.equal(page.url(),origin+path)
       archiveEmpty=true
       await page.reload()
       await scope.getByText(archive('empty'),{exact:true}).waitFor()
       archiveEmpty=false
       const field=scope.locator('input[name="facebook_event_url"]'), importWidget=field.locator('../..')
       const manual=scope.locator('#event-aanmaken input[name="name"]')
       await field.fill(fbUrl)
       await manual.fill('Manual value preserved')
       previewResponse=emptyPreview
       previewReads=0
       await field.press('Enter')
       if(reproduceArchivePreview){
        await importWidget.getByRole('status').filter({hasText:'Import gelukt'}).waitFor()
        console.log('REPRO: malformed Facebook payload shows success')
        continue
       }
       const confirmation=importWidget.getByRole('status')
       const importCopy={
        nl:['Facebook-evenement kon niet worden geïmporteerd.','Import gelukt. Vul ontbrekend in: einduur.'],
        fr:['L’événement Facebook n’a pas pu être importé.','Import réussi. Complétez les informations manquantes : heure de fin.'],
        en:['The Facebook event could not be imported.','Import succeeded. Complete the missing details: end time.'],
        de:['Die Facebook-Veranstaltung konnte nicht importiert werden.','Import erfolgreich. Ergänze die fehlenden Angaben: Endzeit.'],
       }[locale]
       await confirmation.filter({hasText:importCopy[0]}).waitFor()
       assert.equal(await field.inputValue(),fbUrl)
       assert.equal(await manual.inputValue(),'Manual value preserved')
       assert.equal(await importWidget.getByText(preview.name,{exact:false}).count(),0)
       previewResponse=badPreview
       await activate(importWidget.getByRole('button'))
       await confirmation.filter({hasText:importCopy[0]}).waitFor()
       assert.equal(await importWidget.getByText(preview.name,{exact:false}).count(),0)
       previewStatus=503
       previewResponse={error:'Facebook-import tijdelijk niet beschikbaar. Probeer opnieuw.'}
       await activate(importWidget.getByRole('button'))
       await confirmation.filter({hasText:importCopy[0]}).waitFor()
       assert.equal(await field.inputValue(),fbUrl)
       assert.equal(await manual.inputValue(),'Manual value preserved')
       assert.equal(await importWidget.getByText(preview.name,{exact:false}).count(),0)
       previewStatus=200
       previewResponse={event:preview}
       await activate(importWidget.getByRole('button'))
       await confirmation.filter({hasText:importCopy[1]}).waitFor()
       await importWidget.getByText(preview.name,{exact:false}).waitFor()
       await importWidget.getByText(/20:00:00/).waitFor()
       assert.equal(await manual.inputValue(),'Manual value preserved')
       assert.equal(previewReads,4)
       assert.equal(page.url(),origin+path)
       assert.equal(writes,0,'preview and restore cancel do not change app data')
       await evidence?.finish(page)
       console.log('PASS archive read recovery and Facebook preview',mode,locale,mobile?'mobile':'desktop')
       continue
      }
      if(verifyEmergency){
       const form=scope.locator('input[name="emergency_number"]')
       const notice=scope.locator('[data-event-emergency-recovery]')
       if(reproduceEmergency){
        assert.equal(await form.count(),1)
        assert.equal(await form.inputValue(),'112')
        assert.equal(await notice.count(),0)
        console.log('REPRO: missing emergency data presents a prefilled edit form as if nothing was saved')
        continue
       }
       for(const failure of ['absent','invalid','down','stall']){
        emergency=failure
        stalled=failure==='stall'?'event_emergency_information':null
        await page.goto(origin+path,{waitUntil:'domcontentloaded'})
        await row.waitFor()
        const reload=notice.getByRole('link',{name:retry,exact:true})
        await reload.waitFor()
        assert.ok((await notice.textContent()).includes(emergencyCopy[locale]))
        assert.equal(await form.count(),0)
        assert.equal(await reload.getAttribute('href'),path)
        const empty=failure==='down'
        emergency=empty?'empty':'known'
        stalled=null
        await (mobile?reload.tap():reload.click())
        await notice.waitFor({state:'detached'})
        await row.waitFor()
        if(admin)assert.equal(await form.count(),1)
        else assert.equal(await form.count(),0)
        if(!empty)await scope.locator("p").getByText(emergencyContact,{exact:true}).waitFor()
        assert.equal(page.url(),origin+path)
        await Promise.all(pending.splice(0).map(stop=>stop()))
       }
       assert.equal(writes,0)
       console.log('PASS event emergency read failures never expose an unverified edit form',mode,locale,mobile?'mobile':'desktop')
       emergency='absent'
       continue
      }
      if(verifySetup){
       const form=scope.locator('details[open] form').filter({has:page.locator('input[name=name]')}).filter({has:page.locator('input[name=description]')}).first()
       await form.waitFor()
       const [workplacesError,name,description]=workplaceCopy[locale]
       if(!reproduceSetup){
        assert.equal(await form.getByLabel(name,{exact:true}).count(),1)
        assert.equal(await form.getByLabel(description,{exact:true}).count(),1)
       }
       await form.locator('input[name=name]').fill('Synthetic work station')
       const [submitted]=await Promise.all([
        page.waitForResponse(response=>response.request().headers()['x-uptilldawn-action-hint']==='lib/actions/uptilldawn.ts#addWorkplace'),
        (mobile?form.getByRole('button').tap():form.getByRole('button').click()),
       ])
       assert.equal(submitted.status(),reproduceSetup?422:200)
       await submitted.finished()
       if(!reproduceSetup){
        for(const [key,reason] of [['event_templates',templatesError],['workspace',workplacesError]]){
         stalled=key
         await page.goto(origin+path,{waitUntil:'domcontentloaded'})
         for(let attempt=0;!pending.length&&attempt<100;attempt++)await new Promise(r=>setTimeout(r,25))
         assert.ok(pending.length,'fixture must reach the stalled query')
         await row.waitFor({timeout:5400})
         const warning=scope.getByRole('alert').filter({hasText:reason})
         const reload=warning.getByRole('link',{name:retry,exact:true})
         await reload.waitFor()
         assert.equal(await reload.getAttribute('href'),path)
         if(key==='event_templates'){
          assert.equal(await scope.locator('select[name=template_id]').isDisabled(),true)
          assert.equal(await form.count(),1)
         }else{
          assert.equal(await form.count(),0)
          assert.equal(await scope.locator('select[name=template_id]').isEnabled(),true)
         }
         stalled=null
         await (mobile?reload.tap():reload.click())
         await row.waitFor()
         await form.waitFor()
         await warning.waitFor({state:'detached'})
         assert.equal(page.url(),origin+path)
         await Promise.all(pending.splice(0).map(stop=>stop()))
        }
       }
       assert.equal(writes,0)
       assert.equal(submissions.length,office?1:2)
       console.log(reproduceSetup?'REPRO actual workplace form submits no mandatory hours':'PASS workplace creation submits event hours; template/workplace outages recover separately',mode,locale,mobile?'mobile':'desktop')
       continue
      }
      down=true
      await page.reload()
      const alert=scope.getByRole('alert').filter({hasText:error})
      const recovery=alert.getByRole('link',{name:retry,exact:true})
      await recovery.waitFor()
      assert.equal(await recovery.getAttribute('href'),path)
      assert.equal(await row.count(),0)
      if(malformedEventLists)assert.equal(await scope.getByText('Geen evenementen beschikbaar.',{exact:true}).count(),0)
      assert.equal(await scope.getByText('PRIVATE diagnostic').count(),0)
      assert.equal(await page.locator('html').getAttribute('lang'),locale)
      if(admin){
       assert.equal(await scope.locator('#event-aanmaken').isVisible(),true)
       assert.equal(await scope.locator('select[name="event_id"]').isDisabled(),true)
      }
      down=false
      await (mobile?recovery.tap():recovery.click())
      await row.waitFor()
      assert.equal(page.url(),origin+path)
      assert.equal(await alert.count(),0)
      if(admin){
       assert.equal(await scope.locator('select[name="event_id"] option').count(),2)
       templatesDown=true
       await page.reload()
       await row.waitFor()
       const templateAlert=scope.getByRole('alert').filter({hasText:templatesError})
       const templateRetry=templateAlert.getByRole('link',{name:retry,exact:true})
       await templateRetry.waitFor()
       const template=scope.locator('select[name="template_id"]')
       assert.equal(await template.isDisabled(),true)
       assert.equal(await scope.locator('select[name="event_id"]').isEnabled(),true)
       templatesDown=false
       await (mobile?templateRetry.tap():templateRetry.click())
       await row.waitFor()
       await template.filter({visible:true}).waitFor()
       await page.waitForFunction(()=>document.querySelector('select[name="template_id"]')?.disabled===false)
       assert.equal(await templateAlert.count(),0)
       assert.equal(page.url(),origin+path)
      }
      assert.equal(writes,0)
      console.log('PASS event list recovery retains active portal, selected event and setup context',mode,locale,mobile?'mobile':'desktop')
     }finally{await page.close()}
    }
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
