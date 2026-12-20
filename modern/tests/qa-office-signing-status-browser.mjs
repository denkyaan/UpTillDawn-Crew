import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

import {decode,encode as encodeWire} from '../../lib/migration/wire.ts'

const port=55429, origin='http://127.0.0.1:'+port, database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const evidence=builtBrowserChunkEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,origin,
 fixture:'agreement-signing-status',tracked:['components/administration/signing-status-check.tsx',
 'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx']})

const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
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
const bookingDeadlineOnly=process.env.UPT_AGREEMENT_BOOKING_DEADLINE_ONLY==='1'
const providerCheckOnly=process.env.UPT_AGREEMENT_PROVIDER_CHECK_ONLY==='1'
const providerCopy={
 nl:['De server is bereikbaar, maar het certificaat kon niet worden gecontroleerd.','Ondertekening niet beschikbaar: het certificaat is nog niet klaar.','Ondertekeningsserver bereikbaar','Ondertekenstatus opnieuw controleren'],
 fr:['Le serveur répond, mais le certificat n’a pas pu être vérifié.','Signature indisponible : le certificat n’est pas encore prêt.','Serveur de signature disponible','Vérifier à nouveau le statut de signature'],
 en:['The server responded, but the certificate could not be verified.','Signing is unavailable: the certificate is not ready.','Signing server reachable','Check signing readiness again'],
 de:['Der Server antwortet, aber das Zertifikat konnte nicht geprüft werden.','Signieren ist nicht verfügbar: Das Zertifikat ist noch nicht bereit.','Signaturserver erreichbar','Signaturstatus erneut prüfen'],
}
const retryLabels={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'}
const copies={
 nl:['Status vernieuwen','Status tijdelijk niet beschikbaar. Probeer opnieuw.','Status bij ondertekeningsdienst: Ondertekend.','Het dossier is niet gewijzigd.'],
 fr:['Actualiser le statut','Statut temporairement indisponible. Réessayez.','Statut chez le service de signature: Signé.','Le dossier n’a pas été modifié.'],
 en:['Refresh status','Status temporarily unavailable. Try again.','Signing provider status: Signed.','The record was not changed.'],
 de:['Status aktualisieren','Status vorübergehend nicht verfügbar. Bitte erneut versuchen.','Status beim Signaturdienst: Unterzeichnet.','Der Datensatz wurde nicht geändert.'],
}
const draftCopies={
 nl:['Concept boekingsafspraak','Nog niet ingevuld','De ondertekenhistoriek is onvolledig','Nieuwe conceptversie vastleggen','Voorbereid','Voorbereiden'],
 fr:['Projet d’accord de réservation','Non renseigné','L’historique des signatures est incomplet','Enregistrer une version du projet','Préparé','Préparer'],
 en:['Booking agreement draft','Not provided','The signing history is incomplete','Save new draft version','Prepared','Prepare'],
 de:['Entwurf der Buchungsvereinbarung','Nicht angegeben','Der Signaturverlauf ist unvollständig','Neue Entwurfsversion speichern','Vorbereitet','Vorbereiten'],
}
const bookingId='2398592a-cb8d-4c43-b2b7-bb070754d5cf',versionId='39b5abdd-744e-44cf-afb5-027a14cabf7e'
const path=origin+'/portals/administration/modules/artists/'+bookingId+'/agreement'
const signingAction='app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#refreshSigning'
const prepareAction=signingAction.replace('#refreshSigning','#prepareSignature')
const preparationCopies={
 nl:['Wijziging niet bevestigd.','Contractversies herladen'],
 fr:['Modification non confirmée.','Recharger les versions du contrat'],
 en:['Change not confirmed.','Reload agreement versions'],
 de:['Änderung nicht bestätigt.','Vertragsversionen neu laden'],
}
const preparationId='faf03940-debf-475a-bf10-8c3bc76929a9', brokenId='543e7bbf-b86e-4167-9e4c-f956a799c1ce', agencyId='d5edce64-7525-4afe-b2a6-66eea3ab2dda'
const stamp='2028-07-14T20:00:00Z'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,[refresh,unavailable,status,notChanged]] of Object.entries(copies))for(const mobile of [false,true]){
  const ctx=await browser.newContext({locale,serviceWorkers:'block',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let reads=0,writes=0,broken=!providerCheckOnly,holdBooking=bookingDeadlineOnly,held=0,providerChecks=0,preparations=0,preparationObserved=false
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     const {id}=r.request().postDataJSON()
     if(id!=='signing-connection')return r.fulfill({json:{value:[]}})
     providerChecks++
     const reason=providerCheckOnly&&providerChecks<=2
      ?providerChecks===1?'certificate_unverified':'certificate_missing'
      :'ready'
     return r.fulfill({json:{value:{configured:true,healthy:true,certificateReady:reason==='ready',reason}}})
    }
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&method==='POST'){
     const action=r.request().headers()['x-uptilldawn-action-hint']
     const raw=await new Response(r.request().postDataBuffer(),{headers:{'content-type':r.request().headers()['content-type']}}).formData()
     assert.equal(raw.get('_id'),action)
     const [form]=decode(JSON.parse(raw.get('_args')),raw)
     if(action===prepareAction){
      preparations++
      assert.equal(form.get('id'),bookingId)
      assert.equal(form.get('version_id'),versionId)
      assert.equal(form.get('recipient_email'),'artist@example.invalid')
      return r.fulfill({status:503,json:{code:'signature_preparation_unavailable'}})
     }
     assert.equal(action,signingAction)
     assert.deepEqual(Object.fromEntries(form),{booking_id:bookingId,version_id:versionId,version:'1'})
     if(++reads===1)return // Synthetic provider status request whose transport never replies.
     return r.fulfill({json:{refresh:false,value:encodeWire({bookingId,versionId:reads===2?actorId:versionId,version:1,
      state:'sent',remoteState:'completed',requiresReconciliation:true},new FormData())}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    if(method!=='GET'&&!loc.pathname.includes('/rpc/'))writes++
    if(holdBooking&&key==='admin_artist_bookings'&&loc.searchParams.get('select')?.includes('agreement_payment_terms')){held++;return}
    if(preparations>0&&key==='admin_artist_agreement_signature_requests')preparationObserved=true
    if(!broken&&key==='admin_artist_agreement_signature_requests')return r.fulfill({status:503,headers,json:{message:'fixture unavailable'}})
    let json=key==='upt_current_session_context'?[profile]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'?false:key==='upt_can_manage_administration'?true:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='events'?[{id:eventId,name:'Synthetic event',start_at:stamp}]:
     key==='admin_artist_bookings'?[{id:bookingId,artist_name:'Synthetic artist',status:'negotiating',event_id:eventId,agency_contact_id:agencyId,performance_at:broken?'invalid':stamp,
      currency:broken?'BAD!':'EUR',fee_amount:300,rider_notes:'Fixture rider',agreement_payment_terms:'30 days',
      agreement_cancellation_terms:'Fixture cancellation',agreement_liability_terms:'Fixture liability',agreement_governing_law:'BE'}]:
     key==='admin_counterparties'?[{id:agencyId,name:'Fixture agency',email:'artist@example.invalid'}]:
     key==='admin_artist_agreement_versions'?[{id:versionId,version_number:1,created_at:broken?'invalid':stamp,approved_at:stamp,snapshot:{fixture:true}}]:
     key==='admin_artist_agreement_signature_requests'?[{id:preparationId,agreement_version_id:versionId,recipient_email:'artist@example.invalid',status:'prepared',created_at:stamp},
      {id:brokenId,agreement_version_id:versionId,recipient_email:'unconfirmed@example.invalid',status:'unknown',created_at:stamp}]:
     key==='administration_contract_signing_requests'?[{document_id:versionId,document_version:1,status:'sent',envelope_id:'fixture-envelope',signed_pdf_path:null}]:[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json))json=json[0]??null
    if(Array.isArray(json)&&(r.request().headers().prefer||'').includes('count=exact'))
     return r.fulfill({json,headers:{...headers,'content-range':(json.length?`0-${json.length-1}`:'*')+'/'+json.length,
      'access-control-expose-headers':'Content-Range'}})
    return r.fulfill({json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   await evidence?.start(page)
   await page.goto(path,{waitUntil:'domcontentloaded'})
   const [heading,missing,history,newDraft,prepared,prepare]=draftCopies[locale]
   if(providerCheckOnly){
    const indicator=page.locator('[data-signing-connection-status]')
    const [notVerified,missingCertificate,ready,check]=providerCopy[locale]
    for(const text of [notVerified,missingCertificate]){
     await indicator.filter({hasText:text}).waitFor()
     await page.getByRole('heading',{name:heading,exact:true}).waitFor()
     await page.getByRole('button',{name:newDraft,exact:true}).waitFor()
     assert.equal(page.url(),path)
     assert.equal(reads,0,'Readiness checks never refresh a saved signature')
     const retry=page.getByRole('link',{name:check,exact:true})
     assert.equal(new URL(await retry.getAttribute('href'),origin).href,path)
     await Promise.all([page.waitForNavigation(),retry.click()])
    }
    await indicator.filter({hasText:ready}).waitFor()
    assert.equal(await page.getByRole('link',{name:check,exact:true}).count(),0)
    assert.equal(providerChecks,3,'Every explicit retry performs one scoped readiness read')
    assert.equal(page.url(),path)
    assert.equal(reads,0)
    assert.equal(writes,0)
    await evidence?.finish(page)
    console.log('PASS signing readiness distinguishes unverified and missing certificate, then retries safely',locale,mobile?'mobile':'desktop')
    continue
   }
   if(bookingDeadlineOnly){
    const retry=page.getByRole('alert').getByRole('link',{name:retryLabels[locale],exact:true})
    await retry.waitFor()
    assert.equal(page.url(),path)
    assert.equal(held,1)
    assert.equal(await page.getByRole('heading',{name:heading,exact:true}).count(),0)
    await evidence?.finish(page)
    holdBooking=false
    broken=false
    await evidence?.start(page)
    await retry.click()
    await page.getByRole('heading',{name:heading,exact:true}).waitFor()
    await page.getByRole('button',{name:newDraft,exact:true}).waitFor()
    assert.equal(page.url(),path)
    assert.equal(writes,0)
    assert.equal(reads,0)
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,heldBookingReleased:true,samePortal:true,savedLedgerUnchanged:true}))
    continue
   }
   await page.getByRole('heading',{name:heading,exact:true}).waitFor()
   await page.getByText(missing,{exact:true}).first().waitFor()
   await page.getByRole('status').filter({hasText:history}).waitFor()
   await page.locator('li').filter({hasText:'artist@example.invalid'}).filter({hasText:prepared}).waitFor()
   assert.equal(await page.getByText('unconfirmed@example.invalid',{exact:false}).count(),0)
   assert.equal(await page.getByRole('button',{name:newDraft,exact:true}).count(),0)
   const button=page.getByRole('button',{name:refresh,exact:true})
   await page.clock.install()
   const first=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/migration/actions')
   await Promise.all([first,button.click()])
   await page.clock.fastForward(10_000)
   await page.getByRole('alert').filter({hasText:unavailable}).waitFor({timeout:3000})
   assert.equal(reads,1,'a stalled observation is never retried automatically')
   assert.equal(await page.getByText(status,{exact:false}).count(),0)
   await Promise.all([
    page.waitForResponse(response=>new URL(response.url()).pathname==='/api/migration/actions'),
    button.click(),
   ])
   await page.getByRole('alert').filter({hasText:unavailable}).waitFor()
   assert.equal(await page.getByText(status,{exact:false}).count(),0)
   await button.click()
   await page.getByRole('status').filter({hasText:status}).waitFor()
   await page.getByRole('status').filter({hasText:notChanged}).waitFor()
   const stored=page.locator('[data-signing-ledger-state]')
   await stored.waitFor()
   assert.equal(await stored.getAttribute('data-signing-ledger-state'),'sent')
   assert.equal(reads,3)
   assert.equal(page.url(),path)
   broken=false
   await page.reload({waitUntil:'domcontentloaded'})
   await page.getByRole('heading',{name:heading,exact:true}).waitFor()
   await page.getByRole('status').filter({hasText:history}).waitFor()
   await page.getByRole('button',{name:newDraft,exact:true}).waitFor()
   await page.getByRole('button',{name:prepare,exact:true}).waitFor()
   const recipient=page.locator('input[name=recipient_email]')
   assert.equal(await recipient.inputValue(),'artist@example.invalid')
   assert.equal(await recipient.getAttribute('readonly'),'')
   assert.equal(await stored.getAttribute('data-signing-ledger-state'),'sent')
   assert.equal(page.url(),path)
   const [signatureAlert,reloadLabel]=preparationCopies[locale]
   const prepareButton=page.getByRole('button',{name:prepare,exact:true})
   await prepareButton.click()
   await page.getByRole('alert').filter({hasText:signatureAlert}).waitFor()
   assert.equal(await prepareButton.isDisabled(),true)
   assert.equal(preparations,1)
   assert.equal(preparationObserved,false)
   const reload=prepareButton.locator('xpath=ancestor::form').getByRole('link',{name:reloadLabel,exact:true})
   await Promise.all([
    page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/admin_artist_agreement_signature_requests')),
    reload.click(),
   ])
   await page.getByRole('heading',{name:heading,exact:true}).waitFor()
   assert.equal(preparationObserved,true)
   assert.equal(page.url(),path)
   assert.equal(preparations,1)
   assert.equal(writes,0)
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,providerRead:true,wrongVersionIgnored:true,invalidDraftDataHandled:true,temporaryHistoryFailureIsolated:true,samePortal:true,savedLedgerUnchanged:true,unknownPreparationNotReplayed:true}))
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
