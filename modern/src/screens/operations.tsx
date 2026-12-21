import {Suspense,lazy,useRef,useState} from "react"
const HistoryPanel=lazy(()=>import("../components/history-panel"))
const IncidentReport=lazy(()=>import("./incident-report"))
const WeeztixScanner=lazy(()=>import("../components/weeztix-scanner"))
import {useSession} from "../lib/session"
import {usePrivateQuery} from "../lib/use-private-query"
import {allowedWorkplaces,allowedInventory,ownIncidents,type Workplace,type InventoryItem,type Incident} from "../lib/operational-reads"
import {LocalCsvExport} from "../components/local-csv-export"
import {DataList,Refresh,Timestamp,WhenLoading} from "../components/data-ui"
import {writesAvailable,acknowledgeAllowedIncident} from "../lib/operational-mutations"
import {isEntranceWorkplace,scanCopy} from "../shared/weeztix-scan"
import {useLocale} from "../lib/use-locale"

type View="workplaces"|"inventory"|"incidents"|"sales"
export default function Operations(){
 const uid=useSession().identity!.id
 const [view,setView]=useState<View>("workplaces")
 return <><h1>Werkplekken, inventaris en incidenten</h1>
  <nav className="nav" aria-label="Operationeel overzicht">
  {([["workplaces","Werkplekken"],["inventory","Inventaris"],["incidents","Mijn incidenten"],["sales","Verkoop"]] as const)
   .map(([key,label])=><button type="button" key={key} className={view===key?"primary":""} aria-pressed={view===key} onClick={()=>setView(key)}>{label}</button>)}
  </nav>
  <div style={{paddingTop:"1rem"}}>{view==="workplaces"?<Workplaces uid={uid}/>:view==="inventory"?<Inventory uid={uid}/>:view==="incidents"?<Incidents uid={uid}/>:<Suspense fallback="Verkoop laden…"><HistoryPanel kind="sales"/></Suspense>}</div>
 </>
}
function Workplaces({uid}:{uid:string}){
 const {locale}=useLocale(),scannerCopy=scanCopy[locale]
 const [selectedScanner,setSelectedScanner]=useState<string|null>(null)
 const r=usePrivateQuery<Workplace[]>(uid,"workplaces",allowedWorkplaces)
 return <section className="card"><div className="row"><h2>Werkplekken</h2><Refresh onClick={r.refresh}/></div>
  <WhenLoading loading={r.loading} error={r.error}><DataList empty={!r.data?.length}>
   {r.data?.map(p=><li key={p.id}><div className="row"><strong>{p.name}</strong><span className="muted">Streefbezetting {p.target_staff??"—"}</span></div>
    <p>{p.description||"Geen omschrijving"}</p>
    {isEntranceWorkplace(p.name)&&<div>
     <button type="button" aria-expanded={selectedScanner===p.id}
      onClick={()=>setSelectedScanner(s=>s===p.id?null:p.id)}>
      {selectedScanner===p.id?scannerCopy.close:scannerCopy.open}
     </button>
     {selectedScanner===p.id&&<Suspense fallback={scannerCopy.loadingDecoder}>
      <WeeztixScanner key={p.id} eventId={p.event_id} workplaceId={p.id}/>
     </Suspense>}
    </div>}
   </li>)}
  </DataList></WhenLoading></section>
}
function Inventory({uid}:{uid:string}){
 const r=usePrivateQuery<InventoryItem[]>(uid,"inventory",allowedInventory)
 return <section className="card"><div className="row"><h2>Beschikbare inventaris</h2><div className="row"><Refresh onClick={r.refresh}/>
  <LocalCsvExport kind="inventory" rows={r.loading||r.error?null:r.data?.map(x=>[x.name,x.category,x.available_quantity,x.total_quantity,x.missing_quantity,x.damaged_quantity])??null}/></div></div>
  <WhenLoading loading={r.loading} error={r.error}><DataList empty={!r.data?.length}>
   {r.data?.map(item=><li key={item.id}><div className="row"><strong>{item.name}</strong><span className="muted">{item.category||"Materiaal"}</span></div>
    <p>Beschikbaar: {item.available_quantity} / {item.total_quantity} · Ontbrekend: {item.missing_quantity} · Defect: {item.damaged_quantity}</p>
   </li>)}
  </DataList></WhenLoading><p className="muted">Uitgifte, tekorten en definitieve inventariscorrecties blijven in de bestaande gecontroleerde workflows.</p><Suspense fallback="Bewegingen laden…"><HistoryPanel kind="movements"/></Suspense></section>
}
const incidentAcknowledgementCopy={
 nl:{button:"Bevestig ontvangst (verantwoordelijke)",waiting:"Ontvangst bevestigen…",unconfirmed:"De ontvangst is niet bevestigd. Controleer de vernieuwde meldingen vóór je opnieuw probeert."},
 en:{button:"Acknowledge receipt (supervisor)",waiting:"Acknowledging receipt…",unconfirmed:"Receipt could not be confirmed. Check the refreshed reports before trying again."},
 fr:{button:"Confirmer la réception (responsable)",waiting:"Confirmation de la réception…",unconfirmed:"La réception n’a pas pu être confirmée. Vérifiez la liste actualisée avant de réessayer."},
 de:{button:"Empfang bestätigen (Verantwortliche)",waiting:"Empfang wird bestätigt…",unconfirmed:"Der Empfang konnte nicht bestätigt werden. Prüfe die aktualisierten Meldungen, bevor du es erneut versuchst."},
} as const
function Incidents({uid}:{uid:string}){
 const r=usePrivateQuery<Incident[]>(uid,"my-incidents",signal=>ownIncidents(uid,signal))
 const copy=incidentAcknowledgementCopy[useLocale().locale]
 const [busy,setBusy]=useState<string|null>(null)
 const [error,setError]=useState(false)
 const inFlight=useRef(false)
 const confirmed=useRef(new Set<string>())
 const blockedSnapshots=useRef(new Map<string,Incident[]>())
 const current=useRef(r);current.current=r
 function canAcknowledge(id:string,status:Incident["status"]){
  const read=current.current
  return writesAvailable()&&!read.loading&&!read.error&&!confirmed.current.has(id)&&
   status==="open"&&
   blockedSnapshots.current.get(id)!==read.data
 }
 async function ack(id:string){
  if(inFlight.current)return
  const snapshot=current.current.data
  const row=snapshot?.find(item=>item.id===id)
  if(!row||!canAcknowledge(id,row.status))return
  inFlight.current=true
  setBusy(id);setError(false)
  try{
   await acknowledgeAllowedIncident(id)
   confirmed.current.add(id)
   blockedSnapshots.current.delete(id)
  }catch{
   if(snapshot)blockedSnapshots.current.set(id,snapshot)
   setError(true)
  }finally{
   current.current.refresh()
   inFlight.current=false
   setBusy(null)
  }
 }
 return <section className="card"><div className="row"><h2>Mijn incidentmeldingen</h2><Refresh onClick={r.refresh}/></div>
 {error&&<p role="alert" className="error">{copy.unconfirmed}</p>}
 <WhenLoading loading={r.loading} error={r.error}><DataList empty={!r.data?.length}>
  {r.data?.map(item=><li key={item.id}>
   <div className="row"><strong>{item.urgency||"Incident"}</strong><span className="muted">{item.status}</span></div>
   <p>{item.description||item.message||"—"}</p><p className="muted"><Timestamp value={item.created_at}/></p>
   {canAcknowledge(item.id,item.status)&&<button type="button" className="primary" disabled={busy!==null} onClick={()=>void ack(item.id)}>{busy===item.id?copy.waiting:copy.button}</button>}
  </li>)}
 </DataList></WhenLoading>
 <Suspense fallback="Incidentformulier laden…"><IncidentReport onSubmitted={r.refresh}/></Suspense>
 <p className="muted">Foto's, video's en duurzame offline replay zijn nog niet gemigreerd.</p>
 </section>
}
