"use client"
import {verifiedImportReceipt} from '@/lib/administration/import-receipt'
import {readLocalCsvFile,unreadableLocalCsv} from "@/lib/administration/local-csv-file"
import {withRequestDeadline} from '@/lib/request-deadline'
import {useEffect,useRef,useState,type ChangeEvent} from "react"
import {useRouter} from "next/navigation"
import {validateTicketSalesCsv} from "@/lib/administration/ticket-import"
import type {SupportedUiLocale} from "@/lib/locale-preferences"
const copy={
 nl:{title:"Ticketverkoop importeren",event:"Evenement",source:"Verkoopkanaal",file:"CSV-bestand (max. 2 MB)",valid:"Bestand gecontroleerd",invalid:"Controleer de kolommen, unieke verkoop-ID’s, evenement, EUR-bedragen en tijdstippen met tijdzone.",sales:"Verkoopregels",tickets:"Tickets",gross:"Bruto omzet",intro:"Identieke verkopen worden overgeslagen. Afwijkende duplicaten blokkeren de hele import. Gebruik bij elke import dezelfde kanaalnaam.",empty:"Selecteer een evenement en een CSV-bestand.",error:"Import mislukt. Controleer het bestand en je toegang en probeer opnieuw.",save:"Verkopen opslaan",busy:"Bezig met opslaan…",saved:"Opgeslagen",skipped:"Duplicaten overgeslagen",template:"CSV-voorbeeld downloaden",conflict:"Een verkoop bestaat al met andere gegevens. Er is niets opgeslagen."},
 fr:{title:"Importer les ventes de billets",event:"Événement",source:"Canal de vente",file:"Fichier CSV (max. 2 Mo)",valid:"Fichier vérifié",invalid:"Vérifiez les colonnes, identifiants uniques, événement, montants EUR et dates avec fuseau horaire.",sales:"Ventes",tickets:"Billets",gross:"Recettes brutes",intro:"Les doublons identiques sont ignorés. Un doublon différent annule tout l’import. Utilisez toujours le même nom de canal.",empty:"Choisissez un événement et un fichier CSV.",error:"Échec de l’import. Vérifiez le fichier et vos droits puis réessayez.",save:"Enregistrer les ventes",busy:"Enregistrement…",saved:"Enregistrées",skipped:"Doublons ignorés",template:"Télécharger un exemple CSV",conflict:"Une vente existe avec des données différentes. Aucune donnée enregistrée."},
 en:{title:"Import ticket sales",event:"Event",source:"Sales channel",file:"CSV file (max 2 MB)",valid:"File checked",invalid:"Check columns, unique sale IDs, event, EUR amounts and timestamps with time zones.",sales:"Sales rows",tickets:"Tickets",gross:"Gross revenue",intro:"Identical sales are skipped. Conflicting duplicates reject the entire import. Keep the same channel name for every import.",empty:"Select an event and a CSV file.",error:"Import failed. Check the file and your access, then retry.",save:"Save sales",busy:"Saving…",saved:"Saved",skipped:"Duplicates skipped",template:"Download CSV example",conflict:"A sale exists with different data. Nothing was saved."},
 de:{title:"Ticketverkäufe importieren",event:"Veranstaltung",source:"Verkaufskanal",file:"CSV-Datei (max. 2 MB)",valid:"Datei geprüft",invalid:"Spalten, eindeutige Verkaufs-IDs, Veranstaltung, EUR-Beträge und Zeitstempel mit Zeitzone prüfen.",sales:"Verkäufe",tickets:"Tickets",gross:"Bruttoumsatz",intro:"Identische Verkäufe werden übersprungen. Abweichende Duplikate brechen den Import ab. Immer denselben Kanalnamen verwenden.",empty:"Veranstaltung und CSV-Datei auswählen.",error:"Import fehlgeschlagen. Datei und Berechtigungen prüfen und erneut versuchen.",save:"Verkäufe speichern",busy:"Wird gespeichert…",saved:"Gespeichert",skipped:"Duplikate übersprungen",template:"CSV-Beispiel herunterladen",conflict:"Ein Verkauf existiert mit anderen Daten. Nichts wurde gespeichert."},
} as const
const recovery={
 nl:{unknown:'Ticketverkoop opslaan is niet bevestigd. Controleer het overzicht of probeer opnieuw met precies dezelfde gegevens.',retry:'Opnieuw proberen met dezelfde gegevens',confirm:'Dezelfde ticketverkoop opnieuw aanbieden?',reset:'Andere import kiezen',check:'Controleer eerst het overzicht voordat je andere verkoopgegevens importeert.'},
 fr:{unknown:'L’import des ventes n’est pas confirmé. Vérifiez le récapitulatif ou réessayez avec exactement les mêmes données.',retry:'Réessayer avec les mêmes données',confirm:'Soumettre à nouveau les mêmes ventes ?',reset:'Choisir un autre import',check:'Vérifiez le récapitulatif avant d’importer d’autres ventes.'},
 en:{unknown:'Ticket import was not confirmed. Check the overview or retry with exactly the same details.',retry:'Retry with the same details',confirm:'Submit exactly the same ticket sales again?',reset:'Choose another import',check:'Check the overview before importing different sales.'},
 de:{unknown:'Der Ticketimport ist nicht bestätigt. Prüfe die Übersicht oder versuche es mit genau denselben Angaben erneut.',retry:'Mit denselben Angaben erneut versuchen',confirm:'Genau dieselben Ticketverkäufe erneut übermitteln?',reset:'Anderen Import wählen',check:'Prüfe die Übersicht, bevor du andere Verkäufe importierst.'},
} as const
const missingEvent={
 nl:'Kies een beschikbaar evenement om te importeren.',
 fr:'Choisissez un événement disponible pour importer les ventes.',
 en:'Choose an available event to import sales.',
 de:'Wähle eine verfügbare Veranstaltung für den Import aus.',
} as const
const definitiveRejection=new Set(['forbidden','invalid_file','file_too_large','invalid_target','invalid_rows','access_denied'])

