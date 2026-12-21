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

const views=["workplaces","inventory","incidents","sales"] as const
type View=typeof views[number]
const operationsCopy={
 nl:{
  title:"Werkplekken, inventaris en incidenten",navigation:"Operationeel overzicht",tabs:["Werkplekken","Inventaris","Mijn incidenten","Verkoop"],
  refresh:"Vernieuwen",loading:"Gegevens worden opgehaald…",failure:"Gegevens tijdelijk onbereikbaar. Probeer opnieuw.",empty:"Geen gegevens beschikbaar voor je huidige toegang.",
  staffing:"Streefbezetting",noDescription:"Geen omschrijving",inventory:"Beschikbare inventaris",material:"Materiaal",
  available:"Beschikbaar",missing:"Ontbrekend",damaged:"Defect",stockHelp:"Gebruik de voorraadbewegingen om uitgifte, tekorten en correcties na te kijken.",
  movements:"Bewegingen laden…",sales:"Verkoop laden…",incidents:"Mijn incidentmeldingen",incident:"Incident",incidentForm:"Incidentformulier laden…",
  status:{open:"Open",acknowledged:"Ontvangst bevestigd",resolved:"Opgelost"},urgency:{normal:"Normaal",high:"Hoog",urgent:"Urgent"},unknown:"Onbekend",
 },
 fr:{
  title:"Postes, inventaire et incidents",navigation:"Vue d’ensemble des opérations",tabs:["Postes","Inventaire","Mes incidents","Ventes"],
  refresh:"Actualiser",loading:"Chargement des données…",failure:"Données temporairement indisponibles. Réessayez.",empty:"Aucune donnée disponible pour votre niveau d’accès.",
  staffing:"Effectif cible",noDescription:"Aucune description",inventory:"Inventaire disponible",material:"Matériel",
  available:"Disponible",missing:"Manquant",damaged:"Endommagé",stockHelp:"Consultez les mouvements de stock pour vérifier les sorties, les manquants et les corrections.",
  movements:"Chargement des mouvements…",sales:"Chargement des ventes…",incidents:"Mes signalements d’incident",incident:"Incident",incidentForm:"Chargement du formulaire…",
  status:{open:"Ouvert",acknowledged:"Réception confirmée",resolved:"Résolu"},urgency:{normal:"Normale",high:"Élevée",urgent:"Urgente"},unknown:"Inconnu",
 },
 en:{
  title:"Workplaces, inventory and incidents",navigation:"Operations overview",tabs:["Workplaces","Inventory","My incidents","Sales"],
  refresh:"Refresh",loading:"Loading data…",failure:"Data temporarily unavailable. Try again.",empty:"No data available for your current access.",
  staffing:"Target staffing",noDescription:"No description",inventory:"Available inventory",material:"Equipment",
  available:"Available",missing:"Missing",damaged:"Damaged",stockHelp:"Use inventory movements to review issues, shortages and corrections.",
  movements:"Loading movements…",sales:"Loading sales…",incidents:"My incident reports",incident:"Incident",incidentForm:"Loading the incident form…",
  status:{open:"Open",acknowledged:"Receipt acknowledged",resolved:"Resolved"},urgency:{normal:"Normal",high:"High",urgent:"Urgent"},unknown:"Unknown",
 },
 de:{
  title:"Arbeitsplätze, Inventar und Vorfälle",navigation:"Betriebsübersicht",tabs:["Arbeitsplätze","Inventar","Meine Vorfälle","Verkäufe"],
  refresh:"Aktualisieren",loading:"Daten werden geladen…",failure:"Daten vorübergehend nicht verfügbar. Versuche es erneut.",empty:"Für deinen aktuellen Zugriff sind keine Daten verfügbar.",
  staffing:"Sollbesetzung",noDescription:"Keine Beschreibung",inventory:"Verfügbares Inventar",material:"Material",
  available:"Verfügbar",missing:"Fehlend",damaged:"Beschädigt",stockHelp:"Prüfe Ausgaben, Fehlbestände und Korrekturen anhand der Bestandsbewegungen.",
  movements:"Bewegungen werden geladen…",sales:"Verkäufe werden geladen…",incidents:"Meine Vorfallmeldungen",incident:"Vorfall",incidentForm:"Vorfallformular wird geladen…",
  status:{open:"Offen",acknowledged:"Empfang bestätigt",resolved:"Erledigt"},urgency:{normal:"Normal",high:"Hoch",urgent:"Dringend"},unknown:"Unbekannt",
 },
} as const
function dictionaryLabel(values:Readonly<Record<string,string>>,key:string,fallback:string){
 return Object.hasOwn(values,key)?values[key]:fallback
}
export default function Operations(){
 const uid=useSession().identity!.id
 const [view,setView]=useState<View>("workplaces")
 const t=operationsCopy[useLocale().locale]
 return <><h1>{t.title}</h1>
  <nav className="nav" aria-label={t.navigation}>
  {views.map((key,index)=><button type="button" key={key} className={view===key?"primary":""} aria-pressed={view===key} onClick={()=>setView(key)}>{t.tabs[index]}</button>)}
  </nav>
  <div style={{paddingTop:"1rem"}}>{view==="workplaces"?<Workplaces uid={uid}/>:view==="inventory"?<Inventory uid={uid}/>:view==="incidents"?<Incidents uid={uid}/>:<Suspense fallback={t.sales}><HistoryPanel kind="sales"/></Suspense>}</div>
 </>
}
function Workplaces({uid}:{uid:string}){
 const {locale}=useLocale(),scannerCopy=scanCopy[locale],t=operationsCopy[locale]
 const [selectedScanner,setSelectedScanner]=useState<string|null>(null)
 const r=usePrivateQuery<Workplace[]>(uid,"workplaces",allowedWorkplaces)
 return <section className="card"><div className="row"><h2>{t.tabs[0]}</h2><Refresh label={t.refresh} onClick={r.refresh}/></div>
  <WhenLoading loading={r.loading} error={r.error} loadingLabel={t.loading} failureLabel={t.failure}><DataList empty={!r.data?.length} emptyLabel={t.empty}>
   {r.data?.map(p=><li key={p.id}><div className="row"><strong>{p.name}</strong><span className="muted">{t.staffing} {p.target_staff??"—"}</span></div>
    <p>{p.description||t.noDescription}</p>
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
 const t=operationsCopy[useLocale().locale]
 const r=usePrivateQuery<InventoryItem[]>(uid,"inventory",allowedInventory)
 return <section className="card"><div className="row"><h2>{t.inventory}</h2><div className="row"><Refresh label={t.refresh} onClick={r.refresh}/>
  <LocalCsvExport kind="inventory" rows={r.loading||r.error?null:r.data?.map(x=>[x.name,x.category,x.available_quantity,x.total_quantity,x.missing_quantity,x.damaged_quantity])??null}/></div></div>
  <WhenLoading loading={r.loading} error={r.error} loadingLabel={t.loading} failureLabel={t.failure}><DataList empty={!r.data?.length} emptyLabel={t.empty}>
   {r.data?.map(item=><li key={item.id}><div className="row"><strong>{item.name}</strong><span className="muted">{item.category||t.material}</span></div>
    <p>{t.available}: {item.available_quantity} / {item.total_quantity} · {t.missing}: {item.missing_quantity} · {t.damaged}: {item.damaged_quantity}</p>
   </li>)}
  </DataList></WhenLoading><p className="muted">{t.stockHelp}</p><Suspense fallback={t.movements}><HistoryPanel kind="movements"/></Suspense></section>
}
const incidentAcknowledgementCopy={
 nl:{button:"Bevestig ontvangst (verantwoordelijke)",waiting:"Ontvangst bevestigen…",unconfirmed:"De ontvangst is niet bevestigd. Controleer de vernieuwde meldingen vóór je opnieuw probeert."},
 en:{button:"Acknowledge receipt (supervisor)",waiting:"Acknowledging receipt…",unconfirmed:"Receipt could not be confirmed. Check the refreshed reports before trying again."},
 fr:{button:"Confirmer la réception (responsable)",waiting:"Confirmation de la réception…",unconfirmed:"La réception n’a pas pu être confirmée. Vérifiez la liste actualisée avant de réessayer."},
 de:{button:"Empfang bestätigen (Verantwortliche)",waiting:"Empfang wird bestätigt…",unconfirmed:"Der Empfang konnte nicht bestätigt werden. Prüfe die aktualisierten Meldungen, bevor du es erneut versuchst."},
} as const
function Incidents({uid}:{uid:string}){
 const r=usePrivateQuery<Incident[]>(uid,"my-incidents",signal=>ownIncidents(uid,signal))
 const {locale}=useLocale(),copy=incidentAcknowledgementCopy[locale],t=operationsCopy[locale]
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
 return <section className="card"><div className="row"><h2>{t.incidents}</h2><Refresh label={t.refresh} onClick={r.refresh}/></div>
 {error&&<p role="alert" className="error">{copy.unconfirmed}</p>}
 <WhenLoading loading={r.loading} error={r.error} loadingLabel={t.loading} failureLabel={t.failure}><DataList empty={!r.data?.length} emptyLabel={t.empty}>
  {r.data?.map(item=><li key={item.id}>
   <div className="row"><strong>{item.urgency?dictionaryLabel(t.urgency,item.urgency,t.incident):t.incident}</strong><span className="muted">{dictionaryLabel(t.status,item.status,t.unknown)}</span></div>
   <p>{item.description||item.message||"—"}</p><p className="muted"><Timestamp value={item.created_at} locale={locale}/></p>
   {canAcknowledge(item.id,item.status)&&<button type="button" className="primary" disabled={busy!==null} onClick={()=>void ack(item.id)}>{busy===item.id?copy.waiting:copy.button}</button>}
  </li>)}
 </DataList></WhenLoading>
 <Suspense fallback={t.incidentForm}><IncidentReport onSubmitted={r.refresh}/></Suspense>
 </section>
}
