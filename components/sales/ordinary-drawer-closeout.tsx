'use client'

import {useId,useRef,useState,type FormEvent} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {withRequestDeadline} from '@/lib/request-deadline'
import {compareOwnCashCount,ownCashCountAmount} from '@/lib/sales/own-cash-count'
import {changeCopy,OrdinaryDrawerPlanner,type PlanOutcome} from './ordinary-drawer-planner'
import {exactDrawerChange,exactPlannedDrawer,type DrawerChange,parseDrawerListing,parseDrawerResult,type DrawerListing,type DrawerResult,type DrawerScope,type DrawerWindow} from '@/lib/sales/ordinary-drawer-closeout'

const copy={
 nl:['Kassa afsluiten','Kies een exact kasvenster voor Tokens of Merch. Alleen fysiek geteld cashgeld telt mee, geen bonnetjes of kaartbetalingen.','Kasvensters laden','Kasvenster','Kies een kasvenster','Bekijk telling','Deze eigen kassa is niet actief.','Er is geen kasvenster ingesteld voor deze selectie.','Er zijn cashbonnen zonder kasvenster. Die zitten niet in de telling.','Dit kasvenster loopt nog. Probeer opnieuw wanneer het afgelopen is.','Dit venster bevat niet-toegewezen cashbonnen. De telling kan niet worden bevestigd.','De lijst of telling is te groot om betrouwbaar te tonen.','De gegevens konden niet worden bevestigd. Bekijk de telling opnieuw voordat je iets opslaat.','Geboekte cash','Geteld startbedrag','Geteld eindbedrag','Vul euro’s en maximaal twee decimalen in, zonder duizendtallen. Vul 0 in als het bedrag echt nul is.','Ik heb één aparte lade geteld. Buiten de getoonde verkopen is er geen geld in- of uitgegaan.','Verwacht in de lade','Verschil: geteld min verwacht','Telling definitief bevestigen','Telling opgeslagen','Opgeslagen telling','Tokens','Merch'],
 en:['Close cash drawer','Select an exact drawer period for Tokens or Merchandise. Count physical cash only, not vouchers or card payments.','Load drawer periods','Drawer period','Select a drawer period','Review count','The own register is not active.','No drawer period has been configured for this selection.','Some cash receipts have no drawer period. They are not included in the count.','This drawer period is still open. Try again after it ends.','This period contains unassigned cash receipts. The count cannot be confirmed.','The list or count is too large to show reliably.','The result could not be verified. Review the count again before saving anything.','Recorded cash','Counted opening cash','Counted closing cash','Enter euros and up to two decimals, without thousands separators. Enter 0 only if the amount is actually zero.','I counted one separate drawer. No cash moved in or out apart from the sales shown.','Expected in drawer','Difference: counted minus expected','Confirm final count','Count saved','Saved count','Tokens','Merchandise'],
 fr:['Clôturer la caisse','Choisissez une période de caisse précise pour les jetons ou les produits dérivés. Comptez uniquement les espèces, pas les bons ni les paiements par carte.','Charger les périodes de caisse','Période de caisse','Choisir une période de caisse','Vérifier le comptage','La caisse interne n’est pas active.','Aucune période de caisse n’a été configurée pour cette sélection.','Certains reçus en espèces ne sont associés à aucune période. Ils sont exclus du comptage.','Cette période de caisse est encore ouverte. Réessayez après sa fermeture.','Cette période contient des reçus non attribués. Le comptage ne peut pas être confirmé.','La liste ou le comptage est trop volumineux pour être affiché de manière fiable.','Le résultat n’a pas pu être vérifié. Vérifiez à nouveau le comptage avant tout enregistrement.','Espèces enregistrées','Fonds compté à l’ouverture','Fonds compté à la clôture','Saisissez des euros avec deux décimales au maximum, sans séparateur de milliers. Saisissez 0 uniquement si le montant est réellement nul.','J’ai compté un seul tiroir distinct. Aucun mouvement d’espèces en dehors des ventes affichées.','Espèces attendues en caisse','Écart : compté moins attendu','Confirmer le comptage définitif','Comptage enregistré','Comptage enregistré','Jetons','Produits dérivés'],
 de:['Barkasse abschließen','Wähle einen genauen Kassenzeitraum für Token oder Merch. Zähle nur Bargeld, keine Bons oder Kartenzahlungen.','Kassenzeiträume laden','Kassenzeitraum','Kassenzeitraum wählen','Zählung prüfen','Die eigene Kasse ist nicht aktiv.','Für diese Auswahl ist kein Kassenzeitraum eingerichtet.','Einige Barbelege wurden keinem Kassenzeitraum zugeordnet. Sie sind in der Zählung nicht enthalten.','Dieser Kassenzeitraum ist noch offen. Versuche es nach Ablauf erneut.','Dieser Zeitraum enthält nicht zugeordnete Barbelege. Die Zählung kann nicht bestätigt werden.','Die Liste oder Zählung ist zu groß für eine zuverlässige Anzeige.','Das Ergebnis konnte nicht geprüft werden. Prüfe die Zählung erneut, bevor du etwas speicherst.','Gebuchtes Bargeld','Gezählter Anfangsbestand','Gezählter Endbestand','Gib Euro mit höchstens zwei Nachkommastellen ein, ohne Tausendertrennzeichen. Gib 0 nur ein, wenn der Betrag tatsächlich null ist.','Ich habe eine separate Kasse gezählt. Außer den gezeigten Verkäufen gab es keine Bargeldbewegungen.','Erwarteter Kassenbestand','Differenz: gezählt minus erwartet','Zählung endgültig bestätigen','Zählung gespeichert','Gespeicherte Zählung','Token','Merch'],
} as const
const reloadAfterChange={
 nl:'De lijst kon niet worden ververst. Laad de kasvensters opnieuw.',
 en:'The list could not be refreshed. Load the drawer periods again.',
 fr:'Impossible d’actualiser la liste. Rechargez les périodes de caisse.',
 de:'Die Liste konnte nicht aktualisiert werden. Lade die Kassenzeiträume erneut.',
} as const