export default function TicketImportPreview({events,locale}:{events:{id:string;name:string}[];locale:SupportedUiLocale}){
 const t=copy[locale],safe=recovery[locale],router=useRouter(),revision=useRef(0),working=useRef(false),inputRef=useRef<HTMLInputElement|null>(null)
 const [eventId,setEventId]=useState(events[0]?.id??""),[source,setSource]=useState("eventix")
 const [csv,setCsv]=useState<string|null>(null),[file,setFile]=useState<File|null>(null)
 const [feedback,setFeedback]=useState(""),[busy,setBusy]=useState(false),[unconfirmed,setUnconfirmed]=useState(false)
 const eventAvailable=events.some(event=>event.id===eventId)
 const firstEvent=events[0]?.id??""
 const result=csv!==null&&eventAvailable?validateTicketSalesCsv(csv,eventId):null
 const reading=useRef<AbortController|null>(null)
 // The old input is remounted for a confirmed catalogue change. Do not
 // repurpose a draft for another event or lose an unconfirmed request.
 if(!eventAvailable&&!busy&&!unconfirmed&&eventId!==firstEvent){
  setEventId(firstEvent);setFile(null);setCsv(null);setFeedback("")
 }
 useEffect(()=>()=>{reading.current?.abort()},[eventId])
 function clearFile(){
  revision.current++;reading.current?.abort()
  setFile(null);setCsv(null);setFeedback("")
  if(inputRef.current)inputRef.current.value=""
 }
 async function onFileChange(e:ChangeEvent<HTMLInputElement>){
  reading.current?.abort()
  const input=e.currentTarget,chosen=input.files?.[0],version=++revision.current
  setCsv(null);setFile(null);setFeedback("")
  if(!chosen)return
  if(chosen.size>2_000_000||chosen.size===0||!chosen.name.toLowerCase().endsWith('.csv')){input.value="";setFeedback(t.error);return}
  const controller=new AbortController()
  reading.current=controller
  try{
   const text=await readLocalCsvFile(chosen,controller.signal)
   if(version===revision.current&&!controller.signal.aborted){setCsv(text);setFile(chosen)}
  }catch{
   if(version===revision.current&&!controller.signal.aborted){input.value="";setFeedback(unreadableLocalCsv[locale])}
  }finally{if(reading.current===controller)reading.current=null}
 }
 async function save(retry=false){
  if(working.current||unconfirmed!==retry||!file||!result||result.errors.length||!result.rows.length||!eventAvailable)return
  if(retry&&!window.confirm(safe.confirm))return
  working.current=true;setBusy(true);setFeedback("")
  const form=new FormData();form.set("eventId",eventId);form.set("source",source);form.set("file",file)
  try{
   const {response,body}=await withRequestDeadline(20000,async signal=>{
    const response=await fetch("/api/administration/ticketing/import",{method:"POST",body:form,signal})
    const body=await response.json().catch(()=>null)
    return {response,body}
   })
   if(!retry&&response.status===409&&body?.error==="conflicting_sale"){setFeedback(t.conflict);return}
   if(!retry&&!response.ok&&response.status<500&&definitiveRejection.has(body?.error)){setFeedback(t.error);return}
   const receipt=verifiedImportReceipt(body?.result,result.rows.length,{kind:"ticket-sales"})
   if(!response.ok||!receipt)throw new Error()
   const {inserted,skipped}=receipt
   setUnconfirmed(false)
   setFeedback(`${t.saved}: ${inserted} · ${t.skipped}: ${skipped}`);router.refresh()
  }catch{setUnconfirmed(true)}
  finally{working.current=false;setBusy(false)}
 }
 const example=`external_id,event_id,quantity,gross_amount,currency,sold_at\nEXAMPLE-001,${eventId},2,30.00,EUR,2026-10-30T20:00:00+01:00\n`
 return <section className="rounded-2xl border bg-card p-5" aria-label={t.title}>
  <h2 className="text-lg font-semibold">{t.title}</h2><p className="mt-2 text-sm text-muted-foreground">{t.intro}</p>
  <div className="mt-4 grid gap-4 sm:grid-cols-2">
   <label className="grid gap-2 text-sm">{t.event}<select disabled={busy||unconfirmed||!events.length} className="rounded-lg border bg-background p-2" value={eventId} onChange={e=>{clearFile();setEventId(e.target.value)}}>{!eventAvailable&&<option value={eventId} disabled>{missingEvent[locale]}</option>}{events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</select></label>
   <label className="grid gap-2 text-sm">{t.source}<input disabled={busy||unconfirmed} maxLength={40} className="rounded-lg border bg-background p-2" value={source} onChange={e=>{setSource(e.target.value);setFeedback("")}}/></label>
   <label className="grid gap-2 text-sm">{t.file}<input ref={inputRef} key={eventId} disabled={busy||!eventAvailable||unconfirmed} type="file" accept=".csv,text/csv" onChange={onFileChange} className="max-w-full rounded-lg border p-2"/></label>
  </div>
  {eventAvailable&&<a className="mt-3 inline-block text-sm text-violet-400 underline" href={'data:text/csv;charset=utf-8,'+encodeURIComponent(example)} download="ticket-sales-example.csv">{t.template}</a>}
  {!eventAvailable&&<p role="status" className="mt-3 text-sm text-muted-foreground">{missingEvent[locale]}</p>}
  {result?<div className="mt-4" role="status">{result.errors.length?<p>{t.invalid} ({result.errors.slice(0,20).map(e=>e.line).join(', ')})</p>:<><p className="font-semibold">{t.valid}</p><p className="mt-2 text-sm">{t.sales}: {result.rows.length} · {t.tickets}: {result.quantity} · {t.gross}: {(result.grossCents/100).toLocaleString(locale,{style:"currency",currency:"EUR"})}</p></>}</div>:<p className="mt-3 text-sm text-muted-foreground">{t.empty}</p>}
  <button type="button" onClick={()=>void save()} disabled={busy||unconfirmed||!file||!result||Boolean(result.errors.length)||!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(source)} className="mt-4 rounded-lg bg-violet-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy?t.busy:t.save}</button>
  {unconfirmed&&<div data-no-translate className="mt-3 space-y-2 rounded-lg border p-3 text-sm">
   <p role="alert">{safe.unknown}</p>
   <div className="flex flex-wrap gap-2">
    <button type="button" disabled={busy||!eventAvailable} onClick={()=>void save(true)} className="rounded-lg border px-3 py-2">{safe.retry}</button>
    <button type="button" disabled={busy} onClick={()=>{if(window.confirm(safe.check)){clearFile();setUnconfirmed(false)}}} className="rounded-lg border px-3 py-2">{safe.reset}</button>
   </div>
  </div>}
  {feedback&&<p role="status" className="mt-3 text-sm">{feedback}</p>}
 </section>
}
