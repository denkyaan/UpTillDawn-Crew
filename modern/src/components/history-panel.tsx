import {useRef,useState} from "react"
import {useSession} from "../lib/session"
import {useLocale} from "../lib/use-locale"
import {usePrivateQuery} from "../lib/use-private-query"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {DataList,Refresh,Timestamp,WhenLoading} from "./data-ui"
import {
 ownTimesheets,ownTimeReviews,allowedSales,allowedInventoryIssues,
 allowedSettlements,allowedMovements,adminTicketImports,adminTicketSales,
 adminContractSignatures,adminTimesheets,type HistoryRow
} from "../lib/extended-reads"

export type HistoryKind=
 "my-timesheets"|"time-reviews"|"sales"|"issued-items"|"settlements"|
 "movements"|"ticket-imports"|"ticket-sales"|"contracts"|"admin-timesheets"
const specs:Record<HistoryKind,{
 load:(uid:string,signal:AbortSignal)=>Promise<HistoryRow[]>,
 exportFile:string
}>={
 "my-timesheets":{load:ownTimesheets,exportFile:"mijn-timesheets.csv"},
 "time-reviews":{load:ownTimeReviews,exportFile:"mijn-uurcorrecties.csv"},
 "sales":{load:(_,signal)=>allowedSales(signal),exportFile:"verkooptransacties.csv"},
 "issued-items":{load:allowedInventoryIssues,exportFile:"mijn-materiaaluitleen.csv"},
 "settlements":{load:allowedSettlements,exportFile:"mijn-teruggaven.csv"},
 "movements":{load:(_,signal)=>allowedMovements(signal),exportFile:"voorraadbewegingen.csv"},
 "ticket-imports":{load:(_,signal)=>adminTicketImports(signal),exportFile:"ticketimports.csv"},
 "ticket-sales":{load:(_,signal)=>adminTicketSales(signal),exportFile:"ticketverkopen.csv"},
 "contracts":{load:(_,signal)=>adminContractSignatures(signal),exportFile:"contractstatussen.csv"},
 "admin-timesheets":{load:(_,signal)=>adminTimesheets(signal),exportFile:"personeelstimesheets.csv"}
}
const historyCopy={
 nl:{
  button:"CSV exporteren",pending:"CSV voorbereiden…",failure:"CSV kon niet worden geëxporteerd. Probeer opnieuw.",headers:["Onderwerp","Details","Status","Datum"],
  refresh:"Vernieuwen",loading:"Gegevens worden opgehaald…",readError:"Gegevens tijdelijk onbereikbaar. Er zijn geen wijzigingen uitgevoerd.",empty:"Geen gegevens beschikbaar voor je huidige toegang.",
  note:"De CSV wordt op dit toestel gemaakt. Exporteren wijzigt geen gegevens.",
  titles:{"my-timesheets":"Mijn timesheets","time-reviews":"Mijn uurcorrectieaanvragen",sales:"Verkooptransacties","issued-items":"Mijn materiaaluitleen",settlements:"Materiaalteruggaven",movements:"Inventarisbewegingen","ticket-imports":"Ticketimports","ticket-sales":"Ticketverkopen",contracts:"Contractondertekeningen","admin-timesheets":"Personeelstimesheets"},
 },
 fr:{
  button:"Exporter en CSV",pending:"Préparation du CSV…",failure:"Impossible d’exporter le CSV. Réessayez.",headers:["Sujet","Détails","Statut","Date"],
  refresh:"Actualiser",loading:"Chargement des données…",readError:"Données temporairement indisponibles. Aucune modification n’a été effectuée.",empty:"Aucune donnée disponible pour votre niveau d’accès.",
  note:"Le CSV est créé sur cet appareil. L’exportation ne modifie aucune donnée.",
  titles:{"my-timesheets":"Mes feuilles de temps","time-reviews":"Mes demandes de correction d’heures",sales:"Transactions de vente","issued-items":"Mes emprunts de matériel",settlements:"Retours de matériel",movements:"Mouvements de stock","ticket-imports":"Imports de billets","ticket-sales":"Ventes de billets",contracts:"Signatures des contrats","admin-timesheets":"Feuilles de temps du personnel"},
 },
 en:{
  button:"Export CSV",pending:"Preparing CSV…",failure:"Could not export the CSV file. Try again.",headers:["Subject","Details","Status","Date"],
  refresh:"Refresh",loading:"Loading data…",readError:"Data temporarily unavailable. No changes were made.",empty:"No data available for your current access.",
  note:"The CSV is created on this device. Exporting does not change any data.",
  titles:{"my-timesheets":"My timesheets","time-reviews":"My hours correction requests",sales:"Sales transactions","issued-items":"My borrowed equipment",settlements:"Equipment returns",movements:"Inventory movements","ticket-imports":"Ticket imports","ticket-sales":"Ticket sales",contracts:"Contract signatures","admin-timesheets":"Crew timesheets"},
 },
 de:{
  button:"CSV exportieren",pending:"CSV wird vorbereitet…",failure:"CSV konnte nicht exportiert werden. Versuche es erneut.",headers:["Betreff","Details","Status","Datum"],
  refresh:"Aktualisieren",loading:"Daten werden geladen…",readError:"Daten vorübergehend nicht verfügbar. Es wurden keine Änderungen vorgenommen.",empty:"Für deinen aktuellen Zugriff sind keine Daten verfügbar.",
  note:"Die CSV-Datei wird auf diesem Gerät erstellt. Der Export ändert keine Daten.",
  titles:{"my-timesheets":"Meine Stundenzettel","time-reviews":"Meine Anträge auf Stundenkorrektur",sales:"Verkaufstransaktionen","issued-items":"Meine ausgeliehene Ausrüstung",settlements:"Materialrückgaben",movements:"Lagerbewegungen","ticket-imports":"Ticketimporte","ticket-sales":"Ticketverkäufe",contracts:"Vertragsunterschriften","admin-timesheets":"Stundenzettel des Personals"},
 },
} as const