type DrawerRpc=(name:'upt_own_register_admin_drawer_windows'|'upt_own_register_admin_drawer_count'|'upt_own_register_admin_plan_drawer'|'upt_own_register_admin_change_drawer',args:Record<string,string|number|boolean|null>)=>PromiseLike<{data:unknown;error:unknown}>

export function OrdinaryDrawerCloseout({scope,locale,names,rpc}:{
 scope:DrawerScope;locale:keyof typeof copy;names:Record<string,string>;rpc?:DrawerRpc
}){
 const text=copy[locale],id=useId(),lock=useRef(false)
 const [listing,setListing]=useState<DrawerListing|null>(null),[selection,select]=useState('')
 const [result,setResult]=useState<DrawerResult|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false)
 const [planPending,setPlanPending]=useState(false)
 const [edit,setEdit]=useState<'replace'|'cancel'|null>(null)
 const [changeNotice,setChangeNotice]=useState<'corrected'|'cancelled'|null>(null)
 const changeText=changeCopy[locale]
 const [opening,setOpening]=useState(''),[counted,setCounted]=useState(''),[isolated,setIsolated]=useState(false)
 const dateTime=new Intl.DateTimeFormat({nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'}[locale],{
  timeZone:'Europe/Brussels',dateStyle:'short',timeStyle:'short',
 })
 // Include each endpoint's UTC offset, so a period during the clock change is unambiguous.
 const endpoint=(time:string)=>{
  const instant=new Date(time)
  const offset=new Intl.DateTimeFormat('en',{timeZone:'Europe/Brussels',timeZoneName:'shortOffset'}).formatToParts(instant)
   .find(part=>part.type==='timeZoneName')?.value
  return dateTime.format(instant)+' '+(offset??'')
 }
 const money=(cents:number)=>new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'}).format(cents/100)
 const selected=listing?.status==='listed'?listing.windows.find(item=>item.id===selection):null
 const openingCents=ownCashCountAmount(opening),countedCents=ownCashCountAmount(counted)
 const comparison=result?.status==='ready'?compareOwnCashCount(result.bookedCents,opening,counted,isolated):null

 function clearCount(){setResult(null);setOpening('');setCounted('');setIsolated(false);setFailed(false)}
 async function request(work:()=>Promise<void>){
  if(lock.current)return
  lock.current=true;setBusy(true);setFailed(false)
  try{await work()}catch{setFailed(true)}finally{lock.current=false;setBusy(false)}
 }
 function sendRpc(name:Parameters<DrawerRpc>[0],args:Parameters<DrawerRpc>[1]){
  const reading=name==='upt_own_register_admin_drawer_windows'||args.p_command==='preview'
  return withRequestDeadline(reading?7000:12000,signal=>{
   if(rpc)return rpc(name,args)
   const client=createClient()
   const run=client.rpc.bind(client) as unknown as (...args:Parameters<DrawerRpc>)=>ReturnType<typeof client.rpc>
   return run(name,args).abortSignal(signal)
  })
 }
 async function call(name:Parameters<DrawerRpc>[0],args:Parameters<DrawerRpc>[1]){
  const response=await sendRpc(name,args)
  if(response.error)throw new Error('drawer_unavailable')
  return response.data
 }
 async function readListing(){
  const data=await call('upt_own_register_admin_drawer_windows',{
   p_event:scope.eventId,p_workplace:scope.workplaceId,
  })
  const next=parseDrawerListing(data,scope)
  if(!next)throw new Error('drawer_list_unavailable')
  return next
 }
 async function plan(window:DrawerWindow){
  if(lock.current)return 'unverified' as const
  lock.current=true;setBusy(true);setFailed(false)
  try{
   const response=await sendRpc('upt_own_register_admin_plan_drawer',{
    p_event:scope.eventId,p_workplace:window.workplaceId,p_station:window.station,p_window:window.id,p_start:window.startsAt,p_end:window.endsAt,
   })
   if(response.error){
    const code=typeof response.error==='object'?(response.error as {code?:unknown}).code:null
    if(code==='23P01'||code==='23505')return 'overlap' as const
    if(code==='22023'||code==='23514')return 'invalid' as const
    if(code==='42501')return 'unavailable' as const
    return 'unverified' as const
   }
   if(!exactPlannedDrawer(response.data,scope.eventId,window))return 'unverified' as const
   setListing(previous=>previous?.status==='listed'?{...previous,windows:[{...window,canChange:true},...previous.windows.filter(item=>item.id!==window.id)]}:previous)
   return 'saved' as const
  }finally{lock.current=false;setBusy(false)}
 }
 async function change(attempt:DrawerChange):Promise<PlanOutcome>{
  if(lock.current)return 'unverified'
  lock.current=true;setBusy(true);setFailed(false)
  const {original,requestId,replacement}=attempt
  try{
   const response=await sendRpc('upt_own_register_admin_change_drawer',{
    p_event:scope.eventId,p_workplace:original.workplaceId,p_station:original.station,p_window:original.id,
    p_change:requestId,p_start:replacement?.startsAt??null,p_end:replacement?.endsAt??null,p_confirmed:true,
   })
   if(response.error){
    const code=typeof response.error==='object'?(response.error as {code?:unknown}).code:null
    if(code==='23P01')return 'overlap'
    if(code==='22023'||code==='23514')return 'invalid'
    if(code==='55000'||code==='23505')return 'immutable'
    if(code==='42501')return 'unavailable'
    return 'unverified'
   }
   if(!exactDrawerChange(response.data,scope.eventId,attempt))return 'unverified'
   // The exact receipt confirms the change. A separate read failure must not make it retryable.
   setListing(null);setEdit(null);select('');clearCount()
   setChangeNotice(replacement?'corrected':'cancelled')
   try{
    setListing(await readListing())
   }catch{setFailed(true)}
   return 'saved'
  }finally{lock.current=false;setBusy(false)}
 }
 async function load(){
  await request(async()=>{
   clearCount();setListing(null);select('');setEdit(null);setChangeNotice(null)
   setListing(await readListing())
  })
 }
 async function preview(){
  if(!selected)return
  await request(async()=>{
   clearCount()
   const next=parseDrawerResult(await call('upt_own_register_admin_drawer_count',{
    p_command:'preview',p_event:scope.eventId,p_workplace:selected.workplaceId,p_station:selected.station,p_window:selected.id,
   }),scope.eventId,selected)
   if(!next)throw new Error('drawer_invalid_response')
   setResult(next)
  })
 }
 async function confirm(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(!selected||!comparison||openingCents===null||countedCents===null||result?.status!=='ready'||!isolated)return
  await request(async()=>{
   const requestId=crypto.randomUUID()
   // An interrupted response must not leave the confirm button active. A fresh preview reads
   // the saved result if the write succeeded and returns a fresh snapshot otherwise.
   setResult(null)
   const next=parseDrawerResult(await call('upt_own_register_admin_drawer_count',{
    p_command:'confirm',p_event:scope.eventId,p_workplace:selected.workplaceId,p_station:selected.station,p_window:selected.id,
    p_request:requestId,p_fingerprint:result.fingerprint,p_opening:openingCents,p_counted:countedCents,p_confirmed:true,
   }),scope.eventId,selected)
   if(next?.status!=='confirmed'||next.requestId!==requestId||next.openingCents!==openingCents||next.countedCents!==countedCents||
     next.receiptCount!==result.receiptCount||next.bookedCents!==result.bookedCents)throw new Error('drawer_unconfirmed')
   setResult(next)
  })
 }
 const status=result?.status
 const windowLabel=(item:DrawerWindow)=>(names[item.workplaceId]??item.workplaceId)+' · '+
  (item.station==='tokens'?text[23]:text[24])+' · '+endpoint(item.startsAt)+' → '+endpoint(item.endsAt)
 return <section className="space-y-3 rounded-xl border p-4" aria-labelledby={id+'-title'} aria-busy={busy} data-ordinary-drawer-closeout>
  <h2 id={id+'-title'} className="text-xl font-bold">{text[0]}</h2><p>{text[1]}</p>
  <button type="button" disabled={busy||planPending} onClick={load} className="rounded border px-3 py-2">{text[2]}</button>
  {listing?.status==='inactive'&&<p role="status">{text[6]}</p>}
  {listing?.status==='listed'&&listing.hasOrphans&&<p role="status">{text[8]}</p>}
  {listing?.status==='listed'&&!listing.windows.length&&<p role="status" data-drawer-empty>{text[7]}</p>}
  {listing?.status==='listed'&&listing.windows.length>0&&<div className="flex flex-col items-start gap-2 sm:flex-row sm:items-end">
   <label className="grid w-full min-w-0 gap-1 sm:w-auto">{text[3]}<select value={selection} disabled={busy||planPending||Boolean(edit)} className="w-full min-w-0 rounded border bg-background p-2"
    onChange={event=>{if(!lock.current){select(event.target.value);clearCount()}}}>
    <option value="" disabled>{text[4]}</option>{listing.windows.map(item=><option key={item.id} value={item.id}>
     {windowLabel(item)}
    </option>)}
   </select></label>
   <button type="button" className="rounded border px-3 py-2" onClick={preview} disabled={!selected||busy||planPending||Boolean(edit)}>{text[5]}</button>
  </div>}
  {selected?.canChange&&!edit&&<div className="flex flex-wrap gap-2">
   <button type="button" className="rounded border px-3 py-2" disabled={busy||planPending} data-drawer-change="replace" onClick={()=>{clearCount();setChangeNotice(null);setEdit('replace')}}>{changeText[0]}</button>
   <button type="button" className="rounded border px-3 py-2" disabled={busy||planPending} data-drawer-change="cancel" onClick={()=>{clearCount();setChangeNotice(null);setEdit('cancel')}}>{changeText[1]}</button>
  </div>}
  {listing?.status==='listed'&&<OrdinaryDrawerPlanner key={edit&&selected?edit+':'+selected.id:'plan'} desks={listing.desks}
   locale={locale} names={names} busy={busy} plan={plan} onPending={setPlanPending}
   edit={edit&&selected?{mode:edit,original:selected,label:windowLabel(selected),submit:change,back:()=>setEdit(null)}:undefined}/>}
  {changeNotice&&<p role="status" data-drawer-change-notice={changeNotice}>{changeText[changeNotice==='corrected'?7:8]}</p>}
  {status==='window-open'&&<p role="status">{text[9]}</p>}
  {status==='unattributed-history'&&<p role="alert">{text[10]}</p>}
  {(listing?.status==='limit-exceeded'||status==='limit-exceeded')&&<p role="alert">{text[11]}</p>}
  {failed&&<p role="alert">{changeNotice&&!listing?reloadAfterChange[locale]:text[12]}</p>}
  {result?.status==='ready'&&<form className="space-y-3" onSubmit={confirm}>
   <fieldset disabled={busy} className="space-y-2">
    <legend>{text[13]}: <strong>{money(result.bookedCents)}</strong></legend>
    <p id={id+'-amount-help'}>{text[16]}</p>
    <div className="grid gap-2 sm:grid-cols-2">
     <label>{text[14]}<input inputMode="decimal" required aria-invalid={Boolean(opening)&&openingCents===null}
      className="block w-full rounded border p-2" aria-describedby={id+'-amount-help'} value={opening} onChange={event=>setOpening(event.target.value)}/></label>
     <label>{text[15]}<input inputMode="decimal" required aria-invalid={Boolean(counted)&&countedCents===null}
      className="block w-full rounded border p-2" aria-describedby={id+'-amount-help'} value={counted} onChange={event=>setCounted(event.target.value)}/></label>
    </div>
    <label className="flex items-start gap-2"><input type="checkbox" required checked={isolated} onChange={event=>setIsolated(event.target.checked)}/>{text[17]}</label>
    {comparison&&<div aria-live="polite"><p>{text[18]}: {money(comparison.expectedCents)}</p><p>{text[19]}: {money(comparison.differenceCents)}</p></div>}
    <button disabled={!comparison} className="rounded border px-3 py-2 font-bold">{text[20]}</button>
   </fieldset>
  </form>}
  {result?.status==='confirmed'&&<div role="status" className="space-y-1">
   <h3 className="font-bold">{text[21]}</h3>
   <p>{text[22]}: {endpoint(result.confirmedAt)}</p>
   <p>{text[13]}: {money(result.bookedCents)}</p>
   <p>{text[14]}: {money(result.openingCents)}</p>
   <p>{text[15]}: {money(result.countedCents)}</p>
   <p>{text[19]}: {money(result.differenceCents)}</p>
  </div>}
 </section>
}
