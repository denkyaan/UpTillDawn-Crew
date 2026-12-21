import {useState} from "react"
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
 label:string,
 load:(uid:string,signal:AbortSignal)=>Promise<HistoryRow[]>,
 exportFile:string
}>={
 "my-timesheets":{label:"Mijn timesheets",load:ownTimesheets,exportFile:"mijn-timesheets.csv"},
 "time-reviews":{label:"Mijn uurcorrectieaanvragen",load:ownTimeReviews,exportFile:"mijn-uurcorrecties.csv"},
 "sales":{label:"Verkooptransacties",load:(_,signal)=>allowedSales(signal),exportFile:"verkooptransacties.csv"},
 "issued-items":{label:"Mijn materiaaluitleen",load:allowedInventoryIssues,exportFile:"mijn-materiaaluitleen.csv"},
 "settlements":{label:"Materiaalteruggaven",load:allowedSettlements,exportFile:"mijn-teruggaven.csv"},
 "movements":{label:"Inventarisbewegingen",load:(_,signal)=>allowedMovements(signal),exportFile:"voorraadbewegingen.csv"},
 "ticket-imports":{label:"Ticketimports",load:(_,signal)=>adminTicketImports(signal),exportFile:"ticketimports.csv"},
 "ticket-sales":{label:"Ticketverkopen",load:(_,signal)=>adminTicketSales(signal),exportFile:"ticketverkopen.csv"},
 "contracts":{label:"Contractondertekeningen",load:(_,signal)=>adminContractSignatures(signal),exportFile:"contractstatussen.csv"},
 "admin-timesheets":{label:"Personeelstimesheets",load:(_,signal)=>adminTimesheets(signal),exportFile:"personeelstimesheets.csv"}
}
const csvCopy={
 nl:{button:"CSV exporteren",failure:"CSV kon niet worden geëxporteerd. Probeer opnieuw.",headers:["Onderwerp","Details","Status","Datum"]},
 fr:{button:"Exporter en CSV",failure:"Impossible d’exporter le CSV. Réessayez.",headers:["Sujet","Détails","Statut","Date"]},
 en:{button:"Export CSV",failure:"Could not export the CSV file. Try again.",headers:["Subject","Details","Status","Date"]},
 de:{button:"CSV exportieren",failure:"CSV konnte nicht exportiert werden. Versuche es erneut.",headers:["Betreff","Details","Status","Datum"]},
} as const

export default function HistoryPanel({kind}:{kind:HistoryKind}){
 const uid=useSession().identity!.id
 const {locale}=useLocale()
 const [failedExport,setFailedExport]=useState<HistoryKind|null>(null)
 const [exporting,setExporting]=useState(false)
 const config=specs[kind]
 const csv=csvCopy[locale]
 const r=usePrivateQuery<HistoryRow[]>(uid,"history:"+kind,signal=>config.load(uid,signal))
 async function exportCurrent(){
  if(exporting||r.loading||r.error||!r.data?.length)return
  setExporting(true)
  setFailedExport(null)
  try{
   const {downloadCsv}=await withRequestDeadline(5000,()=>import("../lib/export-csv"))
   downloadCsv(config.exportFile,csv.headers,r.data.map(item=>[item.title,item.subtitle,item.status,item.when]))
  }catch{setFailedExport(kind)}
  finally{setExporting(false)}
 }
 return <section className="card">
  <div className="row"><h2>{config.label}</h2><div className="row"><Refresh onClick={()=>{setFailedExport(null);r.refresh()}}/>
   <button type="button" disabled={exporting||r.loading||Boolean(r.error)||!r.data?.length}
    onClick={()=>void exportCurrent()}>{csv.button}</button>
  </div></div>
  {failedExport===kind&&<p role="alert" className="error">{csv.failure}</p>}
  <WhenLoading loading={r.loading} error={r.error}>
   <DataList empty={!r.data?.length}>{r.data?.map(item=><li key={item.id}>
    <div className="row"><strong>{item.title}</strong><span className="muted">{item.status}</span></div>
    <p>{item.subtitle}</p><p className="muted"><Timestamp value={item.when}/></p>
   </li>)}</DataList>
  </WhenLoading>
  <p className="muted">Actuele RLS-beveiligde gegevens. Export wordt uitsluitend op dit toestel gemaakt. Geen wijzigingen of betalingen uitgevoerd.</p>
 </section>
}
