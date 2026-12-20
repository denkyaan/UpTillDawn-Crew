import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'
import {nativeInventoryActionResponse} from '../src/api/native-inventory-checklist-actions.ts'
import {inventoryAccessUnavailableCopy,inventoryWriteUnconfirmedCopy} from '../../lib/crew/inventory-write-receipt.ts'
import {materialFieldCopy} from '../../lib/workplace-material-field-copy.ts'

const port=Number(process.env.UPT_INVENTORY_FIXTURE_PORT??55423),site='http://127.0.0.1:'+port,db='http://127.0.0.1:54321'
assert.ok(Number.isInteger(port)&&port>=1024&&port<=65535,'VALID_LOOPBACK_FIXTURE_PORT_REQUIRED')
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist,origin:site,fixture:'inventory-document-deadline',
 tracked:process.env.UPT_INVENTORY_MATERIAL_LABELS_ONLY==='1'
  ?['components/crew/workplace-inventory-materials.tsx','lib/workplace-material-field-copy.ts','components/crew/event-documents-panel.tsx','app/(app)/inventory/page.tsx']
  :['components/crew/event-documents-panel.tsx','app/(app)/inventory/page.tsx'],
}):null
const server=createServer(async(req,res)=>{
 const {pathname}=new URL(req.url,site),asset=pathname.startsWith('/assets/')||pathname.includes('.')?pathname:'/index.html'
 const types={js:'application/javascript; charset=utf-8',html:'text/html; charset=utf-8',css:'text/css',json:'application/json'}
 try{res.setHeader('content-type',types[asset.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(join(dist,asset)))}
 catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
const event='77aa86bc-306a-4f69-be21-2fcff741642d',uid='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4'
const actor={id:uid,email:'fixture@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),ex=Math.floor(Date.now()/1000)+3600
const session={access_token:encode({alg:'HS256'})+'.'+encode({sub:uid,exp:ex,role:'authenticated',aal:'aal1'})+'.fixture',
 token_type:'bearer',refresh_token:'fixture-refresh',expires_at:ex,expires_in:3600,user:actor}
const workplace='ae2331f8-a3ff-4072-9805-75289af461f6'
const material='0bc6a9dc-ae41-4bfc-b2d7-5916a53961a0'
const assetAction='lib/actions/uptilldawn.ts#updateInventoryAssetDetails'
const assetNames={nl:['ASSETGEGEVENS OPSLAAN','Assetgegevens opgeslagen.','Inventaris opnieuw laden'],fr:['ENREGISTRER L’ACTIF','Informations de l’actif enregistrées.','Recharger l’inventaire'],en:['SAVE ASSET DETAILS','Asset details saved.','Reload inventory'],de:['ASSETDATEN SPEICHERN','Assetdaten gespeichert.','Bestand neu laden']}
const docs=['held','ready'].map(filename=>({id:'doc-'+filename,title:'Fixture '+filename+' document',event_id:event,workplace_id:workplace,audience:'employee',
 offline_critical:false,kind:'briefing',storage_path:'fixture-event/'+filename+'.pdf',file_name:filename+'.pdf',file_size_bytes:3000,is_active:true}))
const probeMaterialLabels=process.env.UPT_INVENTORY_MATERIAL_LABELS_BEFORE==='1'
const testMaterialLabels=process.env.UPT_INVENTORY_MATERIAL_LABELS_ONLY==='1'
const testReturns=process.env.UPT_INVENTORY_RETURNS_ONLY==='1'
const decisionAction='lib/actions/uptilldawn.ts#decideInventorySettlement'
const report='0bc6a9dc-ae41-4bfc-b2d7-5916a53961a2',issued='0bc6a9dc-ae41-4bfc-b2d7-5916a53961a3'
const reviews={
 nl:['Beslissing','Toelichting','Beslissing opslaan','Geef een reden van minstens 3 tekens.','Inventaris opnieuw laden'],
 en:['Decision','Reason','Save decision','Enter a reason of at least 3 characters.','Reload inventory'],
 fr:['Décision','Motif','Enregistrer la décision','Saisissez un motif d’au moins 3 caractères.','Recharger l’inventaire'],
 de:['Entscheidung','Begründung','Entscheidung speichern','Gib eine Begründung mit mindestens 3 Zeichen ein.','Bestand neu laden'],
}
const translations={
 nl:['Opnieuw proberen','Bestandslink tijdelijk niet beschikbaar'],
 en:['Try again','File link temporarily unavailable'],
 fr:['Réessayer','Lien temporairement indisponible'],
 de:['Erneut versuchen','Dateilink vorübergehend nicht verfügbar'],
}
const inventoryTextCopy={
 nl:['Werkplek','Titel','Tekst of instructies'],
 en:['Workplace','Title','Text or instructions'],
 fr:['Poste','Titre','Texte ou consignes'],
 de:['Arbeitsplatz','Titel','Text oder Anweisungen'],
}

let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[retryLabel,heldCopy]] of Object.entries(translations))for(const mobile of [false,true])for(const scope of testReturns?['admin','staff','responsible_lead','responsible_unassigned']:testMaterialLabels?['admin','staff','responsible_lead']:['staff','admin']){
  const role=scope==='responsible_unassigned'?'responsible_lead':scope
  const admin=role==='admin'
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const target=site+'/inventory?event='+event+'&workplace='+workplace
   const profile={id:uid,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:site},{name:'uptilldawn-language',value:locale,url:site},{name:'uptilldawn-language-source',value:'account',url:site}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let phase=testMaterialLabels||testReturns?'available':'held-list',writes=0,reviewReads=0
   const opened=[],assetWrites=[]
   let assetReceipt=false,assetAccess=true
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===site&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===site&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     assert.equal(r.request().postDataJSON().id,'external-services')
     return r.fulfill({json:{value:[]}})
    }
    if(testReturns&&loc.origin===site&&loc.pathname==='/api/migration/actions'){
     const headers=await r.request().allHeaders()
     assert.equal(headers['x-uptilldawn-action-hint'],decisionAction)
     const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
     const response=await nativeInventoryActionResponse(req,{
      auth:{getUser:async()=>({data:{user:actor},error:null})},
      rpc:async(name,args)=>{
       if(name==='upt_current_profile')return {data:[profile],error:null}
       if(name==='upt_current_effective_role')return {data:role,error:null}
       assert.equal(name,'upt_decide_inventory_settlement')
       assert.deepEqual(args,{p_request:report,p_decision:'rejected',p_note:'Fixture reason'})
       assetWrites.push(args)
       return {data:[],error:null}
      },
     },decisionAction)
     return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
    }
    if(testMaterialLabels&&admin&&loc.origin===site&&loc.pathname==='/api/migration/actions'){
     const headers=await r.request().allHeaders()
     assert.equal(headers['x-uptilldawn-action-hint'],assetAction)
     const req=new Request(loc,{method,headers,body:r.request().postDataBuffer()})
     const response=await nativeInventoryActionResponse(req,{
      auth:{getUser:async()=>({data:{user:actor},error:null})},
      rpc:async(name,args)=>{
       if(name==='upt_current_profile')return {data:[profile],error:null}
       if(name==='upt_current_effective_role')return {data:assetAccess?role:null,error:null}
       assert.equal(name,'upt_set_inventory_asset_details')
       assert.equal(args.p_item,material)
       assetWrites.push(args)
       return assetReceipt?{data:null,error:null}:{data:[],error:null}
      },
     },assetAction)
     assert.equal(response.status,!assetAccess?503:assetReceipt?200:409)
     return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()})
    }
    if(loc.origin!==db)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':site,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS',
     'access-control-expose-headers':'content-range'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(loc.pathname.includes('/storage/v1/object/sign/work-media/')){
     assert.equal(method,'POST')
     assert.ok(docs.some(x=>x.storage_path==='fixture-event/'+key),'only a confirmed, scoped document can be signed')
     opened.push(key)
     if(key==='held.pdf'&&phase==='held-link')return
     if(key==='held.pdf'&&phase==='unavailable')return r.fulfill({status:503,json:{message:'unavailable'},headers})
     if(key==='held.pdf'&&phase==='denied')return r.fulfill({status:403,json:{message:'restricted'},headers})
     return r.fulfill({json:{signedURL:'/object/sign/work-media/fixture-event/'+key+'?token=loopback-fixture'},headers})
    }
    if(!['GET','HEAD'].includes(method)&&!loc.pathname.includes('/rpc/'))writes++
    if(testReturns&&key==='inventory_settlement_requests'){
     reviewReads++
     assert.ok(scope==='admin'||scope==='responsible_lead')
     assert.equal(loc.searchParams.get('workplace_id'),'in.('+workplace+')')
     assert.equal(loc.searchParams.get('status'),'eq.pending')
     headers['content-range']='0-0/1'
     return r.fulfill({headers,json:[{id:report,issue_id:issued,event_id:event,workplace_id:workplace,user_id:uid,status:'pending',condition:'returned',quantity:1,notes:'Fixture return',
      inventory_issues:{id:issued,workplace_id:workplace,event_id:event,user_id:uid,outstanding_quantity:1,inventory_items:{name:'Fixture return cable',workplace_id:workplace,event_id:event}},
     }]})
    }
    if(key==='event_documents'){
     if(loc.searchParams.get('workplace_id')!=='in.('+workplace+')')return r.fulfill({json:[],headers})
     if(phase==='held-list')return
     if(phase==='malformed-list')return r.fulfill({json:[...docs,null],headers})
    }
    const selected={id:event,name:'Controlled event',status:'published'}
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?admin:key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='events'?[selected]:key==='event_documents'?docs:
     key==='responsible_assignments'?(testReturns&&scope==='responsible_lead'?[{event_id:event,workplace_id:workplace}]:[]):key==='shifts'?[{event_id:event,workplace_id:workplace,scheduled_start:'2026-01-01T00:00:00Z',scheduled_end:'2099-01-01T00:00:00Z',work_sessions:[]}]:
     key==='workplaces'?[{id:workplace,event_id:event,name:'Fixture assigned workplace',is_active:true}]:
     key==='inventory_items'?[{id:material,event_id:event,workplace_id:workplace,name:'Fixture available material',category:'other',item_kind:testMaterialLabels?'asset':'consumable',total_quantity:testMaterialLabels?5:3,available_quantity:3,issued_quantity:0,damaged_quantity:testMaterialLabels?1:0,missing_quantity:testMaterialLabels?1:0}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
    if(key==='events')headers['content-range']='0-0/1'
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    return r.fulfill({json,headers})
   })
   const page=await context.newPage()
   const listRetry=page.locator('[data-event-document-read-failure]').getByRole('link',{name:retryLabel,exact:true})
   const linkRetry=page.locator('[data-event-document-link-failure]').getByRole('link',{name:retryLabel,exact:true})
   const held=page.locator('article').filter({has:page.getByRole('heading',{name:'Fixture held document',exact:true})})
   const ready=page.locator('article').filter({has:page.getByRole('heading',{name:'Fixture ready document',exact:true})})
   const step=endpoint=>page.waitForRequest(r=>{
    const loc=new URL(r.url())
    return loc.pathname.endsWith(endpoint)&&(endpoint!=='/event_documents'||loc.searchParams.get('workplace_id')==='in.('+workplace+')')
   })
   const click=control=>mobile?control.tap():control.click()
   await evidence?.start(page)
   await page.clock.install()
   const list=step('/event_documents')
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await list
   if(testReturns){
    const [decision,reason,save,shortReason,reload]=reviews[locale]
    const section=page.locator('#inventory-'+workplace)
    const review=section.locator('article').filter({has:page.getByRole('heading',{name:'Fixture return cable',exact:true})})
    await section.getByText('Fixture available material',{exact:true}).first().waitFor()
    if(scope==='staff'||scope==='responsible_unassigned'){
     assert.equal(await review.count(),0)
     assert.equal(reviewReads,0)
    }else{
     await review.getByRole('combobox',{name:decision,exact:true}).selectOption('rejected')
     const note=review.locator('input[name="note"]')
     assert.ok(await note.evaluate(input=>document.getElementById(input.getAttribute('aria-describedby'))?.textContent?.trim()))
     const button=review.getByRole('button',{name:save,exact:true})
     await note.fill('No')
     await click(button)
     await review.getByText(shortReason,{exact:true}).waitFor()
     assert.equal(assetWrites.length,0)
     await note.fill('Fixture reason')
     await click(button)
     await review.getByText(inventoryWriteUnconfirmedCopy[locale],{exact:true}).waitFor()
     await review.getByRole('button',{name:reload,exact:true}).waitFor()
     assert.equal(await note.inputValue(),'Fixture reason')
     assert.equal(await button.isEnabled(),false)
     assert.equal(assetWrites.length,1)
    }
    assert.equal(page.url(),target)
    await evidence?.finish(page)
    console.log('PASS inventory return review, role and unknown write',scope,locale,mobile?'mobile':'desktop')
    continue
   }
   if(testMaterialLabels){
    const materialScope=page.locator('#inventory-'+workplace)
    const fields=materialFieldCopy[locale]
    const open=async form=>{
     const collapsedAncestors=form.locator('xpath=ancestor::details[not(@open)]')
     while(await collapsedAncestors.count()){
      await click(collapsedAncestors.first().locator('xpath=./summary'))
     }
    }
    const check=async (form,names)=>{
     await form.waitFor()
     for(const [name,key,type='textbox'] of names){
      const field=form.locator('[name="'+name+'"]')
      const [label,help]=fields[key]
      await form.getByRole(type,{name:label,exact:true}).waitFor()
      const id=await field.getAttribute('aria-describedby')
      assert.ok(id)
      assert.equal(await form.locator('[id="'+id+'"]').textContent(),help)
     }
    }
    const formWith=(selector)=>materialScope.locator('form').filter({has:page.locator(selector)})
    const create=formWith('input[name="name"]')
    const asset=formWith('input[name="asset_code"]')
    const repair=formWith('input[name="condition"][value="damaged"]')
    const found=formWith('input[name="condition"][value="missing"]')
    const restock=formWith('input[name="item_id"]').filter({has:page.locator('input[name="quantity"]')})
     .filter({hasNot:page.locator('[name="condition"],[name="phase"]')})
    const openIssue=formWith('input[name="phase"][value="opening"]')
    const closeIssue=formWith('input[name="phase"][value="closing"]')
    await materialScope.getByText('Fixture available material',{exact:true}).first().waitFor()
    const note=formWith('textarea[name="content"]').filter({has:page.locator('select[name="workplace_id"]')})
    if(admin){
     await open(note)
     for(const [index,name] of ['workplace_id','title','content'].entries()){
      const field=note.getByLabel(inventoryTextCopy[locale][index],{exact:true})
      assert.equal(await field.getAttribute('name'),name)
      assert.ok(await field.evaluate(input=>document.getElementById(input.getAttribute('aria-describedby'))?.textContent?.trim()))
     }
     await note.locator('select[name="workplace_id"]').selectOption(workplace)
     assert.equal(await note.locator('select[name="workplace_id"]').inputValue(),workplace)
     await open(create)
     await check(create,[['name','name'],['category','category'],['item_kind','kind','combobox'],['quantity','quantity','spinbutton']])
     assert.equal(await create.locator('[name="name"]').getAttribute('required'),'')
     await open(asset)
     await check(asset,[['item_kind','kind','combobox'],['asset_code','assetCode'],['barcode','barcode'],['serial_number','serial']])
     for(const [form,note] of [[restock,'note'],[repair,'note'],[found,'recovery']]){
      await check(form,[['quantity','quantity','spinbutton'],['notes',note]])
     }
     assert.equal(await repair.locator('[name="quantity"]').getAttribute('max'),'1')
     assert.equal(await found.locator('[name="quantity"]').getAttribute('max'),'1')
     const [saveAsset,savedAsset,reloadInventory]=assetNames[locale]
     const draft=asset.locator('[name="asset_code"]')
     const save=asset.getByRole('button',{name:saveAsset,exact:true})
     assetReceipt=true
     await draft.fill('FIX-CONFIRMED')
     assetAccess=false
     await click(save)
     await asset.getByText(inventoryAccessUnavailableCopy[locale],{exact:true}).waitFor()
     assert.equal(await draft.inputValue(),'FIX-CONFIRMED')
     assert.equal(await save.isEnabled(),true)
     assert.equal(assetWrites.length,0)
     assert.equal(page.url(),target)
     assetAccess=true
     await click(save)
     await asset.getByText(savedAsset,{exact:true}).waitFor()
     assert.equal(await draft.inputValue(),'FIX-CONFIRMED')
     assert.equal(assetWrites.length,1)
     assetReceipt=false
     await draft.fill('FIX-PENDING')
     await click(save)
     await asset.getByText(inventoryWriteUnconfirmedCopy[locale],{exact:true}).waitFor()
     assert.equal(await draft.inputValue(),'FIX-PENDING')
     assert.equal(await save.isEnabled(),false)
     assert.equal(page.url(),target)
     const navigation=page.waitForNavigation()
     await click(asset.getByRole('button',{name:reloadInventory,exact:true}))
     await navigation
     assert.equal(page.url(),target)
     assert.deepEqual(assetWrites.map(x=>x.p_asset_code),['FIX-CONFIRMED','FIX-PENDING'])

    }else{
     for(const form of [create,asset,restock,repair,found,note])assert.equal(await form.count(),0)
    }
    if(role==='responsible_lead'){
     for(const form of [openIssue,closeIssue]){
      await open(form)
      await check(form,[['condition','condition','combobox'],['quantity','quantity','spinbutton'],['notes','note']])
      assert.equal(await form.locator('[name="quantity"]').getAttribute('max'),'3')
     }
    }else for(const form of [openIssue,closeIssue])assert.equal(await form.count(),0)
    assert.equal(writes,0)
    assert.equal(page.url(),target)
    await evidence?.finish(page)
    console.log('PASS material form labels, scope and unchanged limits',role,locale,mobile?'mobile':'desktop')
    continue
   }
   await page.clock.fastForward(6500)
   await listRetry.waitFor()
   await page.getByText('Fixture available material',{exact:true}).waitFor()
   assert.deepEqual(opened,[])
   if(probeMaterialLabels){
    const materialScope=page.locator('#inventory-'+workplace)
    const creation=materialScope.locator('form').filter({has:page.locator('input[name="name"]')})
    const restock=materialScope.locator('form').filter({has:page.locator('input[name="item_id"]')}).filter({has:page.locator('input[name="quantity"]')})
    if(admin){
     assert.equal(await creation.count(),1)
     for(const name of ['name','category','item_kind','quantity']){
      const field=creation.locator('[name="'+name+'"]')
      assert.equal(await field.count(),1)
      assert.equal(await field.evaluate(x=>x.labels.length),0)
      assert.equal(await field.getAttribute('aria-describedby'),null)
     }
     assert.equal(await restock.count(),1)
     assert.equal(await restock.locator('[name="quantity"]').evaluate(x=>x.labels.length),0)
    }else{
     assert.equal(await creation.count(),0)
     assert.equal(await restock.count(),0)
    }
    assert.equal(writes,0)
    console.log('Material form baseline',role,locale,mobile?'mobile':'desktop')
    continue
   }
   phase='malformed-list'
   const malformed=step('/event_documents')
   await click(listRetry)
   await malformed
   await listRetry.waitFor()
   await page.getByText('Fixture available material',{exact:true}).waitFor()
   assert.deepEqual(opened,[])
   phase='held-link'
   const sign=step('/held.pdf')
   const healthy=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/ready.pdf'))
   await click(listRetry)
   await sign
   await healthy
   await page.clock.fastForward(4600)
   await linkRetry.waitFor()
   await page.getByText('Fixture available material',{exact:true}).waitFor()
   await held.getByText(heldCopy,{exact:true}).waitFor()
   await ready.locator('a[target="_blank"]').waitFor()
   assert.equal(await held.locator('a[target="_blank"]').count(),0)
   assert.equal(page.url(),target)
   phase='available'
   await click(linkRetry)
   await held.locator('a[target="_blank"]').waitFor()
   assert.match(await held.locator('a[target="_blank"]').getAttribute('href'),/^http:\/\/127\.0\.0\.1:54321\/storage\/v1\/object\/sign\/work-media\/fixture-event\/held\.pdf\?token=loopback-fixture$/)
   assert.equal(await linkRetry.count(),0)
   assert.equal(page.url(),target)
   phase='unavailable'
   await page.reload({waitUntil:'domcontentloaded'})
   await ready.locator('a[target="_blank"]').waitFor()
   assert.equal(await held.locator('a[target="_blank"]').count(),0)
   await linkRetry.waitFor({timeout:3000})
   await held.getByText(heldCopy,{exact:true}).waitFor()
   phase='available'
   await click(linkRetry)
   await held.locator('a[target="_blank"]').waitFor()
   assert.equal(page.url(),target)
   phase='denied'
   await page.reload({waitUntil:'domcontentloaded'})
   await ready.locator('a[target="_blank"]').waitFor()
   assert.equal(await held.locator('a[target="_blank"]').count(),0)
   assert.equal(await held.getByText(heldCopy,{exact:true}).count(),0,'storage denial is not a timeout')
   assert.equal(await linkRetry.count(),0)
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log('PASS document list, isolated link timeout, same-route retry and unchanged restriction',admin?'admin':'staff',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
