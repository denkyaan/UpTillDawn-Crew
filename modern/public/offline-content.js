(()=>{
 const rawLocale=(navigator.languages?.[0]||navigator.language||'nl').toLowerCase()
 const locale=rawLocale.startsWith('fr')?'fr':rawLocale.startsWith('de')?'de':rawLocale.startsWith('en')?'en':'nl'
 const localeTag={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-BE'}[locale]
 const T={
  nl:{saved:'Actie lokaal bewaard. Synchronisatie gebeurt zodra de verbinding terug is.',event:'Evenement',workplace:'Werkplek',operations:'Offline operationele acties',updated:'Laatst online bijgewerkt',events:'Evenementen offline',workplaces:'Werkplekken offline',shifts:'Shifts offline',emergency:'Noodinformatie offline',documents:'Documenten offline',instructions:'Instructies offline',tasks:'Taken offline',help:'Help offline',inventory:'Materiaal offline',checklists:'Checklists offline',guestlist:'Inkom & Guestlist offline',sales:'Verkoop offline',wait:'WACHT OP SYNC'},
  fr:{saved:'Action enregistrée localement. La synchronisation reprendra dès le retour de la connexion.',event:'Événement',workplace:'Poste',operations:'Actions opérationnelles hors ligne',updated:'Dernière mise à jour en ligne',events:'Événements hors ligne',workplaces:'Postes hors ligne',shifts:'Services hors ligne',emergency:'Informations d’urgence hors ligne',documents:'Documents hors ligne',instructions:'Instructions hors ligne',tasks:'Tâches hors ligne',help:'Aide hors ligne',inventory:'Matériel hors ligne',checklists:'Check-lists hors ligne',guestlist:'Entrée & Guestlist hors ligne',sales:'Ventes hors ligne',wait:'EN ATTENTE DE SYNC'},
  en:{saved:'Action saved locally. Synchronization resumes when the connection returns.',event:'Event',workplace:'Workplace',operations:'Offline operational actions',updated:'Last updated online',events:'Events offline',workplaces:'Workplaces offline',shifts:'Shifts offline',emergency:'Emergency information offline',documents:'Documents offline',instructions:'Instructions offline',tasks:'Tasks offline',help:'Help offline',inventory:'Inventory offline',checklists:'Checklists offline',guestlist:'Entrance & Guestlist offline',sales:'Sales offline',wait:'WAITING FOR SYNC'},
  de:{saved:'Aktion lokal gespeichert. Die Synchronisierung wird fortgesetzt, sobald die Verbindung zurück ist.',event:'Veranstaltung',workplace:'Arbeitsplatz',operations:'Offline-Betriebsaktionen',updated:'Zuletzt online aktualisiert',events:'Veranstaltungen offline',workplaces:'Arbeitsplätze offline',shifts:'Schichten offline',emergency:'Notfallinformationen offline',documents:'Dokumente offline',instructions:'Anweisungen offline',tasks:'Aufgaben offline',help:'Hilfe offline',inventory:'Material offline',checklists:'Checklisten offline',guestlist:'Einlass & Gästeliste offline',sales:'Verkauf offline',wait:'WARTET AUF SYNC'}
 }[locale]
 const A={
  nl:{complete:'Afvinken',reopen:'Heropenen',guest:'Inchecken +1',cash:'Cash +1',card:'Kaart +1',failed:'Actie kon niet lokaal worden bewaard. Probeer opnieuw.'},
  fr:{complete:'Cocher',reopen:'Rouvrir',guest:'Enregistrer une entrée +1',cash:'Espèces +1',card:'Carte +1',failed:'Impossible d’enregistrer l’action localement. Réessayez.'},
  en:{complete:'Check off',reopen:'Reopen',guest:'Check in +1',cash:'Cash +1',card:'Card +1',failed:'Could not save this action locally. Try again.'},
  de:{complete:'Abhaken',reopen:'Wieder öffnen',guest:'Einchecken +1',cash:'Bar +1',card:'Karte +1',failed:'Aktion konnte nicht lokal gespeichert werden. Versuche es erneut.'},
 }[locale]
 const C={
  nl:{"noEvents":"Geen opgeslagen evenementen.","noWorkplaces":"Geen opgeslagen werkplekken.","noShifts":"Geen opgeslagen shifts.","noEmergency":"Geen opgeslagen noodinformatie.","noInstructions":"Geen opgeslagen instructies.","noTasks":"Geen opgeslagen taken.","noHelp":"Geen opgeslagen helpoproepen.","noInventory":"Geen opgeslagen materiaalstatus.","noDocuments":"Geen belangrijke documenten offline opgeslagen.","noChecklists":"Geen opgeslagen operationele checklists.","noGuestlist":"Geen gastenlijst opgeslagen.","noSales":"Geen verkoopitems offline beschikbaar.","openFile":"OFFLINE BESTAND OPENEN","firstAid":"EHBO","security":"Beveiliging","assembly":"Verzamelpunt","personal":"Persoonlijk","escalated":"GEËSCALEERD","available":"beschikbaar","issued":"uitgegeven","damaged":"beschadigd","missing":"vermist","outstanding":"uitstaand","checkedIn":"binnen"},
  fr:{"noEvents":"Aucun événement enregistré.","noWorkplaces":"Aucun poste enregistré.","noShifts":"Aucun service enregistré.","noEmergency":"Aucune information d’urgence enregistrée.","noInstructions":"Aucune consigne enregistrée.","noTasks":"Aucune tâche enregistrée.","noHelp":"Aucune demande d’aide enregistrée.","noInventory":"Aucun état de matériel enregistré.","noDocuments":"Aucun document important enregistré hors ligne.","noChecklists":"Aucune liste de contrôle opérationnelle enregistrée.","noGuestlist":"Aucune liste d’invités enregistrée.","noSales":"Aucun article en vente disponible hors ligne.","openFile":"OUVRIR LE FICHIER HORS LIGNE","firstAid":"Premiers secours","security":"Sécurité","assembly":"Point de rassemblement","personal":"Personnel","escalated":"ESCALADÉ","available":"disponible","issued":"distribué","damaged":"endommagé","missing":"manquant","outstanding":"en attente","checkedIn":"entré(s)"},
  en:{"noEvents":"No saved events.","noWorkplaces":"No saved workplaces.","noShifts":"No saved shifts.","noEmergency":"No saved emergency information.","noInstructions":"No saved instructions.","noTasks":"No saved tasks.","noHelp":"No saved help requests.","noInventory":"No saved inventory status.","noDocuments":"No important documents saved offline.","noChecklists":"No saved operational checklists.","noGuestlist":"No saved guest list.","noSales":"No sales items available offline.","openFile":"OPEN OFFLINE FILE","firstAid":"First aid","security":"Security","assembly":"Assembly point","personal":"Personal","escalated":"ESCALATED","available":"available","issued":"issued","damaged":"damaged","missing":"missing","outstanding":"outstanding","checkedIn":"checked in"},
  de:{"noEvents":"Keine gespeicherten Veranstaltungen.","noWorkplaces":"Keine gespeicherten Arbeitsplätze.","noShifts":"Keine gespeicherten Schichten.","noEmergency":"Keine gespeicherten Notfallinformationen.","noInstructions":"Keine gespeicherten Anweisungen.","noTasks":"Keine gespeicherten Aufgaben.","noHelp":"Keine gespeicherten Hilfeanfragen.","noInventory":"Kein gespeicherter Materialstatus.","noDocuments":"Keine wichtigen Dokumente offline gespeichert.","noChecklists":"Keine gespeicherten Betriebschecklisten.","noGuestlist":"Keine gespeicherte Gästeliste.","noSales":"Keine Verkaufsartikel offline verfügbar.","openFile":"OFFLINE-DATEI ÖFFNEN","firstAid":"Erste Hilfe","security":"Sicherheitsdienst","assembly":"Sammelstelle","personal":"Persönlich","escalated":"ESKALIERT","available":"verfügbar","issued":"ausgegeben","damaged":"beschädigt","missing":"fehlend","outstanding":"ausstehend","checkedIn":"eingecheckt"}
 }[locale]
 function req(r){return new Promise((resolve,reject)=>{
  const finish=(settle,value)=>{
   clearTimeout(timer)
   r.onsuccess=null
   r.onerror=null
   settle(value)
  }
  const timer=setTimeout(()=>finish(reject,new Error('Offline cache read timed out')),3000)
  r.onsuccess=()=>finish(resolve,r.result)
  r.onerror=()=>finish(reject,r.error)
 })}
 function txDone(tx){return new Promise((resolve,reject)=>{
  // Cancel the actual queued write. A timeout alone would let it commit after retry.
  const timer=setTimeout(()=>{try{tx.abort()}catch{/* Already committing: wait for its receipt. */}},3500)
  tx.oncomplete=()=>{clearTimeout(timer);resolve()}
  tx.onabort=()=>{clearTimeout(timer);reject(tx.error??new Error('Offline write aborted'))}
 })}
 function shellDb(){return new Promise((resolve,reject)=>{const r=indexedDB.open('uptilldawn-offline-shell',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
 function contentDb(){return new Promise((resolve,reject)=>{const r=indexedDB.open('uptilldawn-offline-content',2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('content'))r.result.createObjectStore('content',{keyPath:'userId'});if(!r.result.objectStoreNames.contains('documents'))r.result.createObjectStore('documents',{keyPath:'key'})};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
 function queueDb(){return new Promise((resolve,reject)=>{
  const r=indexedDB.open('uptilldawn-operations',2)
  let abandoned=false
  const stop=error=>{if(abandoned)return;abandoned=true;clearTimeout(timer);reject(error)}
  const timer=setTimeout(()=>stop(new Error('Offline queue open timed out')),2500)
  r.onblocked=()=>stop(new Error('Offline queue open blocked'))
  r.onupgradeneeded=()=>{
   if(abandoned){r.transaction.abort();return}
   const db=r.result
   if(!db.objectStoreNames.contains('operations'))db.createObjectStore('operations',{keyPath:'id'})
   if(!db.objectStoreNames.contains('uploads'))db.createObjectStore('uploads',{keyPath:'id'})
  }
  r.onsuccess=()=>{clearTimeout(timer);if(abandoned)r.result.close();else resolve(r.result)}
  r.onerror=()=>stop(r.error)
 })}
 function rows(value){return Array.isArray(value)?value.filter(row=>row&&typeof row==='object'&&!Array.isArray(row)):[]}
 function escape(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
 function empty(key){return '<p class="empty">'+escape(C[key])+'</p>'}
 function section(title,html){const el=document.createElement('section');el.className='card';el.innerHTML='<h2>'+escape(title)+'</h2>'+html;return el}
 function btn(label,onClick,disabled=false){const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;b.onclick=onClick;return b}
 function queuedButton(label,save,disabled=false){
  const host=document.createElement('div')
  host.dataset.offlineAction=label
  const feedback=document.createElement('p')
  feedback.className='bad'
  feedback.setAttribute('role','status')
  const button=btn(label,async()=>{
   if(button.disabled)return
   button.disabled=true
   feedback.textContent=''
   try{
    await save()
    button.textContent=T.wait
   }catch{
    feedback.textContent=A.failed
    button.disabled=false
   }
  },disabled)
  host.append(button,feedback)
  return host
 }
 function euro(cents){return new Intl.NumberFormat(localeTag,{style:'currency',currency:'EUR'}).format(Number(cents||0)/100)}
 async function enqueue(userId,type,payload){
  const db=await queueDb()
  try{
   const tx=db.transaction('operations','readwrite')
   tx.objectStore('operations').put({id:crypto.randomUUID(),userId,type,payload,createdAt:Date.now(),attempts:0})
   await txDone(tx)
  }finally{db.close()}
  window.dispatchEvent(new Event('crew-queue-change'))
  const status=document.getElementById('offlineActionStatus')
  if(status)status.textContent=T.saved
 }
 async function run(){
  let userId=''
  const shell=await shellDb()
  try{const meta=await req(shell.transaction('meta').objectStore('meta').get('activeUserId'));userId=meta?.value||''}finally{shell.close()}
  if(!userId)return
  const db=await contentDb()
  let data,documents=[]
  try{
   const [snapshot,files]=await Promise.allSettled([
    Promise.resolve().then(()=>req(db.transaction('content').objectStore('content').get(userId))),
    Promise.resolve().then(()=>req(db.transaction('documents').objectStore('documents').getAll())),
   ])
   if(snapshot.status==='fulfilled')data=snapshot.value
   if(files.status==='fulfilled'&&Array.isArray(files.value)){
    documents=files.value.filter(item=>item?.userId===userId&&item.blob instanceof Blob)
   }
  }finally{db.close()}
  if(!data&&!documents.length)return
  data=data??{}
  const events=rows(data.events)
  const workplaces=rows(data.workplaces)
  const shifts=rows(data.shifts)
  const emergency=rows(data.emergency)
  const briefings=rows(data.briefings)
  const tasks=rows(data.tasks)
  const incidents=rows(data.incidents)
  const inventoryItems=rows(data.inventoryItems)
  const inventoryIssues=rows(data.inventoryIssues)
  const checklists=rows(data.checklists)
  const guestlist=rows(data.guestlist)
  const saleItems=rows(data.saleItems)

  const main=document.querySelector('main')
  if(!main)return
  const queue=document.getElementById('queue')
  const eventName=id=>events.find(e=>e.id===id)?.name||T.event
  const workplaceName=id=>workplaces.find(w=>w.id===id)?.name||T.workplace

  const stamp=document.createElement('section')
  stamp.className='card'
  const savedAt=data.savedAt?new Date(data.savedAt):null
  const updated=savedAt&&Number.isFinite(savedAt.getTime())?'<small>'+escape(T.updated)+': '+escape(savedAt.toLocaleString(localeTag))+'</small>':''
  stamp.innerHTML='<h2>'+escape(T.operations)+'</h2>'+updated+'<p id="offlineActionStatus" class="ok" role="status"></p>'
  if(queue)main.insertBefore(stamp,queue);else main.append(stamp)

  const eventHtml=events.length?events.map(item=>'<article class="row" style="display:block"><strong>'+escape(item.name)+'</strong>'+(item.address?'<p>'+escape(item.address)+'</p>':'')+'<small>'+new Date(item.start_at).toLocaleString(localeTag)+' → '+new Date(item.end_at).toLocaleString(localeTag)+' · '+escape(item.status)+'</small></article>').join(''):empty('noEvents')
  const workplaceHtml=workplaces.length?workplaces.map(item=>'<article class="row" style="display:block"><strong>'+escape(item.name)+'</strong>'+(item.description?'<p>'+escape(item.description)+'</p>':'')+'</article>').join(''):empty('noWorkplaces')
  const shiftHtml=shifts.length?shifts.map(item=>'<article class="row" style="display:block"><strong>'+escape(item.role_name)+'</strong><small>'+new Date(item.scheduled_start).toLocaleString(localeTag)+' → '+new Date(item.scheduled_end).toLocaleString(localeTag)+' · '+escape(item.response_status||item.status)+'</small></article>').join(''):empty('noShifts')
  const emergencyHtml=emergency.length?emergency.map(item=>'<article class="row" style="display:block"><strong>'+escape(item.event_name)+' · '+escape(item.emergency_number)+'</strong>'+(item.event_address?'<p>'+escape(item.event_address)+'</p>':'')+(item.first_aid_contact?'<small>'+escape(C.firstAid)+': '+escape(item.first_aid_contact)+'</small>':'')+(item.security_contact?'<small>'+escape(C.security)+': '+escape(item.security_contact)+'</small>':'')+(item.assembly_point?'<p><strong>'+escape(C.assembly)+':</strong> '+escape(item.assembly_point)+'</p>':'')+(item.procedure?'<p style="white-space:pre-wrap">'+escape(item.procedure)+'</p>':'')+'</article>').join(''):empty('noEmergency')
  const briefingHtml=briefings.length?briefings.map(item=>'<article class="row" style="display:block"><strong>'+(item.kind==='personal'?escape(C.personal)+' · ':'')+escape(item.title)+' · v'+escape(item.version)+'</strong><p style="white-space:pre-wrap">'+escape(item.body)+'</p></article>').join(''):empty('noInstructions')
  const taskHtml=tasks.length?tasks.map(item=>'<article class="row" style="display:block"><strong>'+escape(item.title)+'</strong><small>'+escape(item.status)+'</small>'+(item.description?'<p style="white-space:pre-wrap">'+escape(item.description)+'</p>':'')+'</article>').join(''):empty('noTasks')
  const incidentHtml=incidents.length?incidents.map(item=>'<article class="row" style="display:block"><strong>'+escape(item.status)+(item.escalated_at&&!item.resolved_at?' · '+escape(C.escalated):'')+'</strong><p style="white-space:pre-wrap">'+escape(item.message)+'</p><small>'+new Date(item.created_at).toLocaleString(localeTag)+'</small></article>').join(''):empty('noHelp')
  const inventoryHtml=inventoryItems.length?inventoryItems.map(item=>{const outstanding=inventoryIssues.filter(issue=>issue.item_id===item.id).reduce((sum,issue)=>sum+Number(issue.outstanding_quantity||0),0);return '<article class="row" style="display:block"><strong>'+escape(item.name)+'</strong><small>'+escape(workplaceName(item.workplace_id))+' · '+escape(C.available)+' '+escape(item.available_quantity)+' · '+escape(C.issued)+' '+escape(item.issued_quantity)+' · '+escape(C.damaged)+' '+escape(item.damaged_quantity)+' · '+escape(C.missing)+' '+escape(item.missing_quantity)+(outstanding?' · '+escape(C.outstanding)+' '+escape(outstanding):'')+'</small></article>'}).join(''):empty('noInventory')

  const documentHtml=documents.map(item=>{
   let url
   try{url=URL.createObjectURL(item.blob)}catch{return ''}
   return '<article class="row" style="display:block"><strong>'+escape(item.event_name)+' · '+escape(item.title)+'</strong>'+(item.description?'<p>'+escape(item.description)+'</p>':'')+'<small>'+escape(item.file_name)+'</small><p><a href="'+escape(url)+'" download="'+escape(item.file_name)+'" style="color:#c4b5fd;font-weight:800">'+escape(C.openFile)+'</a></p></article>'
  }).join('')||empty('noDocuments')

  const sections=[
   section(T.events,eventHtml),
   section(T.workplaces,workplaceHtml),
   section(T.shifts,shiftHtml),
   section(T.emergency,emergencyHtml),
   section(T.documents,documentHtml),
   section(T.instructions,briefingHtml),
   section(T.tasks,taskHtml),
   section(T.help,incidentHtml),
   section(T.inventory,inventoryHtml),
  ]
  for(const item of sections){if(queue)main.insertBefore(item,queue);else main.append(item)}

  const checklistSection=section(T.checklists,'')
  const checklistHost=document.createElement('div')
  checklistSection.append(checklistHost)
  if(!checklists.length)checklistHost.innerHTML=empty('noChecklists')
  for(const checklist of checklists){
   const article=document.createElement('article');article.className='row';article.style.display='block'
   const title=document.createElement('strong');title.textContent=checklist.title+' · '+workplaceName(checklist.workplace_id)
   article.append(title)
   if(checklist.description){const p=document.createElement('p');p.textContent=checklist.description;article.append(p)}
   for(const point of rows(checklist.items)){
    const row=document.createElement('div');row.className='row'
    const label=document.createElement('span');label.textContent=(point.completed_at?'✓ ':'')+point.label
    const action=queuedButton(point.completed_at?A.reopen:A.complete,
     ()=>enqueue(userId,'checklist_item',{item_id:point.id,complete:!point.completed_at}),
     Boolean(point.requires_photo&&!point.completed_at))
    row.append(label,action);article.append(row)
   }
   checklistHost.append(article)
  }
  if(queue)main.insertBefore(checklistSection,queue);else main.append(checklistSection)

  const guestSection=section(T.guestlist,'')
  const guestHost=document.createElement('div');guestSection.append(guestHost)
  if(!guestlist.length)guestHost.innerHTML=empty('noGuestlist')
  for(const entry of guestlist){
   const row=document.createElement('div');row.className='row'
   const left=document.createElement('div')
   left.innerHTML='<strong>'+escape(entry.name)+'</strong><small>'+escape(eventName(entry.event_id))+' · '+escape(entry.entry_type)+' · '+escape(entry.spots_checked_in)+'/'+escape(entry.spots_total)+' '+escape(C.checkedIn)+'</small>'
   const action=queuedButton(A.guest,()=>enqueue(userId,'guestlist_checkin',{entry_id:entry.id,delta:1}),
    entry.spots_checked_in>=entry.spots_total)
   row.append(left,action);guestHost.append(row)
  }
  if(queue)main.insertBefore(guestSection,queue);else main.append(guestSection)

  const saleSection=section(T.sales,'')
  const saleHost=document.createElement('div');saleSection.append(saleHost)
  if(!saleItems.length)saleHost.innerHTML=empty('noSales')
  for(const item of saleItems){
   const article=document.createElement('article');article.className='row';article.style.display='block'
   const title=document.createElement('strong');title.textContent=item.name+' · '+euro(item.sale_price_cents)
   const meta=document.createElement('small');meta.textContent=eventName(item.event_id)+' · '+workplaceName(item.workplace_id)+' · '+item.available_quantity+' '+C.available
   const controls=document.createElement('div');controls.className='actions'
   for(const method of ['cash','card']){
    const action=queuedButton(A[method],()=>enqueue(userId,'sale',{item_id:item.id,quantity:1,payment_method:method}))
    controls.append(action)
   }
   article.append(title,meta,controls);saleHost.append(article)
  }
  if(queue)main.insertBefore(saleSection,queue);else main.append(saleSection)
 }
 run().catch(()=>{})
})()
