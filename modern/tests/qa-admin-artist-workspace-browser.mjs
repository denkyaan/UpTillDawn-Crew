import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright'
import {decode} from '../../lib/migration/wire.ts'
import {observedBrowserBundleEvidence} from '../tooling/chromium-source-evidence.mjs'

const approvalOnly=process.env.UPT_AGREEMENT_APPROVAL_RECOVERY_ONLY==='1'
const signatureOnly=process.env.UPT_AGREEMENT_SIGNATURE_RECOVERY_ONLY==='1'
const termsOnly=process.env.UPT_AGREEMENT_TERMS_RECOVERY_ONLY==='1'
const termsCopy={
 nl:['Voorwaarden opslaan','Opslaan niet bevestigd. Controleer de opgeslagen voorwaarden voordat je opnieuw opslaat.','Voorwaarden herladen'],
 fr:['Enregistrer les conditions','Enregistrement non confirmé. Vérifiez les conditions enregistrées avant de réessayer.','Recharger les conditions'],
 en:['Save conditions','Save not confirmed. Check the saved conditions before trying again.','Reload conditions'],
 de:['Bedingungen speichern','Speichern nicht bestätigt. Prüfe die gespeicherten Bedingungen vor einem neuen Versuch.','Bedingungen neu laden'],
}
const enteredTerms='Synthetic verified payment terms'
const draftOnly=approvalOnly||signatureOnly||termsOnly||process.env.UPT_AGREEMENT_DRAFT_RECOVERY_ONLY==='1'
const stalledAgreementTransport=draftOnly&&process.env.UPT_AGREEMENT_STALLED_TRANSPORT==='1'
const approvalCopy={
 nl:['Intern goedkeuren','Goedkeuring niet bevestigd. Herlaad de contractversies om de status te controleren.','Intern goedgekeurd'],
 fr:['Approuver en interne','Approbation non confirmée. Rechargez les versions du contrat pour vérifier le statut.','Approuvé en interne'],
 en:['Approve internally','Approval not confirmed. Reload the agreement versions to check the status.','Internally approved'],
 de:['Intern genehmigen','Freigabe nicht bestätigt. Lade die Vertragsversionen neu, um den Status zu prüfen.','Intern genehmigt'],
}
const draftCopy={
 nl:['Nieuwe conceptversie vastleggen','Opslaan niet bevestigd. Controleer eerst of de conceptversie in de lijst staat.','Contractversies herladen'],
 fr:['Enregistrer une version du projet','Enregistrement non confirmé. Vérifiez d’abord si le projet figure dans la liste.','Recharger les versions du contrat'],
 en:['Save new draft version','Save not confirmed. First check whether the draft version appears in the list.','Reload agreement versions'],
 de:['Neue Entwurfsversion speichern','Speichern nicht bestätigt. Prüfe zuerst, ob der Entwurf in der Liste steht.','Vertragsversionen neu laden'],
}
const signatureCopy={
 nl:['Voorbereiden','Voorbereiding annuleren','Wijziging niet bevestigd. Herlaad de contractversies om de ondertekenvoorbereiding te controleren.','Geannuleerd'],
 fr:['Préparer','Annuler la préparation','Modification non confirmée. Rechargez les versions du contrat pour vérifier la préparation de la signature.','Annulé'],
 en:['Prepare','Cancel preparation','Change not confirmed. Reload the agreement versions to check signing preparation.','Cancelled'],
 de:['Vorbereiten','Vorbereitung stornieren','Änderung nicht bestätigt. Lade die Vertragsversionen neu, um die Signaturvorbereitung zu prüfen.','Storniert'],
}
const signingOnly=process.env.UPT_SIGNING_RECOVERY_ONLY==='1'
const signingCopy={
 nl:['De ondertekenstatus kon niet worden gecontroleerd. Er is niets verzonden.','Opnieuw proberen','Verzending is nog geblokkeerd.'],
 fr:['Impossible de vérifier le statut de signature. Rien n’a été envoyé.','Réessayer','L’envoi reste bloqué.'],
 en:['Could not check the signing status. Nothing was sent.','Try again','Sending is still blocked.'],
 de:['Der Signaturstatus konnte nicht geprüft werden. Es wurde nichts gesendet.','Erneut versuchen','Der Versand bleibt gesperrt.'],
}
const notesBefore=process.env.UPT_BOOKING_NOTES_BEFORE==='1'
const noteAuditOnly=process.env.UPT_BOOKING_NOTE_AUDIT_ONLY==='1'
const notesOnly=notesBefore||noteAuditOnly||process.env.UPT_BOOKING_NOTES_ONLY==='1'
const noteHistoryUnavailable={
 nl:'Recente wijzigingen konden niet worden geladen.',
 fr:'Impossible de charger les modifications récentes.',
 en:'Recent changes could not be loaded.',
 de:'Die letzten Änderungen konnten nicht geladen werden.',
}
const noteCopy={
 nl:['Nieuwe interne notities','Bevestigen en opslaan','Notities opgeslagen.','Opnieuw laden','maar de boeking kon niet opnieuw worden geladen','Opslaan niet bevestigd'],
 en:['New internal notes','Confirm and save','Notes saved.','Reload','but the booking could not be reloaded','Saving was not confirmed'],
 fr:['Nouvelles notes internes','Confirmer et enregistrer','Notes enregistrées.','Recharger','mais la réservation n’a pas pu être rechargée','Enregistrement non confirmé'],
 de:['Neue interne Notizen','Bestätigen und speichern','Notizen gespeichert.','Neu laden','aber die Buchung konnte nicht erneut geladen werden','Speichern nicht bestätigt'],
}
const malformedRegisterBefore=process.env.UPT_ARTIST_MALFORMED_REGISTER_BEFORE==='1'
const registerOnly=process.env.UPT_ARTIST_REGISTER_ONLY==='1'
const registerBefore=process.env.UPT_ARTIST_REGISTER_BEFORE==='1'
const registerWords={
 nl:['Volgende','Vorige','Opnieuw proberen'],
 fr:['Suivant','Précédent','Réessayer'],
 en:['Next','Previous','Try again'],
 de:['Weiter','Zurück','Erneut versuchen'],
}
const bookingReadOnly=process.env.UPT_ARTIST_BOOKING_READ_ONLY==='1'
const bookingReadCopy={
 nl:['Administratie tijdelijk niet beschikbaar','Opnieuw proberen'],
 fr:['Administration temporairement indisponible','Réessayer'],
 en:['Administration temporarily unavailable','Try again'],
 de:['Verwaltung vorübergehend nicht verfügbar','Erneut versuchen'],
}
const contactOptionsOnly=process.env.UPT_ARTIST_CONTACT_OPTIONS_ONLY==='1'
const contactOptionsCopy={
 nl:'De evenement- of contactgegevens konden niet worden geladen.',
 fr:'Impossible de charger les données de l’événement ou du contact.',
 en:'Event or contact details could not be loaded.',
 de:'Veranstaltungs- oder Kontaktdaten konnten nicht geladen werden.',
}
const optionsOnly=process.env.UPT_ARTIST_OPTIONS_ONLY==='1'
const optionsCopy={
 nl:['De agentschappen konden niet worden geladen. Herlaad om boekingsgegevens te wijzigen.','De boekingsgegevens konden niet worden geladen.','Opnieuw proberen'],
 fr:['Impossible de charger les agences. Rechargez pour modifier la réservation.','Impossible de charger les données de réservation.','Réessayer'],
 en:['Agencies could not be loaded. Reload to edit the booking details.','Booking details could not be loaded.','Try again'],
 de:['Die Agenturen konnten nicht geladen werden. Lade die Seite neu, um die Buchung zu bearbeiten.','Die Buchungsdaten konnten nicht geladen werden.','Erneut versuchen'],
}
const malformedHistoryBefore=process.env.UPT_MALFORMED_BOOKING_HISTORY_BEFORE==='1'
const historyOnly=malformedHistoryBefore||process.env.UPT_ARTIST_HISTORY_ONLY==='1'
const reminderOnly=process.env.UPT_ARTIST_REMINDER_RECEIPT_ONLY==='1'
const reminderAction='app/(app)/portals/administration/modules/artists/[id]/page.tsx#recordCommunication'
const reminderWarning={
 nl:'De opvolging staat in de historiek. Controleer de bestaande herinnering voordat je die aanpast. Registreer deze opvolging niet opnieuw.',
 fr:'Le suivi figure dans l’historique. Vérifiez le rappel existant avant de le modifier. Ne réenregistrez pas ce suivi.',
 en:'The follow-up is in the history. Check the existing reminder before changing it. Do not record this follow-up again.',
 de:'Die Nachverfolgung steht im Verlauf. Prüfe die vorhandene Erinnerung vor einer Änderung. Erfasse diese Nachverfolgung nicht erneut.',
}
const historyCopy={
 nl:['Communicatiegeschiedenis kon niet worden geladen.','Geschiedenis opnieuw laden','Oudere berichten','Nieuwere berichten'],
 fr:['Impossible de charger l’historique des communications.','Recharger l’historique','Messages plus anciens','Messages plus récents'],
 en:['Communication history could not be loaded.','Reload history','Older messages','Newer messages'],
 de:['Der Kommunikationsverlauf konnte nicht geladen werden.','Verlauf neu laden','Ältere Nachrichten','Neuere Nachrichten'],
}
const clockOnly=process.env.UPT_OFFICE_EVENT_CLOCK_ONLY==='1'
let origin
const database='http://127.0.0.1:54321'
assert.equal(process.env.BOT_SUPABASE_URL,database,'DISPOSABLE_CI_DATABASE_REQUIRED')
const root=resolve(process.env.QA_OFFICE_STATIC_ROOT||new URL('../dist',import.meta.url).pathname)
const actorId='8bf9ce34-a2c7-4a1f-bfff-76b309e31be4', eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const actor={id:actorId,email:'office@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'}
const profile={id:actorId,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false,full_name:'Fictieve medewerker',email:actor.email,verified_email:actor.email}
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
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
origin='http://127.0.0.1:'+server.address().port
const evidence=(draftOnly||signingOnly||registerOnly)&&!malformedRegisterBefore?observedBrowserBundleEvidence({root:resolve(import.meta.dirname,'../..'),dist:root,
 fixture:termsOnly?'artist-agreement-terms-recovery':signatureOnly?'artist-agreement-signature-recovery':approvalOnly?'artist-agreement-approval-recovery':draftOnly?'artist-agreement-draft-recovery':signingOnly?'event-signing-preflight-recovery':'artist-register-recovery',origin,referenceDist:process.env.UPT_REFERENCE_BROWSER_ASSETS,
 outputDirectory:process.env.UPT_BROWSER_SOURCE_EVIDENCE_DIR}):null
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {finalAgreementsResponse} from '../src/api/native-final-agreements-actions.ts'
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const record={id:eventId,name:'Fictief evenement',status:'draft',startAt:'2035-01-01T10:00:00Z',endAt:'2035-01-01T12:00:00Z',ended:false,registrationDeadline:null,maxJoiners:null}
 const summerRecord={...record,id:'66aa86bc-306a-4f69-be21-2fcff741642d',name:'Fictief zomerevenement',startAt:'2035-07-01T10:00:00Z',endAt:'2035-07-01T12:00:00Z'}
 const archivedRecord={...summerRecord,id:'55aa86bc-306a-4f69-be21-2fcff741642d',name:'Fictief archiefevenement',status:'archived'}
 const eventRow=({id,name,status,startAt,endAt})=>({id,name,status,created_by:actorId,start_at:startAt,end_at:endAt,venue:'Fictieve zaal',address:null,archived_at:status==='archived'?'2035-07-02T10:00:00Z':null})
 const snapshot={event:record,staffing:{workplaces:0,responsibles:0,targetStaff:0,scheduledCrew:0,confirmedMembers:0,waitlist:0},briefing:{required:0,acknowledged:0},checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},inventory:{items:0,lowStock:0,missing:0,damaged:0,assets:0,consumables:0},operations:{openIncidents:0,activeSessions:0,guestlistEntries:0,guestSpots:0,guestCheckedIn:0},sales:{netCents:0,merchCents:0,tokenCents:0},readiness:{responsiblesReady:false,staffingReady:false,briefingReady:false,openingReady:false,inventoryReady:false,noOpenIncidents:true}}
 const existingBookingId='b452994d-64ce-4861-bd1f-44d0dfc29791'
 let bookingId=existingBookingId
 const foreign='e7253bbc-eedc-4c62-9cd9-a4ca2cee8a08', version='d23526bc-fd6a-4b6c-b703-210227d243eb'
 const create='app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking'
 const fixtureAgreementAction=name=>'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#'+name
 const pendingDraft={id:version,version_number:7,created_at:'2026-12-05T10:00:00Z',approved_at:null,created_by:approvalOnly?foreign:actorId,snapshot:{}}
 const approvedDraft={...pendingDraft,approved_at:'2026-12-05T11:00:00Z'}
 const fixtureRequest={id:foreign,agreement_version_id:version,recipient_email:'agency@example.invalid',status:'prepared',created_at:'2026-12-05T11:00:00Z'}
 const terms='app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#saveTerms'
 const path='/events/'+eventId+'/command'
 const view=(stage,id=bookingId)=>path+'?artists='+stage+(['booking','agreement','notes','contacts','signing'].includes(stage)?'&booking='+id:'')+(stage==='signing'?'&version='+version:'')
 const stages=['artistShortlist','artistAvailability','artistOffer','artistContract']
 const chapter={
  nl:['Artiesten en contractdossiers','Nieuw DJ-contract','Concept boekingsafspraak','Interne boekingsnotities wijzigen','Controle vóór ondertekening'],
  fr:['Artistes et dossiers contractuels','Nouveau contrat DJ','Projet d’accord de réservation','Modifier les notes internes','Contrôle avant signature'],
  en:['Artists and contract cases','New DJ contract','Booking agreement draft','Edit internal booking notes','Pre-signing checks'],
  de:['Künstler und Vertragsakten','Neuer DJ-Vertrag','Entwurf der Buchungsvereinbarung','Interne Buchungsnotizen ändern','Prüfung vor Unterzeichnung'],
 }
 for(const [locale,words] of Object.entries(chapter))for(const mobile of registerBefore||malformedRegisterBefore?[false]:[false,true]){
  if(malformedRegisterBefore&&locale!=='nl')continue
  bookingId=existingBookingId
  const ctx=await browser.newContext({locale,serviceWorkers:'block',timezoneId:clockOnly||historyOnly?'America/New_York':undefined,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   await ctx.addCookies([{name:'sb-127-auth-token',value:'base64-'+encode(session),url:origin},{name:'uptilldawn-language',value:locale,url:origin},{name:'uptilldawn-language-source',value:'account',url:origin}])
   await ctx.routeWebSocket('**/*',ws=>ws.close())
   let inserts=0,updates=0,leadReads=0,outsideNavigations=0,protectedReads=0,allowed=true
   let officeEventMode='ready',historyFailure=false,malformedHistory=false,registerActive=false,registerOutage=''
   const registerReads=[]
   const historyReads=[]
   let bookingReadMode='',bookingReads=[]
   let catalogueHold='',catalogueReads=0,contactHold='',contactReads=0
   let noteMode='initial',noteReads=0,noteWrites=0,signingScopeOutage=signingOnly,signingMode='outage',signingReads=0
   let draftRequests=0,draftScope='',draftRelease,draftEntered,draftRows=[],signatureRows=[]
   let draftAction=fixtureAgreementAction(termsOnly?'saveTerms':approvalOnly?'approveAgreement':'snapshotAgreement')
   const book={id:bookingId,artist_name:'QA Artist',event_id:eventId,agency_contact_id:contactOptionsOnly?version:null,fee_amount:null,performance_at:null,status:'enquiry',currency:'EUR',internal_notes:null,updated_at:'2026-12-05T12:23:00Z',
    ...(draftOnly?{agency_contact_id:version,fee_amount:75,performance_at:record.startAt,status:'negotiating',rider_notes:'Fixture rider',agreement_payment_terms:'After show',agreement_cancellation_terms:'Two weeks',agreement_liability_terms:'Applies',agreement_governing_law:'BE'}:{})}
   let reminderNotes=[],reminderClears=0,reminderMode=""
   const reminderDate='2035-09-10T10:00:00Z'
   if(reminderOnly)book.follow_up_at=reminderDate
   const fakeDb={
    auth:{getUser:async()=>({data:{user:actor},error:null})},
    rpc:async key=>key==='upt_current_session_context'?{data:[profile],error:null}:key==='upt_is_admin'?{data:true,error:null}:{data:[],error:null},
    from(table){
     if(reminderOnly){
      const filters={}
      let kind='read',input
      const result=async()=>{
       if(kind==='insert'){
        assert.equal(table,'admin_artist_booking_communications')
        assert.equal(input.booking_id,bookingId)
        assert.equal(input.kind,'follow_up')
        reminderNotes.push({...input,actor_id:actorId,created_at:'2035-01-03T10:00:00Z'})
        return {data:{id:input.id},error:null}
       }
       assert.equal(table,'admin_artist_bookings');assert.equal(filters.id,bookingId)
       assert.ok(!filters.event_id||filters.event_id===eventId)
       if(kind==='read')return {data:book,error:null}
       assert.equal(filters.follow_up_at,reminderDate)
       assert.equal(input.follow_up_at,null)
       reminderClears++
       if(reminderMode==='confirmed'){
        book.follow_up_at=null
        return {data:{id:bookingId,follow_up_at:null},error:null}
       }
       return {data:null,error:reminderMode==='rescheduled'?null:{code:'unavailable'}}
      }
      const q={
       select:()=>q,eq:(key,v)=>{filters[key]=v;return q},in:()=>q,
       retry:v=>{assert.equal(v,false);return q},abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return q},
       insert:value=>{input=value;kind='insert';return q},update:value=>{input=value;kind='clear';return q},
       maybeSingle:result,then:(resolve,reject)=>result().then(resolve,reject),
      }
      return q
     }
     const conditions={}
     const q={
      select(){return q},
      eq(k,v){conditions[k]=v;return q},
      in(){return q},
      maybeSingle:async()=>{
       if(table==='events'){assert.equal(conditions.id,eventId);return {data:{id:eventId},error:null}}
       if(q.inserted)return {data:{id:q.inserted},error:null}
       assert.deepEqual(conditions,{id:bookingId,event_id:eventId,...(q.updating?{updated_at:book.updated_at}:{})})
       if(q.updating)updates++
       return {data:{id:bookingId,event_id:eventId},error:null}
      },
      insert(value){
       assert.equal(value.event_id,eventId);assert.equal(value.status,'enquiry');assert.match(value.id,/^[a-f0-9-]{36}$/)
       q.inserted=value.id;bookingId=value.id;book.id=value.id;inserts++;return q
      },
      retry(enabled){assert.equal(enabled,false);return q},
      abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
      update(value){assert.equal(value.agreement_payment_terms,'QA payment terms');q.updating=true;return q}
     }
     return q
    }
   }
   await ctx.route('**/*',async r=>{
    const loc=new URL(r.request().url()), method=r.request().method(), key=loc.pathname.split('/').at(-1)
    if(r.request().isNavigationRequest()&&loc.pathname.startsWith('/portals/administration'))outsideNavigations++
    if(loc.origin===origin&&!loc.pathname.startsWith('/api'))return r.continue()
    if(loc.origin===origin&&loc.pathname==='/api/migration/view-data'&&method==='POST'){
     const key=r.request().postDataJSON().id
     if(signingOnly&&key==='artist-signing-preflight'){
      ++signingReads
      assert.deepEqual(r.request().postDataJSON().args,[{bookingId,agreementVersionId:version}])
      if(signingMode==='outage')return r.fulfill({status:503,json:{error:'view_data_unavailable'}})
      if(signingMode==='malformed')return r.fulfill({json:{value:{ready:false,status:'draft'}}})
     }
     return r.fulfill({status:200,json:{value:key==='external-services'?[{id:'documenso',state:'needs_setup'}]:key==='external-services-view'?{access:{ok:false},lookup:{available:false,rows:[]},events:null,oauthStorageReady:false,weeztixReady:false,oauthReady:{sumup:false,peppol:false}}:key==='artist-signing-preflight'?{ready:false,status:null,reasons:['dispatch_disabled','archive_verification_required']}:key.includes('connection')?{configured:false,healthy:false}:false}})
    }
    if(loc.origin===origin&&loc.pathname==='/api/migration/actions'&&method==='POST'){
     const action=r.request().headers()['x-uptilldawn-action-hint']
     if(reminderOnly&&action===reminderAction){
      const req=new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()})
      const reply=await finalAdminDetailsResponse(req,fakeDb,action)
      return r.fulfill({status:reply.status,body:await reply.text(),headers:{'content-type':reply.headers.get('content-type')}})
     }
     if(draftOnly&&action===draftAction){
      draftRequests++
      const req=new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()})
      const body=await req.formData()
      assert.equal(body.get('_id'),draftAction)
      const [form]=decode(JSON.parse(body.get('_args')),body)
      assert.equal(form.get('id'),bookingId)
      assert.equal(form.get('version_id'),approvalOnly||action.endsWith('#prepareSignature')?version:null)
      if(termsOnly){
       assert.equal(form.get('agreement_payment_terms'),enteredTerms)
       assert.equal(form.get('terms_revision'),book.updated_at)
      }
      if(signatureOnly&&action.endsWith('#prepareSignature'))assert.equal(form.get('recipient_email'),fixtureRequest.recipient_email)
      if(signatureOnly&&action.endsWith('#cancelSignaturePreparation'))assert.equal(form.get('request_id'),fixtureRequest.id)
      assert.equal(form.get('admin_artist_event'),draftScope==='admin'?eventId:null)
      if(draftRequests===1){
       draftEntered.resolve()
       await draftRelease.promise
       if(stalledAgreementTransport)return r.fulfill({json:{redirect:'/events?lateContractFixture=1'}}).catch(()=>{})
       return r.fulfill({status:503,json:{error:'fixture confirmation lost',code:termsOnly?'agreement_terms_unavailable':signatureOnly?'signature_preparation_unavailable':approvalOnly?'agreement_approval_unavailable':'agreement_snapshot_unavailable'}})
      }
      if(signatureOnly){
       signatureRows=[action.endsWith('#prepareSignature')?fixtureRequest:{...fixtureRequest,status:'cancelled'}]
      }else if(termsOnly)book.agreement_payment_terms=enteredTerms
      else draftRows=[approvalOnly?approvedDraft:pendingDraft]
      const redirect=draftScope==='admin'?view('agreement'):'/portals/administration/modules/artists/'+bookingId+'/agreement'
      return r.fulfill({json:{redirect}})
     }
     assert.ok([create,terms].includes(action),action)
     const req=new Request(loc,{method,headers:r.request().headers(),body:r.request().postDataBuffer()})
     const reply=await (action===create?finalAdminDetailsResponse(req,fakeDb,action):finalAgreementsResponse(req,fakeDb,action))
     return r.fulfill({status:reply.status,body:await reply.text(),headers:{'content-type':reply.headers.get('content-type')}})
    }
    if(loc.origin===origin&&loc.pathname==='/api/administration/assistant/booking-notes'){
     if(!notesOnly){
      assert.equal(method,'GET');assert.equal(loc.searchParams.get('bookingId'),bookingId)
      return r.fulfill({status:200,json:{booking:book,audit:[]}})
     }
     if(method==='POST'){
      noteWrites++
      const payload=r.request().postDataJSON()
      assert.equal(payload.bookingId,bookingId)
      assert.equal(payload.notes,'Fixture note')
      assert.equal(payload.expectedNotes,null)
      assert.equal(payload.confirmed,true)
      if(noteMode==='write-stall')return
      if(noteMode==='wrong-receipt')return r.fulfill({status:200,json:{saved:true,bookingId:foreign}})
      noteMode='refresh-stall'
      return r.fulfill({status:200,json:{saved:true,bookingId}})
     }
     assert.equal(method,'GET');assert.equal(loc.searchParams.get('bookingId'),bookingId)
     noteReads++
     if(noteMode==='initial-stall'||noteMode==='refresh-stall')return
     const row=noteMode==='wrong-booking'?{...book,id:foreign,artist_name:'Unrelated fixture'}:
      noteMode==='confirmed'?{...book,internal_notes:'Fixture note'}:book
     const audit=noteAuditOnly?(noteMode==='initial'?null:[{
      id:version,changed_at:'2035-02-01T10:00:00Z',previous_length:4,new_length:19
     }]):[]
     return r.fulfill({status:200,json:{booking:row,audit}})
    }
    if(loc.origin!==database)return r.fulfill({status:404,json:{}})
    const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,HEAD,OPTIONS'}
    if(method==='OPTIONS')return r.fulfill({status:204,headers})
    const id=loc.searchParams.get('id'),event=loc.searchParams.get('event_id')
    if(registerActive&&key==='admin_artist_bookings'&&!id){
     const isFollow=loc.searchParams.has('follow_up_at')
     const keyName=isFollow?'followups':'bookings'
     if(registerOutage===keyName+'-malformed')return r.fulfill({status:200,json:{partial:true},headers})
     if(registerOutage===keyName)return r.fulfill({status:503,json:{message:'PRIVATE diagnostic'},headers:{...headers,'retry-after':'0','access-control-expose-headers':'Retry-After'}})
     const count=isFollow?101:31
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||1000)
     registerReads.push([keyName,offset,limit,loc.searchParams.get('order')])
     const json=Array.from({length:count},(_,index)=>({...book,
      id:(isFollow?'82000000':'83000000')+'-0000-4000-8000-'+String(index+1).padStart(12,'0'),
      artist_name:(isFollow?'Fixture follow-up ':'Fixture booking ')+String(index+1).padStart(3,'0'),
      follow_up_at:isFollow?'2035-09-10T10:00:00Z':null,
     })).slice(offset,offset+limit)
     return r.fulfill({status:200,json,headers})
    }
    const selection=loc.searchParams.get('select')
    const isContactMetadata=key==='admin_counterparties'&&id==='eq.'+version&&selection==='id,name,email'
    const isEventMetadata=key==='events'&&id==='eq.'+eventId&&selection==='id,name'
    if(contactOptionsOnly&&((contactHold==='event'&&isEventMetadata)||(contactHold==='agency'&&isContactMetadata))){
     contactReads++
     return
    }
    if(contactOptionsOnly&&isContactMetadata)return r.fulfill({status:200,json:{id:version,name:'Fixture agency',email:'agency@example.invalid'},headers})
    if(optionsOnly&&(
     (key===catalogueHold&&(r.request().headers().prefer||'').includes('count=exact'))
     ||(catalogueHold==='selected-event'&&key==='events'&&id==='eq.'+eventId&&selection==='id,name')
     ||(catalogueHold==='booking-preflight'&&key==='admin_artist_bookings'&&method==='GET'&&!id&&selection==='id')
    )){
     catalogueReads++
     return
    }
    if(reminderOnly&&key==='admin_artist_booking_communications')return r.fulfill({status:200,json:reminderNotes,
     headers:{...headers,'content-range':reminderNotes.length?'0-0/1':'*/0','access-control-expose-headers':'Content-Range'}})
    if(historyOnly&&key==='admin_artist_booking_communications'){
     assert.equal(loc.searchParams.get('booking_id'),'eq.'+bookingId)
     const offset=Number(loc.searchParams.get('offset')||0),limit=Number(loc.searchParams.get('limit')||100)
     historyReads.push([offset,limit,loc.searchParams.get('order')])
     if(historyFailure)return r.fulfill({status:400,json:{code:'PGRST100',message:'fixture communication read failure'},headers})
     if(malformedHistory)return r.fulfill({status:200,json:[null],headers})
     return r.fulfill({status:200,json:Array.from({length:53},(_,index)=>({
      id:'99000000-0000-4000-8000-'+String(index+1).padStart(12,'0'),
      booking_id:bookingId,kind:'reply_received',actor_id:actorId,details:'Fixture communication '+(index+1),created_at:'2035-07-12T13:00:00Z',
     })).slice(offset,offset+limit),headers})
    }
    if(key==='events'&&officeEventMode==='retry')return r.fulfill({status:400,json:{code:'PGRST100',message:'fixture read error'},headers})
    if(key==='admin_artist_bookings'||key==='events')protectedReads++
    if(bookingReadOnly&&key==='admin_artist_bookings'&&method==='GET'&&id==='eq.'+bookingId){
     bookingReads.push([event,selection])
     if(bookingReadMode==='hold')return
     if(bookingReadMode==='failed')return r.fulfill({status:503,headers,json:{message:'PRIVATE diagnostic'}})
     if(bookingReadMode==='absent')return r.fulfill({status:200,headers,json:[]})
    }
    if(signingScopeOutage&&key==='admin_artist_bookings'&&id==='eq.'+bookingId&&event==='eq.'+eventId)
     return r.fulfill({status:503,headers,json:{message:'fixture scope unavailable'}})
    if(key==='admin_artist_bookings'&&id==='eq.'+foreign){assert.equal(event,'eq.'+eventId);leadReads++}
    let json=key==='upt_current_session_context'?[allowed?profile:{...profile,role:'staff',effective_role:'staff'}]:loc.pathname==='/auth/v1/user'?actor:
     key==='upt_is_admin'||key==='upt_can_manage_administration'?allowed:
     key==='upt_my_portal_assignments'?[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]:
     key==='upt_chat_unread_total'||key==='upt_notification_badge_count'?0:
     key==='upt_event_command_snapshot'?snapshot:
     key==='upt_admin_event_lifecycle_get'?{}:
     key==='upt_event_readiness_details'?{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]}:
     key==='events'?(officeEventMode==='no-events'?[]:(clockOnly?[record,summerRecord,archivedRecord].filter(row=>!(row.status==='archived'&&loc.searchParams.get('status')==='neq.archived')):[record]).map(eventRow)):
     key==='admin_artist_bookings'&&id!=='eq.'+foreign?[book]:
     key==='admin_counterparties'&&draftOnly?[{name:'Fixture agency',email:'agency@example.invalid'}]:
     key==='admin_artist_agreement_signature_requests'&&signatureOnly?signatureRows:
     key==='admin_artist_agreement_versions'?(draftOnly?draftRows:[{id:version,version_number:1,created_at:'2026-12-05T10:00:00Z',approved_at:'2026-12-05T11:00:00Z',created_by:actorId,snapshot:{}}]):[]
    if((r.request().headers().accept||'').includes('application/vnd.pgrst.object')&&Array.isArray(json)){
     if(!json.length)return r.fulfill({status:406,json:{code:'PGRST116',details:'The result contains 0 rows'},headers})
     json=json[0]
    }
    if(Array.isArray(json)&&(r.request().headers().prefer||'').includes('count=exact')){
     const start=Number(loc.searchParams.get('offset')||0)
     return r.fulfill({status:200,json,headers:{...headers,'content-range':(json.length?`${start}-${start+json.length-1}`:'*')+'/'+json.length,
      'access-control-expose-headers':'Content-Range'}})
    }
    return r.fulfill({status:200,json,headers})
   })
   const page=await ctx.newPage();page.setDefaultTimeout(7500)
   if(stalledAgreementTransport)await page.clock.install()
   const click=locator=>mobile?locator.tap():locator.click()
   if(bookingReadOnly){
    const [warning,retry]=bookingReadCopy[locale]
    for(const [scope,target,heading,outage] of [
     ['admin-detail',view('booking'),'QA Artist','hold'],
     ['office-detail','/portals/administration/modules/artists/'+bookingId,'QA Artist','failed'],
     ['admin-notes',view('notes'),words[3],'failed'],
    ]){
     const previousOutside=outsideNavigations
     bookingReadMode=outage;bookingReads=[]
     await page.goto(origin+target,{waitUntil:'domcontentloaded'})
     const status=page.getByRole('alert').filter({hasText:warning})
     await status.waitFor({timeout:6000})
     assert.doesNotMatch(await status.textContent(),/PRIVATE/)
     assert.equal(await page.getByRole('heading',{name:heading,exact:true}).count(),0)
     assert.equal(page.url(),origin+target)
     const scopedEvent=scope==='office-detail'?null:'eq.'+eventId
     assert.equal(bookingReads.length,1)
     assert.equal(bookingReads[0][0],scopedEvent)
     bookingReadMode=''
     await click(status.getByRole('link',{name:retry,exact:true}))
     await page.getByRole('heading',{name:heading,exact:true}).waitFor()
     await status.waitFor({state:'detached'})
     assert.equal(page.url(),origin+target)
     assert.equal(bookingReads.filter(row=>row[0]===scopedEvent).length,2)
     assert.deepEqual([inserts,updates,noteWrites],[0,0,0])
     if(scope!=='office-detail')assert.equal(outsideNavigations,previousOutside)
     console.log('PASS booking read stays in selected portal and recovers',scope,locale,mobile?'mobile':'desktop')
    }
    bookingReadMode='absent'
    await page.goto(origin+view('booking'),{waitUntil:'domcontentloaded'})
    await page.locator('main').getByText(/404|niet gevonden|not found/i).first().waitFor()
    assert.equal(await page.getByRole('heading',{name:'QA Artist',exact:true}).count(),0)
    continue
   }
   if(signatureOnly){
    const [prepare,cancel,warning,cancelled]=signatureCopy[locale]
    for(const [scope,target] of [['admin',view('agreement')],['office','/portals/administration/modules/artists/'+bookingId+'/agreement']]){
     draftScope=scope;draftRows=[approvedDraft];signatureRows=[]
     await evidence?.start(page)
     await page.goto(origin+target,{waitUntil:'domcontentloaded'})
     for(const [name,label] of [['prepareSignature',prepare],['cancelSignaturePreparation',cancel]]){
      draftAction=fixtureAgreementAction(name);draftRequests=0
      draftRelease=Promise.withResolvers();draftEntered=Promise.withResolvers()
      const button=page.getByRole('button',{name:label,exact:true})
      await click(button)
      await draftEntered.promise
      assert.equal(await button.isDisabled(),true)
      await button.locator('xpath=ancestor::form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})))
      if(stalledAgreementTransport)await page.clock.fastForward(16_001)
      else draftRelease.resolve()
      const alert=page.getByRole('alert').filter({hasText:warning})
      await alert.waitFor()
      if(stalledAgreementTransport)draftRelease.resolve()
      assert.equal(await button.isDisabled(),true)
      assert.equal(draftRequests,1)
      assert.equal(page.url(),origin+target)
      const reload=alert.locator('..').getByRole('link',{name:draftCopy[locale][2],exact:true})
      assert.equal(await reload.getAttribute('href'),target)
      await click(reload)
      await button.waitFor()
      assert.equal(await button.isEnabled(),true)
      assert.equal(draftRequests,1)
      await click(button)
      if(name==='prepareSignature')await page.getByRole('button',{name:cancel,exact:true}).waitFor()
      else{
       await page.locator('li').filter({hasText:fixtureRequest.recipient_email}).filter({hasText:cancelled}).waitFor()
       assert.equal(await button.count(),0)
      }
      assert.equal(page.url(),origin+target)
      assert.equal(draftRequests,2)
      console.log(JSON.stringify({locale,mobile,scope,action:name,duplicatePendingBlocked:true,unconfirmedReadBack:true,explicitRetryVerified:true}))
     }
     await evidence?.finish(page)
    }
    continue
   }
   if(draftOnly){
    const [label,warning]=termsOnly?termsCopy[locale]:approvalOnly?approvalCopy[locale]:draftCopy[locale]
    const reload=(termsOnly?termsCopy:draftCopy)[locale][2]
    for(const [scope,target] of [['admin',view('agreement')],['office','/portals/administration/modules/artists/'+bookingId+'/agreement']]){
     if(termsOnly)book.agreement_payment_terms='After show'
     draftScope=scope;draftRequests=0;draftRows=approvalOnly?[pendingDraft]:[];draftRelease=Promise.withResolvers();draftEntered=Promise.withResolvers()
     await evidence?.start(page)
     await page.goto(origin+target,{waitUntil:'domcontentloaded'})
     await page.getByRole('heading',{name:words[2],exact:true}).waitFor()
     const button=page.getByRole('button',{name:label,exact:true})
     const input=page.locator('textarea[name="agreement_payment_terms"]')
     if(termsOnly){assert.equal(await input.inputValue(),'After show');await input.fill(enteredTerms)}
     await click(button)
     await draftEntered.promise
     assert.equal(await button.isDisabled(),true)
     assert.equal(await button.locator('xpath=ancestor::form').getAttribute('aria-busy'),'true')
     // A second submit while pending must not issue another action.
     await button.locator('xpath=ancestor::form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})))
     if(stalledAgreementTransport)await page.clock.fastForward(16_001)
     else draftRelease.resolve()
     const alert=page.getByRole('alert').filter({hasText:warning})
     await alert.waitFor()
     if(stalledAgreementTransport)draftRelease.resolve()
     assert.equal(await button.isDisabled(),true)
     if(termsOnly){assert.equal(await input.inputValue(),enteredTerms);assert.equal(await input.isDisabled(),true)}
     assert.equal(draftRequests,1)
     assert.equal(page.url(),origin+target)
     const link=page.getByRole('link',{name:reload,exact:true})
     assert.equal(await link.getAttribute('href'),target)
     await click(link)
     await button.waitFor()
     assert.equal(await button.isEnabled(),true)
     assert.equal(draftRequests,1)
     if(termsOnly){assert.equal(await input.inputValue(),'After show');await input.fill(enteredTerms)}
     await click(button)
     if(termsOnly){await page.waitForFunction(value=>document.querySelector('textarea[name=agreement_payment_terms]')?.value===value&&!document.querySelector('textarea[name=agreement_payment_terms]')?.disabled,enteredTerms)}
     else if(approvalOnly){
      await page.getByText(approvalCopy[locale][2],{exact:true}).waitFor()
      assert.equal(await button.count(),0)
     }else await page.locator('li strong').getByText('7',{exact:true}).waitFor()
     assert.equal(page.url(),origin+target)
     assert.equal(draftRequests,2)
     await evidence?.finish(page)
     console.log(JSON.stringify({locale,mobile,scope,duplicatePendingBlocked:true,unconfirmedReadBack:true,explicitRetryVerified:true}))
    }
    continue
   }
   if(signingOnly){
    const [message,retry,blocked]=signingCopy[locale]
    const target=origin+view('signing')
    await evidence?.start(page)
    await page.goto(target,{waitUntil:'domcontentloaded'})
    await page.getByRole('heading',{name:words[4],exact:true}).waitFor()
    const failure=page.getByRole('alert').filter({hasText:message})
    await failure.waitFor()
    assert.equal(signingReads,0)
    const button=failure.getByRole('link',{name:retry,exact:true})
    assert.equal(await button.getAttribute('href'),view('signing'))
    signingScopeOutage=false
    await click(button)
    await failure.waitFor()
    assert.equal(signingReads,1)
    signingMode='malformed'
    await click(button)
    await failure.waitFor()
    assert.equal(signingReads,2)
    signingMode='valid'
    await click(button)
    await page.getByText(blocked,{exact:true}).waitFor()
    assert.equal(page.url(),target)
    assert.equal(signingReads,3)
    assert.deepEqual([inserts,updates,outsideNavigations],[0,0,0])
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,signingScopeOutage:true,malformedReceiptRecovered:true,signingRetrySamePortal:true,signingReadOnly:true}))
    continue
   }
   if(contactOptionsOnly){
    await page.addInitScript(()=>{const timer=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>timer(fn,ms===4200?500:ms,...a)})
    for(const target of ['/portals/administration/modules/artists/'+bookingId,view('booking')])for(const field of ['event','agency']){
     contactHold=field;contactReads=0
     const url=origin+target
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const status=page.getByText(contactOptionsCopy[locale],{exact:true})
     await status.waitFor({timeout:4500})
     assert.equal(contactReads,1)
     await page.getByRole('heading',{name:'QA Artist',exact:true}).waitFor()
     assert.equal(await page.locator('textarea[name="rider_notes"]').isEnabled(),true)
     assert.equal(await page.locator('a[href^="mailto:"]').count(),0)
     contactHold=''
     await click(status.locator('..').getByRole('link',{name:optionsCopy[locale][2],exact:true}))
     const draft=page.locator('a[href^="mailto:"]')
     await draft.waitFor()
     const href=await draft.getAttribute('href')
     assert.ok(decodeURIComponent(href).includes('agency@example.invalid'))
     assert.ok(decodeURIComponent(href).includes('Fictief evenement'))
     assert.equal(page.url(),url)
     assert.equal(inserts+updates,0)
     console.log('PASS booking metadata timeout and retry',field,target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(optionsOnly){
    const [warn,createWarn,retry]=optionsCopy[locale]
    await page.addInitScript(()=>{const timer=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...a)=>timer(fn,ms===4200?500:ms,...a)})
    const scenarios=[
     [view('new'),'selected-event',true],
     ['/portals/administration/modules/artists/new?event='+eventId,'booking-preflight',true],
     ['/portals/administration/modules/artists/'+bookingId,'admin_counterparties',false],
     [view('booking'),'admin_counterparties',false],
     ['/portals/administration/modules/artists/new','events',true],
     [view('new'),'admin_counterparties',true],
    ]
    for(const [target,table,creating] of scenarios){
     catalogueHold=table;catalogueReads=0
     const url=origin+target
     await page.goto(url,{waitUntil:'domcontentloaded'})
     const status=page.getByText(creating?createWarn:warn,{exact:true})
     await status.waitFor({timeout:4500})
     assert.equal(catalogueReads,1)
     assert.equal(await page.locator('select[name="agency_contact_id"]').count(),0)
     if(!creating){
      await page.getByRole('heading',{name:'QA Artist',exact:true}).waitFor()
      assert.equal(await page.locator('textarea[name="rider_notes"]').isEnabled(),true)
     }
     catalogueHold=''
     await click(status.locator('..').getByRole('link',{name:retry,exact:true}))
     await page.locator('select[name="agency_contact_id"]').waitFor()
     assert.equal(page.url(),url)
     assert.equal(inserts+updates,0)
     console.log('PASS booking catalogue timeout and same-page retry',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(notesOnly){
    const [label,submit,saved,reloadLabel,failed,uncertain]=noteCopy[locale]
    await page.clock.install()
    const exact=origin+view('notes')
    const result=page.getByRole('status').filter({hasText:saved})
    const notes=page.getByLabel(label,{exact:true})
    const save=page.getByRole('button',{name:submit,exact:true})
    const reload=page.getByRole('button',{name:reloadLabel,exact:true})
    const until=async condition=>{
     for(let i=0;i<60&&!condition();i++)await new Promise(r=>setTimeout(r,25))
     assert.ok(condition())
    }
    await page.goto(exact)
    if(noteAuditOnly){
     const unavailable=page.getByRole('alert').filter({hasText:noteHistoryUnavailable[locale]})
     const retry=unavailable.getByRole('button',{name:reloadLabel,exact:true})
     await unavailable.waitFor({timeout:4000})
     await notes.fill('Unsaved note draft')
     assert.equal(await save.isEnabled(),true)
     noteMode='wrong-booking'
     await click(retry)
     await until(()=>noteReads===2)
     await retry.and(page.locator('button:not([disabled])')).waitFor()
     assert.equal(await notes.inputValue(),'Unsaved note draft')
     assert.equal(await page.getByText('Unrelated fixture',{exact:true}).count(),0)
     noteMode='audit-ready'
     await click(retry)
     await until(()=>noteReads===3)
     await unavailable.waitFor({state:'detached'})
     await page.locator('time[datetime="2035-02-01T10:00:00Z"]').waitFor()
     assert.equal(await notes.inputValue(),'Unsaved note draft')
     assert.equal(await save.isEnabled(),true)
     assert.equal(page.url(),exact)
     assert.equal(noteWrites,0)
     console.log('PASS optional booking history retry keeps selected draft',locale,mobile?'mobile':'desktop')
     continue
    }
    await notes.fill('Fixture note')
    await click(save)
    await until(()=>noteReads===2)
    if(notesBefore){
     await page.clock.fastForward(31000)
     assert.equal(await save.isDisabled(),true)
     assert.equal(await result.count(),0)
     assert.equal(await reload.count(),0)
     assert.equal(noteWrites,1)
     console.log('Reproduced confirmed save hidden by stalled refresh',locale,mobile?'mobile':'desktop')
     continue
    }
    await result.waitFor()
    await page.clock.fastForward(21000)
    await reload.and(page.locator("button:not([disabled])")).waitFor()
    assert.equal(noteWrites,1)
    assert.equal(await reload.isEnabled(),true)
    noteMode='wrong-booking'
    await click(reload)
    await page.getByRole('status').filter({hasText:failed}).waitFor()
    assert.equal(await page.getByText('Unrelated fixture',{exact:true}).count(),0)
    noteMode='confirmed'
    await reload.and(page.locator('button:not([disabled])')).waitFor()
    const prior=noteReads
    await click(reload)
    await until(()=>noteReads===prior+1)
    await notes.waitFor()
    assert.equal(await notes.inputValue(),'Fixture note')
    assert.equal(noteWrites,1)
    for(const mode of ['write-stall','wrong-receipt']){
     noteMode='initial'
     await page.reload()
     await notes.fill('Fixture note')
     noteMode=mode
     const previous=noteWrites
     await click(save)
     await until(()=>noteWrites===previous+1)
     if(mode==='write-stall')await page.clock.fastForward(21000)
     await page.getByRole('alert').filter({hasText:uncertain}).waitFor()
     assert.equal(await save.isDisabled(),true)
     assert.equal(await notes.inputValue(),'Fixture note')
     assert.equal(noteWrites,previous+1)
     const beforeRecovery=noteReads
     noteMode=mode==='wrong-receipt'?'confirmed':'initial'
     await click(reload)
     await until(()=>noteReads===beforeRecovery+1)
     await page.getByRole('alert').filter({hasText:uncertain}).waitFor({state:'detached'})
     assert.equal(await save.isEnabled(),mode==='write-stall')
     assert.equal(await notes.inputValue(),'Fixture note')
     assert.equal(noteWrites,previous+1)
     assert.equal(page.url(),exact)
    }
    assert.equal(outsideNavigations,0)
    console.log('PASS booking note receipt, isolated refresh retry and uncertain write lock',locale,mobile?'mobile':'desktop')
    continue
   }
   if(!historyOnly&&!clockOnly&&!reminderOnly){
    registerActive=true
    const [next,previous,retry]=registerWords[locale]
    for(const target of ['/admin/management/artists','/portals/administration/modules/artists']){
     const booking=page.locator('[data-artist-booking-register]')
     const follow=page.locator('[data-artist-follow-up-register]')
     await evidence?.start(page)
     if(malformedRegisterBefore){
      registerOutage='followups-malformed'
      await page.goto(origin+target+'?bookingPage=2&followUpPage=2')
      await booking.getByText('Fixture booking 031',{exact:true}).waitFor()
      await follow.getByText('Geen openstaande opvolgingen.',{exact:true}).waitFor()
      assert.equal(await follow.getByRole('link',{name:retry,exact:true}).count(),0)
      console.log('REPRO: malformed follow-up response appears empty on',target)
      continue
     }
     if(registerBefore){
      await page.goto(origin+target+'?bookingPage=2&followUpPage=2')
      await page.getByText('Fixture booking 001',{exact:true}).waitFor()
      await page.getByText('Fixture follow-up 001',{exact:true}).waitFor()
      assert.equal(await page.getByText('Fixture booking 031',{exact:true}).count(),0)
      assert.equal(await page.getByText('Fixture follow-up 101',{exact:true}).count(),0)
      console.log('Reproduced prior fixed booking and follow-up cutoffs',target)
      continue
     }
     await page.goto(origin+target)
     await booking.getByText('Fixture booking 001',{exact:true}).waitFor()
     await follow.getByText('Fixture follow-up 001',{exact:true}).waitFor()
     await click(booking.getByRole('link',{name:next,exact:true}))
     await booking.getByText('Fixture booking 031',{exact:true}).waitFor()
     assert.equal(new URL(page.url()).searchParams.get('bookingPage'),'2')
     await click(follow.getByRole('link',{name:next,exact:true}))
     const lastFollow=follow.getByText('Fixture follow-up 101',{exact:true})
     const lastBooking=booking.getByText('Fixture booking 031',{exact:true})
     await lastFollow.waitFor()
     await lastBooking.waitFor()
     assert.equal(new URL(page.url()).searchParams.get('followUpPage'),'2')
     assert.equal(new URL(page.url()).pathname,target)
     for(const issue of ['followups','followups-malformed']){
      registerOutage=issue
      await page.reload()
      await lastBooking.waitFor()
      const recovery=follow.getByRole('link',{name:retry,exact:true})
      await recovery.waitFor()
      assert.doesNotMatch(await follow.textContent(),/PRIVATE/)
      registerOutage=''
      await click(recovery)
      await lastFollow.waitFor()
      await lastBooking.waitFor()
     }
     await click(booking.getByRole('link',{name:previous,exact:true}))
     await booking.getByText('Fixture booking 001',{exact:true}).waitFor()
     await lastFollow.waitFor()
     assert.equal(new URL(page.url()).pathname,target)
     assert.ok(registerReads.some(([kind,offset,limit,order])=>kind==='bookings'&&offset===30&&limit===31&&order==='created_at.desc,id.desc'))
     assert.ok(registerReads.some(([kind,offset,limit,order])=>kind==='followups'&&offset===100&&limit===101&&order==='follow_up_at.asc,id.asc'))
     assert.equal(inserts+updates,0)
     await evidence?.finish(page)
     console.log('PASS older DJ bookings and follow-ups recover independently on the same route',target,locale,mobile?'mobile':'desktop')
    }
    registerActive=false
    outsideNavigations=0
    if(registerOnly||registerBefore||malformedRegisterBefore)continue
   }
   if(reminderOnly){
    for(const target of [view('booking'),'/portals/administration/modules/artists/'+bookingId]){
     for(reminderMode of ['unavailable','rescheduled','confirmed']){
     reminderNotes=[];reminderClears=0;book.follow_up_at=reminderDate
     await page.goto(origin+target,{waitUntil:'domcontentloaded'})
     await page.getByRole('heading',{name:'QA Artist',exact:true}).waitFor()
     const form=page.locator('form').filter({has:page.locator('textarea[name=details]')})
     await form.locator('select[name=kind]').selectOption('follow_up')
     await form.locator('textarea[name=details]').fill('Fixture confirmed follow-up note')
     await click(form.locator('button:not([type=button])'))
     const warning=form.getByRole('status').getByText(reminderWarning[locale],{exact:true})
     const confirmed=reminderMode==='confirmed'
     if(!confirmed)await warning.waitFor()
     await page.locator('[data-booking-communication-history]').getByText('Fixture confirmed follow-up note',{exact:true}).waitFor()
     assert.equal(page.url(),origin+target+(target.includes('?')?'&':'?')+'communicationSaved='+reminderNotes[0].id+(confirmed?'':'&reminderUnconfirmed=1'))
     assert.equal(reminderNotes.length,1);assert.equal(reminderClears,1)
     if(confirmed)assert.equal(await warning.count(),0)
     const followUp=page.locator('input[name=follow_up_at]')
     await followUp.waitFor()
     assert.equal(await followUp.inputValue(),confirmed?'':'2035-09-10T10:00')
     console.log('PASS saved follow-up with independently verified reminder',reminderMode,target,locale,mobile?'mobile':'desktop')
     }
    }
    continue
   }
   if(historyOnly){
    const [warn,retry,older,newer]=historyCopy[locale]
    for(const target of ['/portals/administration/modules/artists/'+bookingId,view('booking')]){
     historyFailure=true
     await page.goto(origin+target,{waitUntil:'domcontentloaded'})
     await page.getByRole('heading',{name:'QA Artist',exact:true}).waitFor()
     const history=page.locator('[data-booking-communication-history]')
     const bookingForm=page.locator('form').filter({has:page.locator('textarea[name=rider_notes]')})
     await history.getByRole('alert').getByText(warn,{exact:true}).waitFor()
     const rider=bookingForm.locator('textarea[name=rider_notes]')
     assert.equal(await rider.isEnabled(),true)
     await rider.fill('Fixture unsaved rider')
     assert.equal(await history.locator('li').count(),0)
     historyFailure=false
     malformedHistory=true
     if(malformedHistoryBefore){
      await click(history.getByRole('button',{name:retry,exact:true}))
      await rider.waitFor({state:'hidden'}).catch(async error=>{
       console.log('Reproduction route state:',(await page.locator('body').innerText()).slice(0,350))
       throw error
      })
      console.log('REPRO malformed booking history takes down the editable route',target,locale,mobile)
      malformedHistory=false
      continue
     }
     await click(history.getByRole('button',{name:retry,exact:true}))
     await history.getByRole('alert').getByText(warn,{exact:true}).waitFor()
     assert.equal(await rider.inputValue(),'Fixture unsaved rider')
     malformedHistory=false
     await click(history.getByRole('button',{name:retry,exact:true}))
     await history.getByText('Fixture communication 50',{exact:true}).waitFor()
     assert.equal(await rider.inputValue(),'Fixture unsaved rider')
     assert.equal(await history.locator('li').count(),50)
     assert.equal(await history.getByText('Fixture communication 51',{exact:true}).count(),0)
     await click(history.getByRole('link',{name:older,exact:true}))
     const olderUrl=new URL(page.url())
     assert.equal(olderUrl.searchParams.get('historyPage'),'2')
     assert.equal(olderUrl.pathname,new URL(origin+target).pathname)
     assert.equal(olderUrl.searchParams.get('booking'),new URL(origin+target).searchParams.get('booking'))
     await history.getByText('Fixture communication 53',{exact:true}).waitFor()
     assert.equal(await history.locator('li').count(),3)
     assert.equal(await history.locator('time').first().getAttribute('datetime'),'2035-07-12T13:00:00Z')
     assert.match(await history.locator('time').first().textContent(),/15:00/)
     assert.equal(await history.getByRole('link',{name:newer,exact:true}).count(),1)
     assert.equal(await history.getByRole('link',{name:older,exact:true}).count(),0)
     historyFailure=true
     await page.reload({waitUntil:'domcontentloaded'})
     await history.getByRole('alert').getByText(warn,{exact:true}).waitFor()
     historyFailure=false
     await click(history.getByRole('button',{name:retry,exact:true}))
     await history.getByText('Fixture communication 53',{exact:true}).waitFor()
     assert.equal(new URL(page.url()).searchParams.get('historyPage'),'2')
     assert.ok(historyReads.some(([offset,limit,order])=>offset===50&&limit===51&&order==='created_at.desc,id.desc'))
     assert.equal(inserts+updates,0)
     console.log('PASS booking history retry, older entries and unchanged booking form',target,locale,mobile?'mobile':'desktop')
    }
    continue
   }
   if(clockOnly){
    const belgian=new Intl.DateTimeFormat({nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'}[locale],{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Brussels'})
    const label=(instant)=>belgian.format(new Date(instant))
    const requireTime=async(locator,instant,screen)=>{
     assert.ok((await locator.innerText()).includes(label(instant)),screen+' must show '+label(instant)+' in venue time and the selected language')
    }
    await page.goto(origin+'/portals/administration/modules/events',{waitUntil:'domcontentloaded'})
    for(const entry of [record,summerRecord]){
     const row=page.locator('main li').filter({hasText:entry.name}).filter({hasText:'Fictieve zaal'})
     await requireTime(row.locator('p').first(),entry.startAt,'Administration event register')
    }
    await page.goto(origin+path,{waitUntil:'domcontentloaded'})
    const commandHeader=page.locator('main > header').filter({has:page.getByRole('heading',{name:record.name,exact:true})})
    await requireTime(commandHeader,record.startAt,'Event dossier start')
    await requireTime(commandHeader,record.endAt,'Event dossier end')
    await page.goto(origin+'/admin',{waitUntil:'domcontentloaded'})
    for(const entry of [record,summerRecord]){
     const card=page.locator('a[href^="'+('/events/'+entry.id+'/command')+'"]').filter({hasText:entry.name})
     await requireTime(card,entry.startAt,'Admin overview')
    }
    await page.goto(origin+'/events?event='+archivedRecord.id,{waitUntil:'domcontentloaded'})
    const archive=page.locator('[data-archived-event-id="'+archivedRecord.id+'"]')
    await requireTime(archive,archivedRecord.startAt,'Archive start')
    await requireTime(archive,archivedRecord.endAt,'Archive end')
    const archiveSearch=page.locator('main section > input[type=search]').first()
    await archiveSearch.fill('not a matching event')
    await archive.waitFor({state:'detached'})
    await archiveSearch.fill(new Date(archivedRecord.startAt).toLocaleDateString('nl-BE',{timeZone:'Europe/Brussels'}))
    await archive.waitFor({state:'visible'})
    assert.equal(inserts+updates,0)
    console.log(JSON.stringify({locale,mobile,officeEventRegisterClock:true,dossierClock:true,adminOverviewClock:true,archiveClock:true}))
    continue
   }
   const artists='/admin/management/artists',contracts='/admin/management/contracts'
   await page.goto(origin+artists,{waitUntil:'domcontentloaded'})
   await click(page.locator('a[href="'+artists+'/new"]'))
   await page.locator('[name=artist_name]').fill('QA Artist')
   const savedGeneral=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===create)
   await click(page.locator('form').filter({has:page.locator('[name=artist_name]')}).getByRole('button'))
   assert.equal((await savedGeneral).status(),200)
   await page.waitForURL(origin+artists)
   await click(page.locator('a[href="'+view('booking')+'"]').first())
   await page.waitForURL(origin+view('booking'))
   await click(page.locator('a[href="'+view('list')+'"]'))
   await page.getByRole('heading',{name:words[0],exact:true}).waitFor()
   await click(page.locator('a[href="'+contracts+'?event='+eventId+'"]'))
   await page.waitForURL(origin+contracts+'?event='+eventId)
   await click(page.locator('a[href="'+artists+'/new?contract=1&event='+eventId+'"]')).catch(async error=>{console.error('contract roster',await page.locator('main').innerText({timeout:2000}).catch(()=>''),await page.locator('main a').evaluateAll(nodes=>nodes.map(x=>x.getAttribute('href'))));throw error})
   await page.getByRole('heading',{name:words[1],exact:true}).waitFor()
   await page.locator('[name=artist_name]').fill('QA Contract')
   const savedContract=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===create)
   await click(page.locator('form').filter({has:page.locator('[name=artist_name]')}).getByRole('button'))
   assert.equal((await savedContract).status(),200)
   await page.waitForURL(origin+view('agreement'))
   await page.getByRole('heading',{name:words[2],exact:true}).waitFor()
   for(const step of stages){
    await page.goto(origin+path,{waitUntil:'domcontentloaded'})
    const link=page.locator('#event-step-'+step+' a')
    await link.waitFor({state:'attached'})
    assert.equal(await link.getAttribute('href'),view('list'))
    const details=page.locator('details').filter({has:link})
    if(await details.getAttribute('open')===null)await click(details.locator(':scope > summary'))
    await click(link)
    await page.waitForURL(origin+view('list'))
    await page.getByRole('heading',{name:words[0],exact:true}).waitFor()
   }
   await click(page.locator('a[href="'+view('new')+'"]'))
   await page.getByRole('heading',{name:words[1],exact:true}).waitFor()
   await page.locator('[name=artist_name]').fill('QA Artist')
   const created=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===create)
   await click(page.locator('form').filter({has:page.locator('[name=artist_name]')}).getByRole('button'))
   assert.equal((await created).status(),200)
   await page.waitForURL(origin+view('agreement'))
   await page.getByRole('heading',{name:words[2],exact:true}).waitFor()
   const payment=page.locator('[name=agreement_payment_terms]')
   await payment.fill('QA payment terms')
   const saved=page.waitForResponse(r=>r.request().headers()['x-uptilldawn-action-hint']===terms)
   await click(page.locator('form').filter({has:payment}).getByRole('button'))
   assert.equal((await saved).status(),200)
   await click(page.locator('a[href="'+view('signing')+'"]'))
   await page.getByRole('heading',{name:words[4],exact:true}).waitFor()
   await click(page.locator('a[href="'+view('agreement')+'"]'))
   await page.getByRole('heading',{name:words[2],exact:true}).waitFor()
   await click(page.locator('a[href="'+view('booking')+'"]').first())
   await click(page.locator('a[href="'+view('notes')+'"]'))
   await page.getByRole('heading',{name:words[3],exact:true}).waitFor()
   assert.equal(await page.locator('input[maxlength="36"]').count(),0)
   await click(page.locator('a[href="'+view('booking')+'"]'))
   await click(page.locator('a[href="'+view('contacts')+'"]'))
   await page.locator('form[role=search]').waitFor()
   assert.equal(await page.locator('form[role=search] input[name=artists]').inputValue(),'contacts')
   await click(page.locator('a[href="'+view('booking')+'"]'))
   const rejected=page.waitForResponse(r=>r.url().includes('/admin_artist_bookings?')&&new URL(r.url()).searchParams.get('id')==='eq.'+foreign)
   await page.goto(origin+view('agreement',foreign),{waitUntil:'domcontentloaded'})
   await rejected
   assert.equal(await page.getByRole('heading',{name:words[2],exact:true}).count(),0)
   assert.equal(leadReads,1)
   assert.equal(inserts,3);assert.equal(updates,1);assert.equal(outsideNavigations,0)
   const officeContracts='/portals/administration/modules/contracts'
   const officeNew='/portals/administration/modules/artists/new?contract=1'
   await page.goto(origin+officeContracts,{waitUntil:'domcontentloaded'})
   await click(page.locator('a[href="'+officeNew+'"]'))
   await page.waitForURL(origin+officeNew)
   const ready=page.locator('main[data-booking-create="contract"][data-booking-create-state="ready"]')
   await ready.locator('input[name=artist_name]').waitFor()
   assert.equal(await ready.locator('input[name=contract_context]').inputValue(),'1')
   assert.equal(await ready.locator('select[name=event_id]').inputValue(),eventId)
   const back=ready.locator('[data-booking-create-back]')
   assert.equal(await back.getAttribute('href'),officeContracts)
   await click(back)
   await page.waitForURL(origin+officeContracts)
   for(const state of ['no-events','retry']){
    officeEventMode=state
    await page.goto(origin+officeNew,{waitUntil:'domcontentloaded'})
    const content=page.locator('main[data-booking-create="contract"][data-booking-create-state="'+state+'"]')
    await content.getByRole(state==='retry'?'alert':'status').waitFor()
    assert.equal(await content.locator('form').count(),0)
    if(state==='no-events'){
     const eventDraft='/portals/administration/modules/events?create=1#administration-event-draft'
     const prerequisite=content.getByRole('status').getByRole('link')
     assert.equal(await prerequisite.getAttribute('href'),eventDraft)
     await click(prerequisite)
     await page.waitForURL(origin+eventDraft)
     const draft=page.locator('#administration-event-draft[open]')
     await draft.locator('input[name=name]').waitFor()
     await page.goBack({waitUntil:'domcontentloaded'})
     await page.waitForURL(origin+officeNew)
     const backToContracts=content.locator('[data-booking-create-back]')
     assert.equal(await backToContracts.getAttribute('href'),officeContracts)
     await click(backToContracts)
     await page.waitForURL(origin+officeContracts)
     await page.getByRole('heading',{name:words[0],exact:true}).waitFor()
    }else assert.equal(await content.getByRole('alert').getByRole('link').getAttribute('href'),'')
   }
   officeEventMode='ready'
   assert.equal(inserts,3,'read-only office journeys do not submit any form')
   if(locale==='nl'&&!mobile){
    allowed=false
    const before=protectedReads
    const sessionRead=page.waitForResponse(r=>r.url().endsWith('/upt_current_session_context'))
    await page.goto(origin+view('list'),{waitUntil:'domcontentloaded'})
    await sessionRead
    await page.locator('main').getByText(/404|niet gevonden|not found/i).first().waitFor()
    assert.equal(protectedReads,before)
   }
   console.log(JSON.stringify({locale,mobile,checked:stages.length,scopedCreateTerms:true,signingReadOnly:true,contactsAndNotes:true,foreignDenied:true,officeContractStates:true}))
  }finally{await ctx.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