export default function HistoryPanel({kind}:{kind:HistoryKind}){
 const uid=useSession().identity!.id
 const {locale}=useLocale()
 const [failedExport,setFailedExport]=useState<HistoryKind|null>(null)
 const [exporting,setExporting]=useState(false)
 const inFlight=useRef(false)
 const config=specs[kind]
 const copy=historyCopy[locale]
 const r=usePrivateQuery<HistoryRow[]>(uid,"history:"+kind,signal=>config.load(uid,signal))
 async function exportCurrent(){
  if(inFlight.current||r.loading||r.error||!r.data?.length)return
  inFlight.current=true
  setExporting(true)
  setFailedExport(null)
  try{
   const {downloadCsv}=await withRequestDeadline(5000,()=>import("../lib/export-csv"))
   downloadCsv(config.exportFile,copy.headers,r.data.map(item=>[item.title,item.subtitle,item.status,item.when]))
  }catch{setFailedExport(kind)}
  finally{inFlight.current=false;setExporting(false)}
 }
 return <section className="card">
  <div className="row"><h2>{copy.titles[kind]}</h2><div className="row"><Refresh label={copy.refresh} onClick={()=>{setFailedExport(null);r.refresh()}}/>
   <button type="button" disabled={exporting||r.loading||Boolean(r.error)||!r.data?.length}
    onClick={()=>void exportCurrent()}>{exporting?copy.pending:copy.button}</button>
  </div></div>
  {failedExport===kind&&<p role="alert" className="error">{copy.failure}</p>}
  <WhenLoading loading={r.loading} error={r.error} loadingLabel={copy.loading} failureLabel={copy.readError}>
   <DataList empty={!r.data?.length} emptyLabel={copy.empty}>{r.data?.map(item=><li key={item.id}>
    <div className="row"><strong>{item.title}</strong><span className="muted">{item.status}</span></div>
    <p>{item.subtitle}</p><p className="muted"><Timestamp value={item.when} locale={locale}/></p>
   </li>)}</DataList>
  </WhenLoading>
  <p className="muted">{copy.note}</p>
 </section>
}
