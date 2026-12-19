"use client"
import {useCallback,useEffect,useRef,useState} from "react"
import {withRequestDeadline} from "@/lib/request-deadline"
import {readBookingNoteChoices,type BookingNoteChoice} from "@/lib/administration/booking-note-choices"
import {operationalClock} from "@/lib/events/operational-clock"
import type {SupportedUiLocale} from "@/lib/locale-preferences"
const labels={
 nl:{title:"Interne boekingsnotities wijzigen",id:"Boeking-ID",load:"Boeking ophalen",notes:"Nieuwe interne notities",save:"Bevestigen en opslaan",cancel:"Annuleren",success:"Notities opgeslagen.",error:"De wijziging kon niet worden uitgevoerd. Herlaad de boeking.",locked:"Geannuleerde boekingen zijn vergrendeld.",choose:"Kies een artiestenboeking",refresh:"Boekingen laden",audit:"Recente wijzigingen",before:"Vorige lengte",after:"Nieuwe lengte",changed:"Gewijzigd",preview:"Wijziging controleren",unchanged:"Geen wijzigingen",instruction:"Wat moet AI aan deze notities aanpassen?",generate:"AI-voorstel maken",proposed:"AI-voorstel klaar. Controleer vóór opslaan.",conflict:"Deze boeking werd ondertussen gewijzigd. Laad de nieuwste versie.",reload:"Opnieuw laden",draft:"Niet-opgeslagen wijzigingen",discard:"Wijzigingen wissen",leave:"Niet-opgeslagen wijzigingen verliezen?",added:"Toegevoegde regels",removed:"Verwijderde regels",sensitive:"Gevoelige gegevens of opdrachten zijn niet toegestaan in AI-notities.",search:"Zoek artiest",next:"Volgende",previous:"Vorige"},
 fr:{title:"Modifier les notes internes",id:"Identifiant de réservation",load:"Charger la réservation",notes:"Nouvelles notes internes",save:"Confirmer et enregistrer",cancel:"Annuler",success:"Notes enregistrées.",error:"Modification impossible. Rechargez la réservation.",locked:"Les réservations annulées sont verrouillées.",choose:"Choisir une réservation",refresh:"Charger les réservations",audit:"Modifications récentes",before:"Longueur précédente",after:"Nouvelle longueur",changed:"Modifié",preview:"Vérifier la modification",unchanged:"Aucune modification",instruction:"Quelle modification proposer ?",generate:"Générer une proposition IA",proposed:"Proposition prête. Vérifiez avant de sauvegarder.",conflict:"Cette réservation a changé. Rechargez la version actuelle.",reload:"Recharger",draft:"Modifications non enregistrées",discard:"Annuler les modifications",leave:"Abandonner les modifications non enregistrées ?",added:"Lignes ajoutées",removed:"Lignes supprimées",sensitive:"Les données ou instructions sensibles ne sont pas autorisées dans les notes IA.",search:"Rechercher un artiste",next:"Suivant",previous:"Précédent"},
 en:{title:"Edit internal booking notes",id:"Booking ID",load:"Load booking",notes:"New internal notes",save:"Confirm and save",cancel:"Cancel",success:"Notes saved.",error:"Update failed. Reload the booking.",locked:"Cancelled bookings are locked.",choose:"Choose an artist booking",refresh:"Load bookings",audit:"Recent changes",before:"Previous length",after:"New length",changed:"Changed",preview:"Review changes",unchanged:"No changes",instruction:"What should AI change in these notes?",generate:"Generate AI proposal",proposed:"Proposal ready. Review before saving.",conflict:"This booking changed. Reload the latest version.",reload:"Reload",draft:"Unsaved changes",discard:"Discard changes",leave:"Discard unsaved changes?",added:"Added lines",removed:"Removed lines",sensitive:"Sensitive data or instructions are not allowed in AI notes.",search:"Search artist",next:"Next",previous:"Previous"},
 de:{title:"Interne Buchungsnotizen ändern",id:"Buchungs-ID",load:"Buchung laden",notes:"Neue interne Notizen",save:"Bestätigen und speichern",cancel:"Abbrechen",success:"Notizen gespeichert.",error:"Änderung fehlgeschlagen. Buchung neu laden.",locked:"Stornierte Buchungen sind gesperrt.",choose:"Künstlerbuchung auswählen",refresh:"Buchungen laden",audit:"Letzte Änderungen",before:"Vorherige Länge",after:"Neue Länge",changed:"Geändert",preview:"Änderung prüfen",unchanged:"Keine Änderungen",instruction:"Was soll die KI an diesen Notizen ändern?",generate:"KI-Vorschlag erstellen",proposed:"Vorschlag bereit. Vor dem Speichern prüfen.",conflict:"Diese Buchung wurde geändert. Neu laden.",reload:"Neu laden",draft:"Ungespeicherte Änderungen",discard:"Änderungen verwerfen",leave:"Ungespeicherte Änderungen verwerfen?",added:"Hinzugefügte Zeilen",removed:"Entfernte Zeilen",sensitive:"Sensible Daten oder Anweisungen sind in KI-Notizen nicht erlaubt.",search:"Künstler suchen",next:"Weiter",previous:"Zurück"}
} as const
const proposalUnavailable={
 nl:"Geen AI-voorstel ontvangen. Je notities zijn behouden. Probeer opnieuw.",
 fr:"Aucune proposition IA reçue. Vos notes sont conservées. Réessayez.",
 en:"No AI proposal received. Your notes are unchanged. Try again.",
 de:"Kein KI-Vorschlag erhalten. Deine Notizen sind unverändert. Versuche es erneut.",
} as const
const uncertainCopy={
 nl:"Opslaan niet bevestigd. Controleer de huidige boeking voordat je opnieuw opslaat.",
 en:"Saving was not confirmed. Check the current booking before saving again.",
 fr:"Enregistrement non confirmé. Vérifiez la réservation actuelle avant de réessayer.",
 de:"Speichern nicht bestätigt. Prüfe die aktuelle Buchung, bevor du erneut speicherst.",
} as const
const refreshError={
 nl:"Notities opgeslagen, maar de boeking kon niet opnieuw worden geladen.",
 en:"Notes saved, but the booking could not be reloaded.",
 fr:"Notes enregistrées, mais la réservation n’a pas pu être rechargée.",
 de:"Notizen gespeichert, aber die Buchung konnte nicht erneut geladen werden.",
} as const
const checkedCopy={
 nl:"Opgeslagen notities gecontroleerd. Er is niets opnieuw verstuurd.",
 en:"Saved notes verified. Nothing was sent again.",
 fr:"Notes enregistrées vérifiées. Rien n’a été renvoyé.",
 de:"Gespeicherte Notizen geprüft. Nichts wurde erneut gesendet.",
} as const
const auditUnavailable={
 nl:"Recente wijzigingen konden niet worden geladen.",
 fr:"Impossible de charger les modifications récentes.",
 en:"Recent changes could not be loaded.",
 de:"Die letzten Änderungen konnten nicht geladen werden.",
} as const
const notesPath="/api/administration/assistant/booking-notes"
const bookingPath=(id:string)=>notesPath+"?bookingId="+encodeURIComponent(id)
const jsonWithin=<T,>(url:string,timeout:number,init?:RequestInit,parentSignal?:AbortSignal)=>withRequestDeadline(timeout,async signal=>{
 const response=await fetch(url,{cache:"no-store",...init,signal})
 const payload=await response.json().catch(()=>null) as T|null
 return {response,payload}
},parentSignal)
type AuditEntry={id:string;actor_id:string|null;changed_at:string;previous_length:number;new_length:number}
const editableNotes=(value:string|null)=>(value??"").split("\n").filter(line=>!/^\[\d{4}-\d{2}-\d{2}T.*\] \[(email_sent|reply_received|follow_up)\] \[[0-9a-f-]{36}\] /.test(line)).join("\n")
type Booking={id:string;artist_name:string;status:string;internal_notes:string|null}
type BookingRead={booking?:Booking;audit?:AuditEntry[]|null}
function verifiedBooking(payload:BookingRead|null,id:string){
 const row=payload?.booking
 return row?.id===id&&typeof row.artist_name==="string"&&typeof row.status==="string"&&
  (row.internal_notes===null||typeof row.internal_notes==="string")?row:null
}
const auditRows=(payload:BookingRead|null)=>Array.isArray(payload?.audit)&&
 payload.audit.every(entry=>entry&&typeof entry.id==="string"&&typeof entry.changed_at==="string"&&
  Number.isFinite(Date.parse(entry.changed_at))&&[entry.previous_length,entry.new_length].every(n=>Number.isSafeInteger(n)&&n>=0))
 ?payload.audit:null

