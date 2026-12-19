"use client"
import {useCallback,useEffect,useRef,useState,type ChangeEvent} from "react"
import {validateProviderTransactionCsv} from "@/lib/administration/provider-transaction-import"
import {readProviderMappingRows,type ProviderMappingRow as Mapping} from "@/lib/administration/provider-event-mapping"
import type {readProviderTransactionOverview} from "@/lib/administration/provider-transaction-overview"
import type {SupportedUiLocale} from "@/lib/locale-preferences"
import {translateAppExtraUi} from "@/lib/ui-translation-catalog-app-extra"
import {readLocalCsvFile,unreadableLocalCsv} from "@/lib/administration/local-csv-file"
import {withRequestDeadline} from "@/lib/request-deadline"
import {createClient} from "@/lib/supabase/crew-client"
import {providerEventNameKey,readProviderEventNames} from "@/lib/administration/provider-event-names"

const readDeadlineMs=8500
const importDeadlineMs=20_000
const unconfirmedImportCopy={
 nl:"Opslag kon niet worden bevestigd. Controleer het rapport vóór je hetzelfde bestand opnieuw probeert.",
 fr:"L’enregistrement n’a pas pu être confirmé. Vérifiez le rapport avant de réessayer avec le même fichier.",
 en:"The save could not be confirmed. Check the report before retrying the same file.",
 de:"Die Speicherung konnte nicht bestätigt werden. Prüfe den Bericht, bevor du dieselbe Datei erneut versuchst.",
} as const

