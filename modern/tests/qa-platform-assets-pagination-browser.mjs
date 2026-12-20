import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {decode,encode as encodeWire} from '../../lib/migration/wire.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', one='41c1d478-d738-4648-8824-f9ccf21ca701'
const two='d4e22682-f91f-4d6e-85ea-677123ef9161'
const actor={id:actorId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url'), expires_at=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:actorId,exp:expires_at,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at,expires_in:3600,user:actor}
const record=(id,name)=>({id,name,status:'published',start_at:new Date(Date.now()-3600000).toISOString(),end_at:new Date(Date.now()+3600000).toISOString()})
const events=[record(one,'Synthetic Alpha'),record(two,'Synthetic Beta')]
const workplace='6cebaa98-4a05-4d49-a0ac-5dd31f8afbed'
const locales=['nl','en','fr','de']
const badgeOnly=process.env.UPT_PLATFORM_AUTOMATION_BADGE_ONLY==='1'
const rolloutOnly=process.env.UPT_PLATFORM_ROLLOUT_ONLY==='1'
const formsOnly=process.env.UPT_PLATFORM_SAVE_FORMS_ONLY==='1'
const qrOnly=process.env.UPT_PLATFORM_QR_FORM_ONLY==='1'
const reportOnly=process.env.UPT_PLATFORM_REPORT_RECEIPTS_ONLY==='1'
const liveOnly=process.env.UPT_PLATFORM_COMMAND_CENTER_ONLY==='1'
const overviewOnly=process.env.UPT_PLATFORM_OVERVIEW_READ_ONLY==='1'
const snapshotOnly=process.env.UPT_PLATFORM_SNAPSHOT_ONLY==='1'
const snapshotCopy={
 nl:['Configuratieversie opslaan','Versienotitie','Wijziging bevestigd.','De wijziging is niet bevestigd. Controleer het overzicht vóór je opnieuw probeert.','Overzicht opnieuw laden'],
 en:['Save configuration version','Version notes','Change confirmed.','The change is unconfirmed. Check the overview before trying again.','Reload overview'],
 fr:['Enregistrer la version de configuration','Note de version','Modification confirmée.','La modification n’est pas confirmée. Vérifiez le tableau avant de réessayer.','Recharger le tableau'],
 de:['Konfigurationsversion speichern','Versionsnotiz','Änderung bestätigt.','Die Änderung ist nicht bestätigt. Prüfe zuerst die Übersicht.','Übersicht neu laden'],
}
const captureCopy={
 nl:['Bronevenement','Templatenaam','Template opslaan','Template geweigerd.'],
 en:['Source event','Template name','Save template','Template rejected.'],
 fr:['Événement source','Nom du modèle','Enregistrer le modèle','Modèle refusé.'],
 de:['Quellveranstaltung','Vorlagenname','Vorlage speichern','Vorlage abgelehnt.'],
}
const badgeCopy={
 nl:'1/1 actief · 1 controle(s) nakijken',
 en:'1/1 active · 1 check(s) to review',
 fr:'1/1 actif · 1 contrôle(s) à vérifier',
 de:'1/1 aktiv · 1 Prüfung(en) kontrollieren',
}
const badgeRule={automation_key:'fixture-rule',label:'Fixture control',description:'Fixture only',enabled:true,trigger_key:'runtime_check',action_key:'create_alert',delay_minutes:0,reminder_minutes:null,escalation_minutes:null,audience:'admin',channels:['in_app'],cooldown_minutes:0,max_retries:1,last_run_at:null,settings:{managed:'built_in'}}

const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,origin), asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',css:'text/css',html:'text/html; charset=utf-8',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(root,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const evidence=['1','all'].includes(process.env.UPT_LOCAL_ROUTE_SOURCE_MAP)?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist:root,origin,fixture:badgeOnly?'platform-automation-badge-localization':rolloutOnly?'platform-rollout-validation':overviewOnly?'platform-overview-scoped-recovery':'platform-asset-pagination-recovery',
 tracked:badgeOnly?['components/admin/automation-manager.tsx']:['components/admin/platform-workspace.tsx','components/admin/retry-platform-asset-page.tsx'],
}):null
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})

 for(const locale of process.env.UPT_PLATFORM_OVERVIEW_BEFORE==='1'?['nl']:locales){
  await Promise.all((process.env.UPT_PLATFORM_OVERVIEW_BEFORE==='1'?[false]:[false,true]).map(async mobile=>{
   const ctx=await browser.newContext({locale,timezoneId:mobile?'America/New_York':'UTC',serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},
     {name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    if(overviewOnly)await ctx.addInitScript(()=>{
     const set=globalThis.setTimeout
     globalThis.setTimeout=(fn,ms,...args)=>set(fn,ms===6500?1250:ms,...args)
    })
    if(qrOnly)await ctx.addInitScript(()=>{
     const set=globalThis.setTimeout
     globalThis.setTimeout=(fn,ms,...args)=>set(fn,ms===16000?1300:ms,...args)
    })
    const unexpectedWrites=[],reads=[],overviewReads=[]
    let overviewStage='blocked'
    let failPage=false,healthyRule=false,reportUnavailable=reportOnly,failedCenter=liveOnly
    const centerReads=[]
    const reportWrites=[],formWrites=[],qrRequests=[],rolloutWrites=[]
    let qrStatus='reject',rolloutResponse='reject',snapshotResponse='saved'
    const snapshotWrites=[],captureWrites=[]
    let captureResponse='saved'
    let assetKnown=false
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    await ctx.route('**/*',async r=>{
     const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
     if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
     if(snapshotOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
      assert.equal(method,'POST')
      const action=r.request().headers()['x-uptilldawn-action-hint']
      assert.ok(['lib/actions/platform.ts#snapshotPlatformConfiguration','lib/actions/platform.ts#captureEventTemplate'].includes(action))
      const capture=action.endsWith('#captureEventTemplate')
      const body=await new Response(r.request().postDataBuffer(),{headers:{'content-type':r.request().headers()['content-type']}}).formData()
      const [input]=decode(JSON.parse(body.get('_args')),body)
      if(capture){
       const sections=input.getAll('section')
       captureWrites.push({source:input.get('event_id'),name:input.get('name'),sections})
       if(!sections.length)return r.fulfill({status:422,json:{code:'platform_operation_rejected',error:'Synthetic rejected input'}})
       if(captureResponse==='saved')return r.fulfill({json:{value:encodeWire({saved:true},new FormData()),refresh:true}})
       return r.fulfill({status:409,json:{code:'platform_operation_unknown',error:'Synthetic unconfirmed'}})
      }
      snapshotWrites.push(input.get('note'))
      if(snapshotResponse==='saved')return r.fulfill({json:{value:encodeWire({saved:true},new FormData()),refresh:true}})
      return r.fulfill({status:409,json:{code:'platform_operation_unknown',error:'Synthetic unconfirmed'}})
     }
     if(qrOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
      assert.equal(method,'POST')
      assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'lib/actions/platform.ts#createQrResource')
      const body=r.request().postData()
      assert.ok(body.includes(workplace)&&body.includes(two)&&body.includes('/inventory'))
      qrRequests.push(body)
      if(qrStatus==='read')return r.fulfill({status:422,json:{code:'qr_registration_read',error:'Synthetic unread workplace'}})
      if(qrStatus==='saved')return r.fulfill({json:{value:encodeWire({saved:true},new FormData()),refresh:true}})
      if(qrStatus==='reject')return r.fulfill({status:422,json:{code:'qr_registration_rejected',error:'Synthetic rejected'}})
      return // no response ever arrives; don't replay the request
     }
     if(rolloutOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
      assert.equal(method,'POST')
      assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'lib/actions/platform.ts#setFeatureRollout')
      const body=await new Response(r.request().postDataBuffer(),{headers:{'content-type':r.request().headers()['content-type']}}).formData()
      const [input]=decode(JSON.parse(body.get('_args')),body)
      rolloutWrites.push(Object.fromEntries(input))
      if(rolloutResponse==='unknown')return r.fulfill({status:409,json:{code:'platform_operation_unknown',error:'Synthetic unconfirmed'}})
      if(rolloutResponse==='saved')return r.fulfill({json:{value:encodeWire({saved:true},new FormData()),refresh:true}})
      return r.fulfill({status:422,json:{code:'platform_operation_rejected',error:'Synthetic rejected'}})
     }
     if(formsOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
      assert.equal(method,'POST')
      const action=r.request().headers()['x-uptilldawn-action-hint']
      assert.ok(['lib/actions/platform.ts#createKnowledgeArticle','lib/actions/platform.ts#savePayRate','lib/actions/platform.ts#updateAssetMetadata'].includes(action),action)
      formWrites.push({action,body:r.request().postData()})
      if(action.endsWith('#updateAssetMetadata')&&assetKnown)
       return r.fulfill({status:422,json:{code:'platform_operation_rejected',error:'Fixture rejected'}})
      return r.fulfill({status:409,json:{code:'platform_operation_unknown',error:'Fixture unconfirmed'}})
     }
     if(reportOnly&&loc.origin===origin&&loc.pathname==='/api/migration/actions'){
      assert.equal(method,'POST')
      assert.equal(r.request().headers()['x-uptilldawn-action-hint'],'lib/actions/platform.ts#generateEventReport')
      reportWrites.push(r.request().postData())
      return r.fulfill({status:409,json:{code:'platform_operation_unknown',error:'Fixture unconfirmed'}})
     }
     if(loc.origin!==database)return r.fulfill({status:404,json:{}})
     if(method==='OPTIONS')return r.fulfill({status:204,headers})
     if(['PATCH','PUT','DELETE'].includes(method)||(method==='POST'&&(!loc.pathname.includes('/rpc/')||key==='upt_update_inventory_asset_form')))unexpectedWrites.push(key)
     const offset=Number(loc.searchParams.get('offset')??0), limit=Number(loc.searchParams.get('limit')??'21')
     if(key==='inventory_items'){
      reads.push({offset,limit,order:loc.searchParams.get('order')})
      if(failPage&&offset===20)return r.fulfill({status:403,json:{code:'42501',message:'PRIVATE diagnostic'},headers})
     }
     if(overviewOnly&&key==='upt_recovery_readiness')return r.fulfill({status:200,json:{objectives:{},physicalRestoreProof:'pending',physicalRestoreProofRequired:true},headers})
     // Shell and sidebar queries also read events; inject this fault only
     // in the workspace overview query rather than those independent reads.
     if(overviewOnly&&(['feature_rollouts','upt_admin_release_readiness_snapshot','automation_rules'].includes(key)||
       key==='events'&&loc.searchParams.get('select')==='id,name,status,start_at,end_at,venue,address')){
      overviewReads.push(key)
      if((overviewStage==='blocked'&&key==='feature_rollouts')||
        (overviewStage==='missing-events'&&key==='events')||
        (overviewStage==='missing-automation'&&key==='automation_rules'))return
      if(key==='upt_admin_release_readiness_snapshot'){
       const release={checked_at:new Date().toISOString(),latest_migration_version:'20260927124905',
        active_sessions:0,active_breaks:0,open_incidents:0,pending_checkins:0,pending_checkouts:0,
        offline_pending:0,offline_failed:0,offline_stale:0}
       if(overviewStage==='blocked')delete release.offline_failed
       return r.fulfill({status:200,json:[release],headers})
      }
     }
     if(reportUnavailable&&['planning_recommendations','event_report_snapshots'].includes(key))
      return r.fulfill({status:503,json:{code:'fixture',message:'PRIVATE diagnostic'},headers})
     if(liveOnly&&key==='upt_command_center'){
      const id=r.request().postDataJSON().p_event
      centerReads.push(id)
      if(id===one&&failedCenter){
       // A request which never supplies a response during the page's read budget.
       await new Promise(resolve=>setTimeout(resolve,8200))
       return r.abort().catch(()=>{})
      }
      return r.fulfill({status:200,json:{event:{id,name:id===one?'Fixture live A':'Fixture live B',status:'published'},
       workplaces:[{id:workplace,name:'Fixture post B',minimumStaff:1,targetStaff:2,activeStaff:1,
        openIncidents:0,lowInventory:0,responsibles:[]} ]},headers})
     }
     let json=key==='upt_current_session_context'?[{id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}]:
      loc.pathname==='/auth/v1/user'?actor:
      ['upt_is_admin','upt_can_manage_administration'].includes(key)?true:
      ['upt_chat_unread_total','upt_notification_badge_count'].includes(key)?0:
      key==='feature_rollouts'&&rolloutOnly?[{feature_key:'test_feature',audience:'staff',enabled:true,rollout_percentage:70,notes:'Fixture only'}]:
      key==='automation_rules'&&badgeOnly?[{...badgeRule,last_run_at:healthyRule?new Date().toISOString():null}]:
      key==='upt_admin_personnel_details_v2'&&formsOnly?[{...actor,full_name:'Synthetic Crew'}]:
      key==='inventory_items'?Array.from({length:21},(_,i)=>({id:'asset-'+i,event_id:two,workplace_id:workplace,name:'Synthetic Asset '+String(i+1).padStart(2,'0'),maintenance_due_at:null,available_quantity:1,total_quantity:1,reorder_threshold:0})).slice(offset,offset+limit):
      key==='planning_recommendations'?[{id:'98d25261-18b5-48ec-993c-e106bff10564',event_id:two,workplace_id:workplace,role_name:'Fixture Capacity',scheduled_start:'2026-12-19T23:30:00Z',score:75,reasons:[]}]:
      key==='workplaces'?[{id:workplace,event_id:two,name:'Fixture post B'}]:
      key==='events'?events:
      []
     if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
     return r.fulfill({status:200,json,headers})
    })
    const page=await ctx.newPage()
    page.setDefaultTimeout(7500)
    await evidence?.start(page)
    if(snapshotOnly){
     const [label,notes,saved,unknown,reload]=snapshotCopy[locale]
     for(const path of ['/admin/platform','/portals/administration/modules/settings?platform=1']){
      const href=origin+path,start=snapshotWrites.length
      await page.goto(href,{waitUntil:'domcontentloaded'})
      const form=page.locator('form').filter({has:page.locator('input[name=note]')})
      await form.waitFor()
      assert.equal(await form.count(),1)
      assert.equal(await form.getAttribute('aria-busy'),'false','configuration snapshots must distinguish an unconfirmed response')
      const note=form.getByRole('textbox',{name:notes})
      const button=form.getByRole('button',{name:label,exact:true})
      snapshotResponse='saved'
      await note.fill('Fixture confirmed')
      await (mobile?button.tap():button.click())
      await form.getByRole('status').filter({hasText:saved}).waitFor()
      assert.equal(await note.inputValue(),'')
      snapshotResponse='unknown'
      await note.fill('Fixture unconfirmed')
      await (mobile?button.tap():button.click())
      await form.getByRole('alert').filter({hasText:unknown}).waitFor()
      assert.equal(await note.inputValue(),'Fixture unconfirmed')
      assert.equal(await button.isDisabled(),true)
      await form.evaluate(el=>el.requestSubmit())
      assert.deepEqual(snapshotWrites.slice(start),['Fixture confirmed','Fixture unconfirmed'])
      const refresh=form.getByRole('button',{name:reload,exact:true})
      await (mobile?refresh.tap():refresh.click())
      await form.getByRole('alert').waitFor({state:'detached'})
      assert.equal(page.url(),href)
      console.log('PASS configuration version confirmation and no replay',locale,mobile?'mobile':'desktop',path)
      const [sourceLabel,nameLabel,submitLabel,rejected]=captureCopy[locale]
      const capture=page.locator('form').filter({has:page.locator('input[name=section]')})
      await capture.waitFor()
      assert.equal(await capture.getAttribute('aria-busy'),'false','template capture must report unconfirmed writes on the same form')
      const captureButton=capture.getByRole('button',{name:submitLabel,exact:true})
      const name=capture.getByRole('textbox',{name:nameLabel})
      const source=capture.getByRole('combobox',{name:sourceLabel})
      await source.selectOption(two)
      await name.fill('Fixture event template')
      const checkboxes=capture.getByRole('checkbox')
      assert.equal(await checkboxes.count(),5)
      for(const field of await checkboxes.all())await field.uncheck()
      const fromCapture=captureWrites.length
      await (mobile?captureButton.tap():captureButton.click())
      await capture.getByRole('alert').filter({hasText:rejected}).waitFor()
      assert.equal(await name.inputValue(),'Fixture event template')
      assert.equal(await captureButton.isDisabled(),false)
      captureResponse='saved'
      await capture.locator('[name=section][value=workplaces]').check()
      await (mobile?captureButton.tap():captureButton.click())
      await capture.getByRole('status').filter({hasText:saved}).waitFor()
      assert.equal(await name.inputValue(),'')
      await source.selectOption(two)
      await name.fill('Fixture unconfirmed template')
      captureResponse='unknown'
      await (mobile?captureButton.tap():captureButton.click())
      await capture.getByRole('alert').filter({hasText:unknown}).waitFor()
      assert.equal(await name.inputValue(),'Fixture unconfirmed template')
      assert.equal(await captureButton.isDisabled(),true)
      await capture.evaluate(form=>form.requestSubmit())
      assert.deepEqual(captureWrites.slice(fromCapture),[
       {source:two,name:'Fixture event template',sections:[]},
       {source:two,name:'Fixture event template',sections:['workplaces']},
       {source:two,name:'Fixture unconfirmed template',sections:['workplaces','briefing','tasks','checklists','inventory']},
      ])
      assert.equal(page.url(),href)
      console.log('PASS event template sections, confirmation and no replay',locale,mobile?'mobile':'desktop',path)

     }
     assert.deepEqual(unexpectedWrites,[])
     await evidence?.finish(page)
     return
    }
    if(rolloutOnly){
     const label={nl:'Uitrolpercentage',fr:'Pourcentage de déploiement',en:'Rollout percentage',de:'Rollout-Prozentsatz'}[locale]
     for(const path of ['/admin/platform','/portals/administration/modules/settings?platform=1']){
      const href=origin+path
      const prior=rolloutWrites.length
      await page.goto(href,{waitUntil:'domcontentloaded'})
      const percentage=page.getByRole('spinbutton',{name:label,exact:true})
      const form=page.locator('form').filter({has:percentage})
      const [audience,notes]={
       nl:['Doelgroep','Notitie'],fr:['Public cible','Note'],en:['Audience','Note'],de:['Zielgruppe','Notiz'],
      }[locale]
      assert.equal(await form.getByRole('combobox',{name:audience,exact:true}).inputValue(),'staff')
      assert.equal(await form.getByRole('textbox',{name:notes,exact:true}).inputValue(),'Fixture only')
      for(const field of ['audience','rollout_percentage','notes','enabled']){
       const description=await form.locator('[name="'+field+'"]').getAttribute('aria-describedby')
       assert.ok(description)
       assert.ok((await form.locator('[id="'+description+'"]').innerText()).trim())
      }
      const button=form.locator('button[type=submit]')
      const submit=()=>mobile?button.tap():button.click()
      const [rejected,confirmed,unknown]={
       nl:['De instelling is geweigerd.','Wijziging bevestigd.','De wijziging is niet bevestigd.'],
       fr:['Le paramètre a été refusé.','Modification confirmée.','La modification n’est pas confirmée.'],
       en:['The setting was rejected.','Change confirmed.','The change is unconfirmed.'],
       de:['Die Einstellung wurde abgelehnt.','Änderung bestätigt.','Die Änderung ist nicht bestätigt.'],
      }[locale]
      assert.equal(await percentage.inputValue(),'70')
      await percentage.fill('')
      await submit()
      assert.equal(await percentage.evaluate(el=>el.validity.valueMissing),true)
      assert.equal(rolloutWrites.length,prior)
      rolloutResponse='reject'
      await percentage.fill('0')
      await submit()
      await form.getByRole('alert').filter({hasText:rejected}).waitFor()
      assert.equal(rolloutWrites.length,prior+1)
      assert.equal(rolloutWrites.at(-1).rollout_percentage,'0')
      assert.equal(rolloutWrites.at(-1).feature_key,'test_feature')
      assert.equal(await percentage.inputValue(),'0')
      rolloutResponse='saved'
      await submit()
      await form.getByRole('status').filter({hasText:confirmed}).waitFor()
      assert.equal(rolloutWrites.length,prior+2)
      assert.equal(rolloutWrites.at(-1).rollout_percentage,'0')
      rolloutResponse='unknown'
      await percentage.fill('15')
      await submit()
      await form.getByRole('alert').filter({hasText:unknown}).waitFor()
      assert.equal(await percentage.inputValue(),'15')
      assert.equal(await button.isDisabled(),true)
      await form.evaluate(el=>el.requestSubmit())
      assert.equal(rolloutWrites.length,prior+3)
      assert.equal(page.url(),href)
      console.log('PASS rollout validates input and distinguishes confirmed, rejected and unconfirmed saves',locale,mobile?'mobile':'desktop',path)
     }
     assert.deepEqual(unexpectedWrites,[])
     await evidence?.finish(page)
     return
    }
    if(overviewOnly){
     const copy={
      nl:['Niet alle platformgegevens konden worden geladen.','Overzicht opnieuw laden'],
      en:['Some platform data could not be loaded.','Reload overview'],
      fr:['Certaines données de la plateforme n’ont pas pu être chargées.','Recharger le tableau'],
      de:['Einige Plattformdaten konnten nicht geladen werden.','Übersicht neu laden'],
     }[locale]
     for(const path of ['/admin/platform?assetsPage=1','/portals/administration/modules/settings?platform=1&assetsPage=1']){
      const href=origin+path
      const diagnostic=page.getByRole('alert').getByText(copy[0],{exact:true})
      const reload=page.locator('[data-platform-read-status]').getByRole('button',{name:copy[1],exact:true})
      const select=page.locator('#platform-planning select[name=event_id]')
      for(const stage of ['blocked','missing-events','missing-automation']){
       overviewStage=stage
       overviewReads.splice(0)
       await page.goto(href,{waitUntil:'domcontentloaded'})
       await diagnostic.waitFor({timeout:4500})
       assert.equal(await page.locator('#platform-assets summary').filter({hasText:'Synthetic Asset 01'}).count(),1)
       assert.equal(await page.locator('[data-release-known]').count(),stage==='blocked'?0:1)
       assert.equal(await select.locator('option[value="'+one+'"]').count(),stage==='missing-events'?0:1)
       if(stage==='missing-events'){
        assert.equal(await page.locator('[data-platform-no-events]').count(),0)
        const qr=page.locator('form').filter({has:page.locator('select[name=resource_type]')})
        const knowledge=page.locator('form').filter({has:page.locator('textarea[name=body]')})
        assert.equal(await qr.locator('button[type=submit]').isDisabled(),true)
        assert.equal(await knowledge.locator('button[type=submit]').isDisabled(),true)
       }
       if(stage==='missing-automation')assert.equal(await page.locator('#automatiseringen').count(),0)
       assert.equal(overviewReads.filter(key=>key===({blocked:'feature_rollouts','missing-events':'events','missing-automation':'automation_rules'}[stage])).length,1)
       overviewStage='healthy'
       await (mobile?reload.tap():reload.click())
       await select.locator('option[value="'+one+'"]').waitFor({state:'attached'})
       await diagnostic.waitFor({state:'detached'})
       assert.equal(page.url(),href)
      }
      console.log('PASS Platform partial reads and release snapshot recover in place',locale,mobile?'mobile':'desktop',path)
     }
     assert.deepEqual(unexpectedWrites,[])
     await evidence?.finish(page)
     return
    }
    if(qrOnly){
     const [unknown,reload,rejected]={
      nl:['Aanmaken niet bevestigd.','QR-lijst opnieuw laden','Kies een geldige interne route'],
      fr:['Création non confirmée.','Recharger la liste QR','Choisissez un chemin interne valide'],
      en:['Creation unconfirmed.','Reload QR list','Choose a valid internal path'],
      de:['Erstellung nicht bestätigt.','QR-Liste neu laden','Wähle einen gültigen internen Pfad'],
     }[locale]
     for(const path of ['/admin/platform','/portals/administration/modules/settings?platform=1']){
      const href=origin+path
      const prior=qrRequests.length
      await page.goto(href,{waitUntil:'domcontentloaded'})
      const form=page.locator('form').filter({has:page.locator('select[name="resource_type"]')})
      const button=form.locator('button[type="submit"]')
      const input=name=>form.locator('[name="'+name+'"]')
      const [submitLabel,readFailure,saved]={
       nl:['QR-code aanmaken','De werkplek kon niet worden gecontroleerd.','QR-code aangemaakt.'],
       fr:['Créer le code QR','Le poste n’a pas pu être vérifié.','Code QR créé.'],
       en:['Create QR code','The workplace could not be verified.','QR code created.'],
       de:['QR-Code erstellen','Der Arbeitsplatz konnte nicht geprüft werden.','QR-Code erstellt.'],
      }[locale]
      await form.getByRole('button',{name:submitLabel,exact:true}).waitFor()
      for(const field of ['title','resource_type','event_id','workplace_id','route']){
       const description=await input(field).getAttribute('aria-describedby')
       assert.ok(description)
       assert.ok((await form.locator('[id="'+description+'"]').innerText()).trim())
      }
      await input('title').fill('Synthetic QR')
      await input('event_id').selectOption(two)
      await input('workplace_id').selectOption(workplace)
      await input('route').fill('/inventory')
      qrStatus='reject'
      await (mobile?button.tap():button.click())
      await form.getByRole('alert').filter({hasText:rejected}).waitFor()
      assert.equal(await button.isEnabled(),true)
      qrStatus='read'
      await (mobile?button.tap():button.click())
      await form.getByRole('alert').filter({hasText:readFailure}).waitFor()
      assert.equal(await input('title').inputValue(),'Synthetic QR')
      assert.equal(await input('workplace_id').inputValue(),workplace)
      assert.equal(await button.isEnabled(),true)
      qrStatus='saved'
      await (mobile?button.tap():button.click())
      await form.getByRole('status').filter({hasText:saved}).waitFor()
      assert.equal(await input('title').inputValue(),'')
      await input('title').fill('Synthetic QR')
      await input('event_id').selectOption(two)
      await input('workplace_id').selectOption(workplace)
      await input('route').fill('/inventory')
      qrStatus='stall'
      await (mobile?button.tap():button.click())
      await form.getByRole('alert').filter({hasText:unknown}).waitFor()
      for(const [name,value] of [['title','Synthetic QR'],['event_id',two],['workplace_id',workplace],['route','/inventory']])
       assert.equal(await input(name).inputValue(),value)
      assert.equal(await button.isDisabled(),true)
      await form.evaluate(el=>el.requestSubmit())
      assert.equal(qrRequests.length,prior+4)
      const recheck=form.getByRole('button',{name:reload,exact:true})
      await Promise.all([page.waitForEvent('domcontentloaded'),mobile?recheck.tap():recheck.click()])
      await button.waitFor()
      assert.equal(page.url(),href)
      assert.equal(qrRequests.length,prior+4)
      console.log('PASS QR form retains inputs on transport outage, requires same-portal recheck and does not replay',locale,mobile?'mobile':'desktop',path)
     }
     assert.deepEqual(unexpectedWrites,[])
     await evidence?.finish(page)
     return
    }
    if(formsOnly){
     const copy={
      nl:['De wijziging is niet bevestigd.','De instelling is geweigerd.'],
      fr:['La modification n’est pas confirmée.','Le paramètre a été refusé.'],
      en:['The change is unconfirmed.','The setting was rejected.'],
      de:['Die Änderung ist nicht bestätigt.','Die Einstellung wurde abgelehnt.'],
     }[locale]
     for(const path of ['/admin/platform','/portals/administration/modules/settings?platform=1']){
      await page.goto(origin+path,{waitUntil:'domcontentloaded'})
      const knowledge=page.locator('form').filter({has:page.locator('textarea[name="body"]')})
      const rate=page.locator('form').filter({has:page.locator('input[name="hourly_rate"]')})
      const row=page.locator('details').filter({has:page.locator('summary').filter({hasText:'Synthetic Asset 01'})})
      await row.locator('summary').click()
      const asset=row.locator('form')
      await knowledge.locator('[name="title"]').fill('Synthetic article')
      await knowledge.locator('[name="body"]').fill('Only fixture content')
      await rate.locator('[name="user_id"]').selectOption(actorId)
      await rate.locator('[name="hourly_rate"]').fill('21.05')
      await asset.locator('[name="unit_cost"]').fill('12.50')
      assetKnown=true
      await asset.locator('button[type="submit"]').click()
      await asset.getByRole('alert').filter({hasText:copy[1]}).waitFor()
      assert.equal(await asset.locator('button[type="submit"]').isEnabled(),true)
      assetKnown=false
      const offset=formWrites.length
      for(const [entry,field,wanted,action] of [
       [knowledge,'title','Synthetic article','createKnowledgeArticle'],[rate,'hourly_rate','21.05','savePayRate'],[asset,'unit_cost','12.50','updateAssetMetadata'],
      ]){
       await entry.locator('button[type="submit"]').click()
       await entry.getByRole('alert').filter({hasText:copy[0]}).waitFor()
       assert.equal(await entry.locator('[name="'+field+'"]').inputValue(),wanted)
       assert.equal(await entry.locator('button[type="submit"]').isDisabled(),true)
       await entry.evaluate(el=>el.requestSubmit())
       assert.equal(formWrites.slice(offset).filter(x=>x.action.endsWith('#'+action)).length,1)
       assert.equal(page.url(),origin+path)
      }
      console.log('PASS platform form confirmation, same portal and no duplicate submit',locale,mobile?'mobile':'desktop',path)
     }
     assert.deepEqual(unexpectedWrites,[])
     return
    }
    if(liveOnly){
     const path='/admin/platform'
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     const section=page.locator('section').filter({has:page.getByRole('heading',{name:'Fixture live B'})})
     await section.getByRole('heading',{name:'Fixture live B'}).waitFor({timeout:6500})
     const partiallyAvailable={
      nl:'Niet alle live evenementen zijn geladen.',
      fr:'Certains événements en cours sont indisponibles.',
      en:'Some live events could not be loaded.',
      de:'Einige laufende Events fehlen.',
     }[locale]
     await section.getByRole('alert').filter({hasText:partiallyAvailable}).waitFor()
     assert.equal(await section.getByRole('heading',{name:'Fixture live A'}).count(),0)
     assert.equal(await page.getByText('Geen lopend evenement.',{exact:true}).count(),0)
     assert.deepEqual(centerReads.sort(),[one,two].sort())
     failedCenter=false
     await section.getByRole('button').last().click()
     await page.getByRole('heading',{name:'Fixture live A'}).waitFor()
     assert.equal(await section.getByRole('alert').count(),0)
     assert.equal(page.url(),origin+path)
     assert.deepEqual(unexpectedWrites,[])
     await evidence?.finish(page)
     console.log('PASS active event center partial timeout and same-page retry',locale,mobile?'mobile':'desktop')
     return
    }
    if(reportOnly){
     const path='/admin/platform'
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     const planning=page.locator('#platform-planning'),reporting=page.locator('#platform-reporting')
     const copy={
      nl:['Planningvoorstellen konden niet worden geladen.','Evenementrapporten konden niet worden geladen.','De wijziging is niet bevestigd.'],
      en:['Could not load planning recommendations.','Could not load event reports.','The change is unconfirmed.'],
      fr:['Impossible de charger les propositions de planning.','Impossible de charger les rapports d’événement.','La modification n’est pas confirmée.'],
      de:['Planungsvorschläge konnten nicht geladen werden.','Eventberichte konnten nicht geladen werden.','Die Änderung ist nicht bestätigt.'],
     }[locale]
     await planning.getByRole('alert').filter({hasText:copy[0]}).waitFor()
     await reporting.getByRole('alert').filter({hasText:copy[1]}).waitFor()
     assert.equal(await page.getByText('PRIVATE diagnostic').count(),0)
     reportUnavailable=false
     await reporting.locator('button').last().click()
     await reporting.getByRole('alert').filter({hasText:copy[1]}).waitFor({state:'hidden'})
     assert.equal(page.url(),origin+path)
     assert.equal(reportWrites.length,0)
     const form=reporting.locator('form').filter({has:page.locator('select[name="event_id"]')})
     await form.locator('select[name="event_id"]').selectOption(two)
     await form.locator('button[type="submit"]').click()
     await form.getByRole('alert').filter({hasText:copy[2]}).waitFor()
     assert.equal(await form.locator('select[name="event_id"]').inputValue(),two)
     assert.equal(await form.locator('button[type="submit"]').isDisabled(),true)
     await form.evaluate(el=>el.requestSubmit())
     assert.equal(reportWrites.length,1)
     assert.ok(reportWrites[0].includes(two))
     assert.deepEqual(unexpectedWrites,[])
     await evidence?.finish(page)
     console.log('PASS planning/report unavailable, same-portal retry and one report confirmation',locale,mobile?'mobile':'desktop')
     return
    }
    if(badgeOnly){
     const path='/admin/platform'
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     const panel=page.locator('#automatiseringen')
     await panel.getByText('Fixture control',{exact:true}).waitFor()
     await panel.getByText(badgeCopy[locale],{exact:true}).waitFor()
     healthyRule=true
     await page.reload({waitUntil:'domcontentloaded'})
     await panel.getByText(badgeCopy[locale].split(' · ')[0],{exact:true}).waitFor()
     assert.equal(await panel.getByText(badgeCopy[locale],{exact:true}).count(),0)
     assert.equal(page.url(),origin+path)
     assert.deepEqual(unexpectedWrites,[])
     await evidence?.finish(page)
     console.log('PASS automation status counts and follow-up are localized',locale,mobile?'mobile':'desktop')
     return
    }
    for(const path of ['/admin/platform','/portals/administration/modules/settings?platform=1']){
     await page.goto(origin+path,{waitUntil:'domcontentloaded'})
     const words={nl:['Volgende','Vorige','Opnieuw proberen'],en:['Next','Previous','Try again'],fr:['Suivant','Précédent','Réessayer'],de:['Weiter','Zurück','Erneut versuchen']}[locale]
     const panel=page.locator('#platform-assets')
     const asset20=panel.locator('summary').filter({hasText:'Synthetic Asset 20'})
     const asset21=panel.locator('summary').filter({hasText:'Synthetic Asset 21'})
     await asset20.waitFor()
     assert.equal(await asset21.count(),0)
     assert.equal(await panel.locator('details').count(),20)
     failPage=true
     await panel.getByRole('link',{name:words[0],exact:true}).click()
     const failed=panel.getByRole('button',{name:words[2],exact:true})
     await failed.waitFor()
     assert.equal(await panel.getByText('PRIVATE diagnostic').count(),0)
     assert.equal(await asset21.count(),0)
     assert.equal(new URL(page.url()).searchParams.get('assetsPage'),'2')
     assert.equal(new URL(page.url()).pathname,new URL(origin+path).pathname)
     failPage=false
     await failed.click()
     await asset21.waitFor()
     assert.equal(await asset20.count(),0)
     assert.equal(new URL(page.url()).searchParams.get('assetsPage'),'2')
     await panel.getByRole('link',{name:words[1],exact:true}).click()
     await asset20.waitFor()
     assert.ok(reads.some(query=>query.offset===20&&query.limit===21&&query.order==='name.asc,id.asc'))
     assert.equal(new URL(page.url()).pathname,new URL(origin+path).pathname)
    }
    assert.deepEqual(unexpectedWrites,[])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,portals:2,asset21Reachable:true,localPageRetry:true,localOnly:true}))
   }finally{await ctx.close()}
  }))
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
