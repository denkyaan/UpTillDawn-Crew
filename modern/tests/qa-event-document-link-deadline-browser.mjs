import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const port=55422,site='http://127.0.0.1:'+port,db='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,db,'DISPOSABLE_CI_DATABASE_REQUIRED')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const evidence=process.env.UPT_LOCAL_ROUTE_SOURCE_MAP==='1'?builtBrowserChunkEvidence({
 root:resolve(import.meta.dirname,'../..'),dist,origin:site,fixture:'event-document-link-deadline',
 tracked:['components/crew/event-documents-panel.tsx'],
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
const docs=['held','ready'].map(filename=>({id:'doc-'+filename,title:'Fixture '+filename+' document',event_id:event,workplace_id:null,audience:'employee',
 offline_critical:false,kind:'briefing',storage_path:'fixture-event/'+filename+'.pdf',file_name:filename+'.pdf',file_size_bytes:3000,is_active:true}))
const translations={
 nl:['Opnieuw proberen','Bestandslink tijdelijk niet beschikbaar'],
 en:['Try again','File link temporarily unavailable'],
 fr:['Réessayer','Lien temporairement indisponible'],
 de:['Erneut versuchen','Dateilink vorübergehend nicht verfügbar'],
}
const documentFields={
 nl:['Zichtbaarheid','Documenttype','Wie mag dit lezen?','Documentnaam','Omschrijving (optioneel)','Bestand','Kies een PDF, Office-bestand, tekstbestand, CSV of afbeelding.'],
 en:['Visibility','Document type','Who can read this?','Document name','Description (optional)','File','Choose a PDF, Office document, text file, CSV or image.'],
 fr:['Visibilité','Type de document','Qui peut lire ce document ?','Nom du document','Description (facultative)','Fichier','Choisissez un PDF, un fichier Office, texte ou CSV, ou une image.'],
 de:['Sichtbarkeit','Dokumenttyp','Wer darf das lesen?','Dokumentname','Beschreibung (optional)','Datei','Wähle eine PDF-, Office-, Text- oder CSV-Datei oder ein Bild.'],
}

let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[retryLabel,heldCopy]] of Object.entries(translations))for(const mobile of [false,true])for(const admin of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const target=site+(admin?'/admin/management/documents':'/portals/administration/modules/documents')+'?event='+event
   const role=admin?'admin':'staff'
   const profile={id:uid,role,effective_role:role,approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
   await context.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:site},{name:'uptilldawn-language',value:locale,url:site},{name:'uptilldawn-language-source',value:'account',url:site}])
   await context.routeWebSocket('**/*',ws=>ws.close())
   let phase='held-list',writes=0
   const opened=[]
   await context.route('**/*',async r=>{
    const loc=new URL(r.request().url()),method=r.request().method(),key=loc.pathname.split('/').at(-1)
    if(loc.origin===site&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===site&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     assert.equal(r.request().postDataJSON().id,'external-services')
     return r.fulfill({json:{value:[]}})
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
    if(key==='event_documents'){
     if(loc.searchParams.get('event_id')!=='eq.'+event)return r.fulfill({json:[],headers})
     if(phase==='held-list')return
     if(phase==='invalid-list')return r.fulfill({json:{},headers})
     if(phase==='invalid-rows')return r.fulfill({json:[...docs,null],headers})
     if(phase==='invalid-title')return r.fulfill({json:[{...docs[0],title:{unexpected:true}},docs[1]],headers})
    }
    const selected={id:event,name:'Controlled event'}
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?admin:key==='upt_can_manage_administration'?true:key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='events'?[selected]:key==='event_documents'?docs:key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:[]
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
    return loc.pathname.endsWith(endpoint)&&(endpoint!=='/event_documents'||loc.searchParams.get('event_id')==='eq.'+event)
   })
   const click=control=>mobile?control.tap():control.click()
   await evidence?.start(page)
   await page.clock.install()
   const list=step('/event_documents')
   await page.goto(target,{waitUntil:'domcontentloaded'})
   await list
   await page.clock.fastForward(6500)
   await listRetry.waitFor()
   assert.deepEqual(opened,[])
   phase='invalid-list'
   await click(listRetry)
   await listRetry.waitFor()
   assert.deepEqual(opened,[])
   for(const malformed of ['invalid-rows','invalid-title']){
    phase=malformed
    const request=step('/event_documents')
    await click(listRetry)
    await request
    await listRetry.waitFor()
    assert.deepEqual(opened,[])
   }
   phase='held-link'
   const sign=step('/held.pdf')
   const healthy=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/ready.pdf'))
   await click(listRetry)
   await sign
   await healthy
   await page.clock.fastForward(4600)
   await linkRetry.waitFor()
   await held.getByText(heldCopy,{exact:true}).waitFor()
   await ready.locator('a[target="_blank"]').waitFor()
   const upload=page.locator('details').filter({has:page.locator('input[name="document"]')})
   if(admin){
    await click(upload.locator('summary'))
    const expected=documentFields[locale]
    for(const [index,name] of ['workplace_id','kind','audience','title','description','document'].entries()){
     const field=upload.getByLabel(expected[index],{exact:true})
     assert.equal(await field.getAttribute('name'),name)
     const help=await field.evaluate(input=>document.getElementById(input.getAttribute('aria-describedby'))?.textContent?.trim())
     assert.ok(help,locale+' '+name)
     if(name==='document')assert.equal(help,expected[6])
    }
    assert.equal(await upload.locator('select[name="kind"]').inputValue(),'safety')
    assert.equal(await upload.locator('select[name="audience"]').inputValue(),'employee')
    await upload.getByLabel(expected[3],{exact:true}).fill('Briefing fixture')
    assert.equal(await upload.getByLabel(expected[3],{exact:true}).inputValue(),'Briefing fixture')
    assert.equal(await upload.getByLabel(expected[5],{exact:true}).getAttribute('required'),'')
   }else assert.equal(await upload.count(),0,'read-only Administration cannot upload')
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
   await linkRetry.waitFor()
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
   console.log('PASS document list, isolated link timeout, same-route retry and unchanged restriction',admin?'admin':'administration',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