type Overview=ReturnType<typeof readProviderTransactionOverview>
const copy={
 nl:{title:"Providerbetalingen en terugbetalingen",walletLiability:"EventPay-kaartopladingen · prepaid verplichting, geen omzet",bar:"Bar",eventpayName:"EventPay",intro:"Importeer genormaliseerde Eventix/SumUp/EventPay-transacties via een actieve evenementkoppeling. Dit is een gecontroleerd providerregister, geen bankafschrift of boekhoudkundige betaling. Facturen, kassa en voorraad worden niet automatisch gewijzigd.",refresh:"Koppelingen vernieuwen",mapping:"Actieve koppeling",file:"Transactie-CSV (max. 1 MB, 500 regels)",template:"CSV-sjabloon downloaden",emptyMapping:"Er zijn geen actieve evenementkoppelingen. Activeer eerst een koppeling onder Ticketing.",loading:"Transacties laden…",failed:"Koppelingen konden niet worden geladen. Probeer opnieuw.",invalid:"Ongeldig bestand. Controleer de regels en het externe evenement-ID.",valid:"Import gecontroleerd",rows:"Regels",paid:"Betaald volgens provider",refund:"Terugbetaald volgens provider",pending:"In behandeling",import:"Transacties registreren",busy:"Transacties opslaan…",saved:"Nieuwe transacties",skipped:"Bestaande regels overgeslagen",conflict:"Import geweigerd: koppeling gewijzigd of bestaande transactie heeft afwijkende gegevens. Geen gedeeltelijke import.",error:"Import mislukt; geen bevestigde opslag.",report:"Afstemming providertransacties",total:"Netto omzet volgens provider (zonder opladingen)",tx:"Transactiestatussen",events:"Per evenement",tickets:"Tickets",merch:"Merch",tokens:"Tokens",exceptions:"Uitzonderingen ter controle",unmatched:"Niet gematcht",conflicts:"Conflicten",duplicates:"Duplicaten",download:"Afstemming CSV",downloadExceptions:"Uitzonderingen CSV",noRecords:"Er zijn nog geen providertransacties opgeslagen.",limited:"Dit rapport verifieert geïmporteerde transacties onderling. Het bevestigt geen ontvangen bankuitbetalingen of automatisch geboekte omzet.",normalizedFormat:"EventPay: gebruik het genormaliseerde CSV-sjabloon na controle tegen het officiële transactieoverzicht. Geen ruwe kaartcodes of wallet-ID’s importeren. Bar en Merch zijn omzet; topups zijn tegoedverplichtingen. Dit start geen betalingen."},
 fr:{title:"Paiements et remboursements fournisseur",walletLiability:"Recharges EventPay · solde prépayé, pas du chiffre d’affaires",bar:"Bar",eventpayName:"EventPay",intro:"Importez les transactions normalisées Eventix/SumUp/EventPay via une association active. Il s’agit d’un registre de transactions, pas d’un relevé bancaire ni d’un paiement comptabilisé. Les factures, les caisses et le stock ne sont pas modifiés.",refresh:"Actualiser les associations",mapping:"Association active",file:"CSV transactions (max. 1 Mo, 500 lignes)",template:"Télécharger le modèle CSV",emptyMapping:"Aucune association active. Activez d’abord une association dans Billetterie.",loading:"Chargement des transactions…",failed:"Impossible de charger les associations. Réessayez.",invalid:"Fichier incorrect. Vérifiez les lignes et l’ID événement externe.",valid:"Import vérifié",rows:"Lignes",paid:"Payé selon le fournisseur",refund:"Remboursé selon le fournisseur",pending:"En attente",import:"Enregistrer les transactions",busy:"Enregistrement…",saved:"Nouvelles transactions",skipped:"Lignes existantes ignorées",conflict:"Import refusé : association modifiée ou transaction contradictoire. Aucun import partiel.",error:"Import échoué ; aucun enregistrement confirmé.",report:"Rapprochement fournisseur",total:"Ventes nettes selon le fournisseur (hors recharges)",tx:"Statuts des transactions",events:"Par événement",tickets:"Billets",merch:"Merch",tokens:"Jetons",exceptions:"Exceptions à vérifier",unmatched:"Non rapprochées",conflicts:"Conflits",duplicates:"Doublons",download:"CSV rapprochement",downloadExceptions:"CSV exceptions",noRecords:"Aucune transaction enregistrée.",limited:"Ce rapport compare les transactions importées entre elles. Il ne confirme aucun versement bancaire ni revenu comptabilisé automatiquement.",normalizedFormat:"EventPay : utilisez le modèle CSV normalisé après contrôle du relevé officiel. Ne téléversez aucun code de carte ni identifiant de wallet. Bar et Merch relèvent des ventes ; topups sont des avoirs prépayés. Aucun paiement n’est lancé."},
 en:{title:"Provider payments and refunds",walletLiability:"EventPay wallet top-ups · prepaid liability, not revenue",bar:"Bar",eventpayName:"EventPay",intro:"Import normalized Eventix/SumUp/EventPay transactions against an active event mapping. This is a provider transaction register, not a bank statement or posted accounting payment. It does not update invoices, checkout or inventory.",refresh:"Refresh mappings",mapping:"Active event mapping",file:"Transaction CSV (max 1 MB, 500 rows)",template:"Download CSV template",emptyMapping:"No active mappings. Enable an event mapping under Ticketing first.",loading:"Loading transactions…",failed:"Could not load mappings. Try again.",invalid:"Invalid file. Check rows and external event ID.",valid:"Import validated",rows:"Rows",paid:"Provider-reported paid",refund:"Provider-reported refunded",pending:"Pending",import:"Record transactions",busy:"Recording transactions…",saved:"New transactions",skipped:"Existing rows skipped",conflict:"Import rejected: mapping changed or stored transaction conflicts. No partial import.",error:"Import failed; no confirmed save.",report:"Provider transaction reconciliation",total:"Provider-reported sales net (excluding top-ups)",tx:"Transaction statuses",events:"By event",tickets:"Tickets",merch:"Merch",tokens:"Tokens",exceptions:"Exceptions for review",unmatched:"Unmatched",conflicts:"Conflicts",duplicates:"Duplicates",download:"Reconciliation CSV",downloadExceptions:"Exceptions CSV",noRecords:"No provider transactions stored yet.",limited:"This report compares imported transaction claims. It does not verify bank payouts or automatically post accounting revenue.",normalizedFormat:"EventPay: use the normalized CSV template after checking against the official provider statement. Never upload raw card codes or wallet IDs. Bar and Merch are sales; topups are prepaid liabilities. No payments are initiated."},
 de:{title:"Anbieterzahlungen und Rückerstattungen",walletLiability:"EventPay-Kartenaufladungen · Guthabenverbindlichkeit, kein Umsatz",bar:"Bar",eventpayName:"EventPay",intro:"Normierte Eventix/SumUp/EventPay-Transaktionen über eine aktive Eventzuordnung importieren. Dies ist ein Anbietertransaktionsregister, kein Kontoauszug oder eine verbuchte Zahlung. Rechnungen, Kasse und Bestand bleiben unverändert.",refresh:"Zuordnungen aktualisieren",mapping:"Aktive Eventzuordnung",file:"Transaktions-CSV (max. 1 MB, 500 Zeilen)",template:"CSV-Vorlage herunterladen",emptyMapping:"Keine aktiven Zuordnungen. Zuerst unter Ticketing eine Zuordnung aktivieren.",loading:"Transaktionen laden…",failed:"Zuordnungen konnten nicht geladen werden. Versuche es erneut.",invalid:"Ungültige Datei. Zeilen und externe Event-ID prüfen.",valid:"Import geprüft",rows:"Zeilen",paid:"Laut Anbieter bezahlt",refund:"Laut Anbieter erstattet",pending:"Ausstehend",import:"Transaktionen erfassen",busy:"Wird gespeichert…",saved:"Neue Transaktionen",skipped:"Vorhandene Zeilen übersprungen",conflict:"Import abgelehnt: Zuordnung geändert oder widersprüchliche Transaktion. Kein Teilimport.",error:"Import fehlgeschlagen; keine Speicherung bestätigt.",report:"Anbietertransaktionsabgleich",total:"Nettoverkauf laut Anbieter (ohne Aufladungen)",tx:"Transaktionsstatus",events:"Pro Event",tickets:"Tickets",merch:"Merch",tokens:"Ausgabemarken",exceptions:"Ausnahmen zur Prüfung",unmatched:"Nicht zugeordnet",conflicts:"Konflikte",duplicates:"Duplikate",download:"Abgleich CSV",downloadExceptions:"Ausnahmen CSV",noRecords:"Noch keine Anbietertransaktionen gespeichert.",limited:"Dieser Bericht gleicht importierte Transaktionsangaben ab. Er bestätigt keine Bankauszahlungen und keine automatische Umsatzbuchung.",normalizedFormat:"EventPay: normierte CSV-Vorlage nach Prüfung mit dem offiziellen Anbieterbericht verwenden. Keine Karten- oder Wallet-Kennungen hochladen. Bar und Merch sind Verkäufe; topups sind Guthabenverbindlichkeiten. Es werden keine Zahlungen ausgelöst."}
} as const
const eventPayCopy={
 nl:{mode:"EventPay via CSV · geen live terminalverbinding",latest:"Meest recente transactie in de import",recorded:"Laatste nieuw geregistreerde regel",unknown:"Tijdstip onbekend",none:"Voor dit evenement zijn nog geen EventPay-transacties geïmporteerd."},
 fr:{mode:"EventPay par CSV · terminaux non connectés en direct",latest:"Dernière transaction dans l’import",recorded:"Dernière ligne enregistrée",unknown:"Heure inconnue",none:"Aucune transaction EventPay n’a été importée pour cet événement."},
 en:{mode:"EventPay via CSV · no live terminal connection",latest:"Most recent transaction in the import",recorded:"Last newly recorded row",unknown:"Time unknown",none:"No EventPay transactions have been imported for this event."},
 de:{mode:"EventPay per CSV · keine Live-Terminalverbindung",latest:"Neueste Transaktion im Import",recorded:"Letzter neu erfasster Eintrag",unknown:"Zeit unbekannt",none:"Für dieses Event wurden noch keine EventPay-Transaktionen importiert."},
} as const
const reportCopy={
 nl:['Overzicht opnieuw laden','Het transactieoverzicht is niet bevestigd. CSV-import blijft beschikbaar als de koppeling is bevestigd.','De laatste geregistreerde transacties zijn niet bevestigd.'],
 en:['Reload report','The transaction report could not be confirmed. CSV import remains available if the mapping is confirmed.','The latest recorded transactions could not be confirmed.'],
 fr:['Recharger le rapport','Le rapport de transactions n’est pas confirmé. L’import CSV reste disponible si l’association est confirmée.','Les dernières transactions enregistrées ne sont pas confirmées.'],
 de:['Bericht neu laden','Der Transaktionsbericht konnte nicht bestätigt werden. Der CSV-Import bleibt bei bestätigter Zuordnung verfügbar.','Die zuletzt erfassten Transaktionen konnten nicht bestätigt werden.'],
} as const
const labelCopy={
 nl:["Evenementnamen zijn niet beschikbaar.","Evenementnamen opnieuw laden"],
 fr:["Les noms des événements sont indisponibles.","Recharger les noms des événements"],
 en:["Event names are unavailable.","Reload event names"],
 de:["Eventnamen sind nicht verfügbar.","Eventnamen neu laden"],
} as const
async function readMappings(signal:AbortSignal):Promise<Mapping[]>{
 const response=await fetch("/api/administration/provider-mappings",{cache:"no-store",signal})
 if(!response.ok)throw Error("Provider mappings unavailable")
 const value:unknown=await response.json()
 const rows=value&&typeof value==="object"&&!Array.isArray(value)&&"mappings" in value?
  readProviderMappingRows(value.mappings):null
 if(!rows)throw Error("Invalid mappings")
 return rows.filter(row=>row.enabled)
}
async function readOverview(signal:AbortSignal):Promise<Overview>{
 const response=await fetch("/api/administration/provider-transactions",{cache:"no-store",signal})
 if(!response.ok)throw Error("Provider report unavailable")
 const [value,{readProviderTransactionOverview}]=await Promise.all([
  response.json(),import("@/lib/administration/provider-transaction-overview")
 ])
 return readProviderTransactionOverview(value)
}