export function AdministrationAiBookingNotes({locale,initialBookingId,lockedBooking=false}:{locale:SupportedUiLocale;initialBookingId?:string;lockedBooking?:boolean}){
 const t=labels[locale]
 const [id,setId]=useState(initialBookingId??"")
 const [manualId,setManualId]=useState(initialBookingId??"")
 const [booking,setBooking]=useState<Booking|null>(null)
 const [audit,setAudit]=useState<AuditEntry[]|null>(null)
 const [choices,setChoices]=useState<BookingNoteChoice[]>([])
 const [search,setSearch]=useState("")
 const [page,setPage]=useState(0)
 const [hasMore,setHasMore]=useState(false)
 const [notes,setNotes]=useState("")
 const [instruction,setInstruction]=useState("")
 const [busy,setBusy]=useState(false)
 const [feedback,setFeedback]=useState("")
 const [conflict,setConflict]=useState(false)
 const [unconfirmed,setUnconfirmed]=useState(false)
 const [savedRefreshPending,setSavedRefreshPending]=useState(false)
 const proposalRef=useRef<AbortController|null>(null)
 useEffect(()=>()=>{proposalRef.current?.abort();proposalRef.current=null},[])
 const busyRef=useRef(false)
 const initialLoadRef=useRef<string|null>(null)
 const selectionRef=useRef(initialBookingId??"")
 const requestRef=useRef(0)
 const listRequestRef=useRef(0)
 const hasDraft=Boolean(booking&&notes!==editableNotes(booking.internal_notes))
 const originalLines=booking?editableNotes(booking.internal_notes).split("\n"):[]
 const draftLines=notes.split("\n")
 const lineChanges=(source:string[],target:string[])=>{
  const remaining=new Map<string,number>()
  for(const line of source)if(line)remaining.set(line,(remaining.get(line)??0)+1)
  return target.filter(line=>{if(!line)return false;const count=remaining.get(line)??0;if(count){remaining.set(line,count-1);return false}return true})
 }
 const addedLines=lineChanges(originalLines,draftLines)
 const removedLines=lineChanges(draftLines,originalLines)
 function mayLeave(){return !hasDraft||window.confirm(t.leave)}
 function chooseBooking(targetId:string){
  if(busyRef.current||busy||targetId===id)return
  if(!mayLeave())return
  ++requestRef.current;selectionRef.current=targetId;setId(targetId);setManualId(targetId);setBooking(null);setNotes("");setInstruction("");setConflict(false);setUnconfirmed(false);setSavedRefreshPending(false)
  if(targetId)void load(targetId)
 }
 const load=useCallback(async (targetId:string,draft?:{before:string|null;requested:string})=>{
  if(busyRef.current)return
  busyRef.current=true
  const requestId=++requestRef.current
  const loadError=savedRefreshPending?refreshError[locale]:t.error
  selectionRef.current=targetId
  setBusy(true);setFeedback("")
  try{
   const {response,payload}=await jsonWithin<BookingRead>(bookingPath(targetId),8000)
   if(selectionRef.current!==targetId||requestRef.current!==requestId)return
   const row=verifiedBooking(payload,targetId)
   if(!response.ok||!row){setFeedback(loadError);return}
   if(draft){
    const shown=editableNotes(row.internal_notes)
    if(row.status==="cancelled"||row.internal_notes!==draft.before&&shown!==draft.requested){
     setConflict(true);setUnconfirmed(false);setFeedback(t.conflict);return
    }
    setBooking(row);setAudit(auditRows(payload));setUnconfirmed(false)
    if(shown===draft.requested)setFeedback(checkedCopy[locale])
    return
   }
   setBooking(row)
   setConflict(false);setUnconfirmed(false);setSavedRefreshPending(false)
   setAudit(auditRows(payload))
   setNotes(editableNotes(row.internal_notes))
  }catch{if(selectionRef.current===targetId&&requestRef.current===requestId)setFeedback(loadError)}finally{busyRef.current=false;setBusy(false)}
 },[locale,t.conflict,t.error,savedRefreshPending])
 useEffect(()=>{if(initialBookingId&&initialLoadRef.current!==initialBookingId&&/^[0-9a-f-]{36}$/i.test(initialBookingId)){initialLoadRef.current=initialBookingId;queueMicrotask(()=>{void load(initialBookingId)})}},[initialBookingId,load])
 async function reloadAudit(targetId:string){
  if(busyRef.current||busy)return
  busyRef.current=true
  setBusy(true)
  try{
   const {response,payload}=await jsonWithin<BookingRead>(bookingPath(targetId),8000)
   if(selectionRef.current===targetId&&response.ok&&verifiedBooking(payload,targetId))
    setAudit(auditRows(payload))
  }catch{/* Keep the existing warning and draft; another explicit retry is safe. */}
  finally{busyRef.current=false;setBusy(false)}
 }
 async function listBookings(nextPage=0){
  if(busy||busyRef.current)return
  busyRef.current=true
  const listRequestId=++listRequestRef.current
  const query=search.trim()
  setBusy(true);setFeedback("")
  try{
   const {response,payload}=await jsonWithin<unknown>(notesPath+"?search="+encodeURIComponent(query)+"&page="+nextPage,8000)
   if(listRequestId!==listRequestRef.current)return
   const confirmed=response.ok?readBookingNoteChoices(payload,nextPage):null
   if(!confirmed){setFeedback(t.error);return}
   setChoices(confirmed.rows);setPage(nextPage);setHasMore(confirmed.hasMore)
  }catch{if(listRequestId===listRequestRef.current)setFeedback(t.error)}finally{busyRef.current=false;setBusy(false)}
 }
 async function propose(){
  if(!booking||busy||busyRef.current||conflict||unconfirmed||!instruction.trim())return
  if(!mayLeave())return
  const targetId=booking.id
  const requestId=++requestRef.current
  const proposal=new AbortController()
  proposalRef.current=proposal;busyRef.current=true
  setBusy(true);setFeedback("")
  try{
   const {response,payload}=await jsonWithin<{notes?:string;expectedNotes?:string|null;unchanged?:boolean;bookingId?:string}>(notesPath+"/propose",20000,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId:booking.id,expectedNotes:booking.internal_notes,instruction,locale}),
   },proposal.signal)
   if(selectionRef.current!==targetId||requestRef.current!==requestId)return
   if(response.status===409){setConflict(true);setFeedback(t.conflict);return}
   if(response.status===422){setFeedback(t.sensitive);return}
   if(response.status>=500){setFeedback(proposalUnavailable[locale]);return}
   if(!response.ok||typeof payload?.notes!=="string"||payload.bookingId!==targetId||payload.expectedNotes!==booking.internal_notes){setFeedback(t.error);return}
   setNotes(payload.notes);setFeedback(payload.unchanged?t.unchanged:t.proposed)
  }catch{
   if(!proposal.signal.aborted&&selectionRef.current===targetId&&requestRef.current===requestId)setFeedback(t.error)
  }finally{
   if(proposalRef.current===proposal){proposalRef.current=null;busyRef.current=false;setBusy(false)}
  }
 }
 async function save(){
  if(!booking||busy||busyRef.current||conflict||unconfirmed||booking.status==="cancelled")return
  const targetId=booking.id
  const requestId=++requestRef.current
  const current=()=>selectionRef.current===targetId&&requestRef.current===requestId
  busyRef.current=true
  setBusy(true);setFeedback("")
  try{
   const {response,payload}=await jsonWithin<{saved?:boolean;unchanged?:boolean;bookingId?:string}>(notesPath,20000,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId:targetId,expectedNotes:booking.internal_notes,notes,confirmed:true}),
   })
   if(!current())return
   if(response.status===409){setConflict(true);setFeedback(t.conflict);return}
   if(!response.ok&&response.status<500){setFeedback(t.error);return}
   if(response.ok&&payload?.bookingId===targetId&&payload.unchanged===true&&payload.saved===false){setFeedback(t.unchanged);return}
   if(!response.ok||payload?.bookingId!==targetId||payload.saved!==true)throw new Error()
   // A confirmed save is distinct from a subsequent view refresh.
   setBooking(null);setNotes("");setInstruction("");setAudit(null);setSavedRefreshPending(true);setFeedback(t.success)
   try{
    const {response,payload}=await jsonWithin<BookingRead>(bookingPath(targetId),8000)
    if(!current())return
    const row=verifiedBooking(payload,targetId)
    if(response.ok&&row){
     setBooking(row);setNotes(editableNotes(row.internal_notes));setAudit(auditRows(payload));setSavedRefreshPending(false)
    }
   }catch{/* Leave the confirmed save visible and offer a read-only retry. */}
  }catch{if(current())setUnconfirmed(true)}
  finally{busyRef.current=false;setBusy(false)}
 }
 return <section className="space-y-3 rounded-2xl border bg-card p-5">
  <h2 className="text-lg font-semibold">{t.title}</h2>
  {!lockedBooking&&<>
  <form onSubmit={event=>{event.preventDefault();void listBookings(0)}} className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-sm">{t.search}<input value={search} maxLength={80} onChange={event=>setSearch(event.target.value)} className="mt-1 w-full rounded-lg border bg-background p-2"/></label><button type="submit" disabled={busy} className="rounded-lg border px-3 py-2 text-sm">{t.refresh}</button></form>
  <div className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-sm">{t.choose}<select disabled={busy} value={choices.some(item=>item.id===id)?id:""} onChange={event=>chooseBooking(event.target.value)} className="mt-1 w-full rounded-lg border bg-background p-2"><option value="">{t.choose}</option>{choices.map(item=><option key={item.id} value={item.id}>{item.artist_name} · {item.status}</option>)}</select></label><button type="button" disabled={busy||page===0} onClick={()=>void listBookings(page-1)} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{t.previous}</button><button type="button" disabled={busy||!hasMore} onClick={()=>void listBookings(page+1)} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{t.next}</button></div>
  <form onSubmit={event=>{event.preventDefault();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(manualId)){setFeedback(t.error);return}if(mayLeave()){setId(manualId);void load(manualId)}}} className="flex flex-wrap gap-2">
   <label className="min-w-0 flex-1 text-sm">{t.id}<input disabled={busy} value={manualId} onChange={event=>setManualId(event.target.value)} required maxLength={36} className="mt-1 w-full rounded-lg border bg-background p-2"/></label>
   <button type="submit" disabled={busy} className="self-end rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{t.load}</button>
  </form>
  </>}
  {lockedBooking&&!booking&&!savedRefreshPending&&initialBookingId&&<button type="button" disabled={busy} onClick={()=>void load(initialBookingId)} className="rounded-lg border px-3 py-2 text-sm">{t.reload}</button>}
  {booking&&<div className="space-y-3 rounded-xl border p-3">
   <p className="font-semibold">{booking.artist_name}</p>
   {booking.status==="cancelled"?<p role="alert">{t.locked}</p>:<>
    {notes!==editableNotes(booking.internal_notes)&&<p role="status" className="text-xs font-semibold text-amber-600">{t.draft}</p>}
    {(conflict||unconfirmed)&&<div role="alert" className="flex flex-wrap items-center gap-2"><p>{unconfirmed?uncertainCopy[locale]:t.conflict}</p><button type="button" disabled={busy} onClick={()=>{if(unconfirmed)void load(booking.id,{before:booking.internal_notes,requested:notes});else if(mayLeave())void load(booking.id)}} className="rounded-lg border px-3 py-2 text-sm">{t.reload}</button></div>}
    <label className="block text-sm">{t.instruction}<textarea rows={2} readOnly={busy} maxLength={1000} value={instruction} onChange={event=>setInstruction(event.target.value)} className="mt-1 w-full rounded-lg border bg-background p-2"/></label><button type="button" disabled={busy||conflict||unconfirmed||instruction.trim().length<5} onClick={()=>void propose()} className="rounded-lg border border-violet-500 px-3 py-2 text-sm disabled:opacity-50">{t.generate}</button>
    <label className="block text-sm">{t.notes}<textarea aria-label={t.notes} readOnly={busy} rows={5} maxLength={5000} value={notes} onChange={event=>setNotes(event.target.value)} className="mt-1 w-full rounded-lg border bg-background p-2"/></label>
    <div className="rounded-lg border p-3 text-sm"><p className="font-semibold">{t.preview}</p><p className="text-xs">{t.added}: {addedLines.length} · {t.removed}: {removedLines.length}</p><p className="whitespace-pre-wrap break-words text-muted-foreground">{editableNotes(booking.internal_notes)||"—"}</p><hr className="my-2"/><p className="whitespace-pre-wrap break-words">{notes||"—"}</p></div>
    <div className="flex flex-wrap gap-2"><button type="button" disabled={busy||conflict||unconfirmed||notes===editableNotes(booking.internal_notes)} onClick={()=>void save()} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{t.save}</button><button type="button" disabled={busy} onClick={()=>{setNotes(editableNotes(booking.internal_notes));setInstruction("");setFeedback("")}} className="rounded-lg border px-3 py-2 text-sm">{t.discard}</button><button type="button" disabled={busy} onClick={()=>{if(mayLeave()){setBooking(null);setNotes("");setInstruction("")}}} className="rounded-lg border px-3 py-2 text-sm">{t.cancel}</button></div>
   </>}
  </div>}
  {savedRefreshPending&&<button type="button" disabled={busy} onClick={()=>void load(id)} className="rounded-lg border px-3 py-2 text-sm">{t.reload}</button>}
  {booking&&audit===null&&<div role="alert" className="flex flex-wrap items-center gap-2"><p>{auditUnavailable[locale]}</p><button type="button" disabled={busy} onClick={()=>void reloadAudit(booking.id)} className="rounded-lg border px-3 py-2 text-sm">{t.reload}</button></div>}
  {booking&&audit&&audit.length>0&&<section className="space-y-2 rounded-xl border p-3"><h3 className="font-semibold">{t.audit}</h3><ol className="space-y-1 text-xs">{audit.map(entry=><li key={entry.id}><time dateTime={entry.changed_at}>{operationalClock(entry.changed_at,locale)}</time> · {t.before}: {entry.previous_length} · {t.after}: {entry.new_length}</li>)}</ol></section>}
  {feedback&&<p role="status" className="text-sm">{feedback}</p>}
 </section>
}