export default function ProviderTransactionWorkspace({locale}:{locale:SupportedUiLocale}){
 const t=copy[locale],eventPay=eventPayCopy[locale],revision=useRef(0),importLock=useRef(false)
 const [retryReport,reportFailed,recordingUnknown]=reportCopy[locale]
 const [mappings,setMappings]=useState<Mapping[]>([]),[mappingId,setMappingId]=useState("")
 const [report,setReport]=useState<{status:"loading"|"failed"}|{status:"ready";overview:Overview}>({status:"loading"})
 const [reportVersion,setReportVersion]=useState(0),[mappingVersion,setMappingVersion]=useState(0)
 const [loading,setLoading]=useState(true),[failure,setFailure]=useState(false),[busy,setBusy]=useState(false)
 const [file,setFile]=useState<File|null>(null),[csv,setCsv]=useState<string|null>(null),[feedback,setFeedback]=useState("")
 const fileRead=useRef<AbortController|null>(null)
 const [readingFile,setReadingFile]=useState(false)
 useEffect(()=>()=>fileRead.current?.abort(),[])
 const fileReadingCopy={nl:"Bestand lezen…",fr:"Lecture du fichier…",en:"Reading file…",de:"Datei wird gelesen…"}[locale]
 const mappingBeforeRefresh=useRef<Mapping|null>(null)
 const resetFile=useCallback(()=>{revision.current++;fileRead.current?.abort();fileRead.current=null;setReadingFile(false);setFile(null);setCsv(null);setFeedback("")},[])
 function reloadReport(){
  setReport({status:"loading"})
  setReportVersion(version=>version+1)
 }
 useEffect(()=>{
  const controller=new AbortController()
  void withRequestDeadline(readDeadlineMs,readMappings,controller.signal).then(result=>{
   if(controller.signal.aborted)return
   const previous=mappingBeforeRefresh.current
   mappingBeforeRefresh.current=null
   if(previous&&!result.some(m=>m.id===previous.id&&m.provider===previous.provider&&
      m.event_id===previous.event_id&&m.external_event_id===previous.external_event_id))resetFile()
   setMappings(result)
   setMappingId(previous=>result.some(m=>m.id===previous)?previous:result[0]?.id??"")
   setFailure(false);setLoading(false)
  }).catch(()=>{if(!controller.signal.aborted){setFailure(true);setLoading(false)}})
  return ()=>controller.abort()
 },[mappingVersion,resetFile])
 useEffect(()=>{
  const controller=new AbortController()
  void withRequestDeadline(readDeadlineMs,readOverview,controller.signal).then(overview=>{
   if(!controller.signal.aborted)setReport({status:"ready",overview})
  }).catch(()=>{if(!controller.signal.aborted)setReport({status:"failed"})})
  return ()=>controller.abort()
 },[reportVersion])
 const overview=report.status==="ready"?report.overview:null
 const eventRows=overview?.report.events.slice(0,50)??[]
 const labelKey=providerEventNameKey([...mappings.map(mapping=>mapping.event_id),...eventRows.map(event=>event.eventId)])
 const [labelResult,setLabelResult]=useState<{key:string;names:Map<string,string>|null}|null>(null)
 const [labelVersion,setLabelVersion]=useState(0)
 useEffect(()=>{
  if(!labelKey)return
  const controller=new AbortController()
  const db=createClient()
  void withRequestDeadline(readDeadlineMs,signal=>readProviderEventNames(labelKey,ids=>
   db.from("events").select("id,name").in("id",ids).retry(false).abortSignal(signal)),controller.signal)
   .then(names=>{if(!controller.signal.aborted)setLabelResult({key:labelKey,names})},
    ()=>{if(!controller.signal.aborted)setLabelResult({key:labelKey,names:null})})
  return ()=>controller.abort()
 },[labelKey,labelVersion])
 const labels=labelResult?.key===labelKey?labelResult.names:undefined
 const selected=mappings.find(m=>m.id===mappingId)??null
 const preview=selected&&csv!==null?validateProviderTransactionCsv(csv,selected.event_id,selected.external_event_id,500,selected.provider):null
 const money=(cents:number)=>new Intl.NumberFormat(locale,{style:"currency",currency:"EUR"}).format(cents/100)
 const recorded=selected?.provider==="eventpay"
  ?overview?.eventPayRecordedCoverage.find(row=>row.eventId===selected.event_id):null
 const dateTime=(value:string)=>new Intl.DateTimeFormat(locale,{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Brussels"}).format(new Date(value))
 const eventName=(id:string)=>labels?.get(id)??id
 async function chooseFile(event:ChangeEvent<HTMLInputElement>){
  const input=event.currentTarget,next=input.files?.[0]
  resetFile()
  const version=revision.current
  if(!next)return
  if(next.size===0||next.size>1_000_000||!next.name.toLowerCase().endsWith(".csv")){setFeedback(t.invalid);return}
  const controller=new AbortController()
  fileRead.current=controller;setReadingFile(true)
  try{
   const content=await readLocalCsvFile(next,controller.signal)
   if(version===revision.current&&!controller.signal.aborted){setFile(next);setCsv(content)}
  }catch{
   if(version===revision.current&&!controller.signal.aborted){input.value="";setFeedback(unreadableLocalCsv[locale])}
  }finally{if(fileRead.current===controller&&!controller.signal.aborted){fileRead.current=null;setReadingFile(false)}}
 }
 async function save(){
  if(loading||failure||busy||importLock.current||!selected||!file||!preview||preview.errors.length||!preview.rows.length)return
  importLock.current=true
  setBusy(true);setFeedback("")
  const form=new FormData()
  form.set("mappingId",selected.id);form.set("file",file)
  const unconfirmed=()=>setFeedback(unconfirmedImportCopy[locale])
  try{
   const {status,result}=await withRequestDeadline(importDeadlineMs,async signal=>{
    const response=await fetch("/api/administration/provider-transactions",{method:"POST",body:form,signal})
    if(!response.ok)return {status:response.status,result:null}
    const body=await response.json() as {result?:{inserted?:unknown;skipped?:unknown}}|null
    return {status:response.status,result:body?.result}
   })
   if(status===408||status>=500){unconfirmed();return}
   if(status<200||status>=300){setFeedback(status===409||status===403?t.conflict:t.error);return}
   const {inserted,skipped}=result??{}
   if(typeof inserted!=="number"||typeof skipped!=="number"||!Number.isSafeInteger(inserted)||!Number.isSafeInteger(skipped)||
    inserted<0||skipped<0||inserted+skipped!==preview.rows.length){unconfirmed();return}
   setFeedback(t.saved+": "+inserted+" · "+t.skipped+": "+skipped)
   reloadReport()
  }catch{unconfirmed()}finally{importLock.current=false;setBusy(false)}
 }
 const example=selected
  ?"transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\n"
   +(selected.provider==="eventpay"
    ?"BAR-001,"+selected.external_event_id+",bar,ORDER-BAR-001,paid,8.00,EUR,2026-11-09T20:00:00+01:00\n"
     +"RELOAD-001,"+selected.external_event_id+",topups,ORDER-TOPUP-001,paid,20.00,EUR,2026-11-09T20:10:00+01:00\n"
    :"PAY-001,"+selected.external_event_id+",tickets,ORDER-001,paid,30.00,EUR,2026-11-09T20:00:00+01:00\n"
     +"REF-001,"+selected.external_event_id+",tickets,ORDER-001,refunded,5.00,EUR,2026-11-09T21:00:00+01:00\n")
  :""
 const categories=(["tickets","merch","tokens","bar"] as const)
 const exceptions=overview?.report.exceptions
 const exceptionCounts=exceptions?{
  conflicts:exceptions.conflicts.length,unmatched:exceptions.unmatched.length,
  duplicates:exceptions.duplicates.length,pending:exceptions.pending.length
 }:null
 const latestExceptions=exceptions
  ?([...exceptions.conflicts,...exceptions.unmatched,...exceptions.pending].slice(0,12)):[]

 return <section className="space-y-4 rounded-2xl border bg-card p-5" aria-label={t.title}>
  <header className="space-y-2"><h2 className="text-lg font-semibold">{t.title}</h2>
   <p className="text-sm text-muted-foreground">{t.intro}</p></header>
  <button type="button" disabled={loading||busy} onClick={()=>{mappingBeforeRefresh.current=selected;setLoading(true);setFailure(false);setMappingVersion(version=>version+1)}} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{t.refresh}</button>
  {labels===null&&<div className="space-y-2" data-no-translate>
   <p role="alert" className="text-sm text-destructive">{labelCopy[locale][0]}</p>
   <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={()=>{setLabelResult(null);setLabelVersion(value=>value+1)}}>{labelCopy[locale][1]}</button>
  </div>}
  {loading&&<p role="status">{t.loading}</p>}
  {failure&&<p role="alert" className="text-sm text-destructive">{t.failed}</p>}
  {selected&&<div hidden={loading||failure} className="space-y-3 rounded-xl border p-3">
   <label className="grid gap-1 text-sm">{t.mapping}
    <select value={mappingId} disabled={busy||loading||failure} onChange={e=>{resetFile();setMappingId(e.target.value)}} className="w-full rounded-lg border bg-background p-2">
     {mappings.map(m=><option value={m.id} key={m.id}>{m.provider==="eventix"?"Eventix":m.provider==="eventpay"?t.eventpayName:"SumUp"} · {m.external_event_id} · {eventName(m.event_id)}</option>)}
    </select></label>
   {selected.provider==="eventpay"&&<aside className="space-y-1 rounded-lg border p-3 text-sm" aria-label={eventPay.mode}>
    <p className="font-semibold">{eventPay.mode}</p>
    <p className="text-muted-foreground">{translateAppExtraUi("Vernieuwen haalt alleen geregistreerde cijfers op, niet het huidige saldo of de actuele transacties van een terminal.",locale)}</p>
    {recorded?<dl className="space-y-1">
     <div><dt className="inline">{eventPay.latest}: </dt><dd className="inline"><time dateTime={recorded.lastTransactionAt}>{dateTime(recorded.lastTransactionAt)}</time></dd></div>
     <div><dt className="inline">{eventPay.recorded}: </dt><dd className="inline">{recorded.lastRecordedAt?<time dateTime={recorded.lastRecordedAt}>{dateTime(recorded.lastRecordedAt)}</time>:eventPay.unknown}</dd></div>
    </dl>:<p>{overview?eventPay.none:recordingUnknown}</p>}
   </aside>}
   <label className="grid gap-1 text-sm">{t.file}
    <input key={JSON.stringify([selected.id,selected.provider,selected.event_id,selected.external_event_id])} type="file" accept=".csv,text/csv" disabled={busy||loading||failure} onChange={chooseFile} className="max-w-full rounded-lg border p-2"/>
   </label>
   <a href={"data:text/csv;charset=utf-8,"+encodeURIComponent(example)} download="provider-transactions-example.csv" className="inline-block text-sm text-violet-400 underline">{t.template}</a>
   {readingFile&&<p role="status" className="text-sm">{fileReadingCopy}</p>}
   {preview&&<div role="status" className="text-sm">{preview.errors.length
    ?<p>{t.invalid} ({preview.errors.slice(0,20).map(e=>e.line).join(", ")})</p>
    :<p>{t.valid}: {t.rows} {preview.rows.length} · {t.paid}: {money(preview.paidCents)} · {t.refund}: {money(preview.refundedCents)} · {t.pending}: {preview.pendingCount}</p>}</div>}
   <button type="button" disabled={busy||loading||failure||!file||!preview||preview.errors.length>0||!preview.rows.length} onClick={()=>void save()} className="rounded-lg bg-violet-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy?t.busy:t.import}</button>
   {feedback&&<p role="status" className="text-sm" data-provider-import-feedback>{feedback}</p>}
  </div>}
  {!loading&&!mappings.length&&!failure&&<p className="text-sm">{t.emptyMapping}</p>}
  <div className="space-y-2" aria-busy={report.status==="loading"} data-provider-report-state={report.status}>
   <button type="button" disabled={report.status==="loading"||busy} onClick={reloadReport} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{retryReport}</button>
   {report.status==="loading"&&<p role="status">{t.loading}</p>}
   {report.status==="failed"&&<p role="alert" className="text-sm text-destructive">{reportFailed}</p>}
  </div>
  {overview&&<div className="space-y-3">
   <h3 className="font-semibold">{t.report}</h3>
   <p className="text-sm text-muted-foreground">{t.limited}</p>
   <p className="text-xs text-muted-foreground">{t.normalizedFormat}</p>
   {overview.transactionCount===0?<p className="text-sm">{t.noRecords}</p>:<>
    <div className="flex flex-wrap gap-2">
     <a href="/api/administration/provider-transactions?export=net" className="rounded-lg border px-3 py-2 text-sm">{t.download}</a>
     <a href="/api/administration/provider-transactions?export=exceptions" className="rounded-lg border px-3 py-2 text-sm">{t.downloadExceptions}</a>
    </div>
    <p className="text-sm">{t.tx}: <strong>{overview.transactionCount}</strong> · {t.total}: <strong>{money(categories.reduce((sum,c)=>sum+overview.report.totals[c],0))}</strong></p>
    <p className="text-sm font-semibold">{t.walletLiability}: <strong>{money(overview.report.totals.topups)}</strong></p>
    <div className="grid gap-3 sm:grid-cols-3">{categories.map(category=><div key={category} className="rounded-xl border p-3 text-sm">
     <p className="font-semibold">{t[category]}</p><p className="text-xl font-bold">{money(overview.report.totals[category])}</p>
    </div>)}</div>
    <h4 className="font-semibold">{t.events}</h4>
    <ul className="divide-y rounded-xl border">{eventRows.map(event=><li key={event.eventId} className="space-y-1 p-3 text-sm">
     <strong>{eventName(event.eventId)}</strong>
     <p>{categories.map(c=>t[c]+": "+money(event.netCents[c])).join(" · ")}</p>
     <p className="text-muted-foreground">{t.walletLiability}: {money(event.netCents.topups)}</p>
     <p className="text-muted-foreground">{t.paid}: {money(categories.reduce((sum,c)=>sum+event.paidCents[c],0))} · {t.refund}: {money(categories.reduce((sum,c)=>sum+event.refundedCents[c],0))}</p>
    </li>)}</ul>
    {exceptionCounts&&<div className="space-y-2 rounded-xl border p-3 text-sm">
     <h4 className="font-semibold">{t.exceptions}</h4>
     <p>{t.conflicts}: {exceptionCounts.conflicts} · {t.unmatched}: {exceptionCounts.unmatched} · {t.duplicates}: {exceptionCounts.duplicates} · {t.pending}: {exceptionCounts.pending}</p>
     {latestExceptions.length>0&&<ul className="list-disc space-y-1 pl-5">{latestExceptions.map((v,i)=><li key={i} className="break-all">{v}</li>)}</ul>}
    </div>}
   </>}
  </div>}
 </section>
}
