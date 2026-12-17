'use client'

import {useEffect,useMemo,useState,useSyncExternalStore} from 'react'
import {LANGUAGE_APPLIED_EVENT,initialUiLocale,parseUiLocale,type SupportedUiLocale} from '@/lib/locale-preferences'
import {isActionableMakerStatus,makerIncidentPrompt} from '@/lib/god-mode-error-triage'
import {godReportHref} from '@/lib/god-mode-environments'
import {withRequestDeadline} from '@/lib/request-deadline'

type ErrorLog={id:string;error_name?:string|null;error_message:string;route:string;status:string;created_at:string}
type RecoveryLog={id:string;check_type:string;status:string;checked_at:string}
type AuditLog={id:string;action:string;entity_type:string;created_at:string}
type Snapshot={errors:ErrorLog[];recovery:RecoveryLog[];audit:AuditLog[]}
type PlatformLog={timestamp:string;source:string;message:string}
const EMPTY_PLATFORM_LOGS:PlatformLog[]=[]
type Source='errors'|'recovery'|'audit'|'platform'|'cloudflare'
const dictionary={
 nl:{productionIntro:'Geregistreerde productie-fouten, herstelcontroles en auditgebeurtenissen. Alleen-lezen; de beheerverbinding moet toegang tot productie hebben.',heading:'App- en systeemlogs',intro:'Echte geregistreerde fout-, herstel- en auditgebeurtenissen van main-test. Geen productiegegevens.',
  refresh:'Vernieuwen',loading:'Logregistraties ophalen…',error:'De loggegevens zijn niet beschikbaar. Controleer de status van de databasekoppeling.',
  errors:'Appfouten',recovery:'Zelfherstel en controles',audit:'Wijzigingsaudit',search:'Zoeken in logs…',
  empty:'Geen registraties gevonden voor dit filter.',detail:'Details',timestamp:'Tijdstip',status:'Status',route:'Pagina',count:'Aantal meldingen',
  diagnose:'Onderzoek met AI',note:'Supabase-platformlogs tonen maximaal het laatste uur via de beveiligde beheerverbinding. Cloudflare-runtime­logs zijn via een afzonderlijk Observability-token beschikbaar; GitHub Actions-logs staan onder Versies & CI.',
  limited:'Laatste 100 per bron',all:'Alle bronnen',platform:'Supabase-platform',cloudflare:'Cloudflare Worker',cloudflareUnavailable:'Cloudflare-runtime-logs niet beschikbaar.',platformUnavailable:'Platformlogs niet beschikbaar.'},
 fr:{productionIntro:'Erreurs, contrôles de récupération et audit de production. Lecture seule ; une connexion autorisée est nécessaire.',heading:'Journaux applicatifs et système',intro:'Erreurs, récupération et audit enregistrés sur main-test. Aucune donnée de production.',
  refresh:'Actualiser',loading:'Chargement des journaux…',error:'Journaux indisponibles. Vérifiez la connexion de la base.',
  errors:'Erreurs de l’app',recovery:'Récupération et contrôles',audit:'Audit des modifications',search:'Rechercher dans les journaux…',
  empty:'Aucun résultat pour ce filtre.',detail:'Détails',timestamp:'Date',status:'État',route:'Page',count:'Nombre de signalements',
  diagnose:'Analyser avec IA',note:'Les journaux de plateforme Supabase couvrent la dernière heure via une connexion autorisée. Les journaux Cloudflare nécessitent un jeton Observability distinct ; GitHub Actions reste disponible sous Versions et CI.',
  limited:'100 derniers par source',all:'Toutes les sources',platform:'Plateforme Supabase',cloudflare:'Worker Cloudflare',cloudflareUnavailable:'Journaux d’exécution Cloudflare indisponibles.',platformUnavailable:'Journaux de plateforme indisponibles.'},
 en:{productionIntro:'Recorded production errors, recovery checks and audit events. Read only; an authorized production database connection is required.',heading:'App and system logs',intro:'Recorded main-test errors, recovery checks and audit events. No production data.',
  refresh:'Refresh',loading:'Loading logs…',error:'Logs unavailable. Check the database connection.',
  errors:'App errors',recovery:'Recovery and checks',audit:'Change audit',search:'Search logs…',
  empty:'No entries match this filter.',detail:'Details',timestamp:'Timestamp',status:'Status',route:'Page',count:'Report count',
  diagnose:'Diagnose with AI',note:'Supabase platform logs cover up to the last hour through an authorized connection. Cloudflare runtime logs require a separate Observability token; see Versions & CI for GitHub Actions logs.',
  limited:'Latest 100 per source',all:'All sources',platform:'Supabase platform',cloudflare:'Cloudflare Worker',cloudflareUnavailable:'Cloudflare runtime logs unavailable.',platformUnavailable:'Platform logs unavailable.'},
 de:{productionIntro:'Gespeicherte Produktionsfehler, Wiederherstellungsprüfungen und Auditereignisse. Nur lesbar; ein berechtigter Datenbankzugang ist erforderlich.',heading:'App- und Systemprotokolle',intro:'Gespeicherte Fehler-, Reparatur- und Auditereignisse der Main-Testumgebung. Keine Produktionsdaten.',
  refresh:'Aktualisieren',loading:'Protokolle werden geladen…',error:'Protokolle sind nicht verfügbar. Prüfe die Datenbankverbindung.',
  errors:'App-Fehler',recovery:'Wiederherstellung und Prüfungen',audit:'Änderungsaudit',search:'Protokolle durchsuchen…',
  empty:'Keine passenden Einträge.',detail:'Details',timestamp:'Zeitpunkt',status:'Status',route:'Seite',count:'Anzahl Meldungen',
  diagnose:'Mit KI analysieren',note:'Supabase-Plattformprotokolle zeigen die letzte Stunde über eine autorisierte Verbindung. Cloudflare-Laufzeitprotokolle erfordern ein separates Observability-Token; GitHub Actions unter Versionen & CI.',
  limited:'Letzte 100 je Quelle',all:'Alle Quellen',platform:'Supabase-Plattform',cloudflare:'Cloudflare Worker',cloudflareUnavailable:'Cloudflare-Laufzeitprotokolle nicht verfügbar.',platformUnavailable:'Plattformprotokolle nicht verfügbar.'},
} as const

const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
const rowsMatch=(value:unknown,keys:readonly string[],dateKey:string):value is Record<string,unknown>[]=>Array.isArray(value)&&value.length<=100&&
 value.every(row=>record(row)&&keys.every(key=>typeof row[key]==='string')&&
  typeof row[dateKey]==='string'&&Number.isFinite(Date.parse(row[dateKey])))

const validSnapshot=(value:unknown):value is Snapshot=>record(value)&&
 rowsMatch(value.errors,['id','error_message','route','status','created_at'],'created_at')&&
 value.errors.every(row=>row.error_name===undefined||row.error_name===null||typeof row.error_name==='string')&&
 rowsMatch(value.recovery,['id','check_type','status','checked_at'],'checked_at')&&
 rowsMatch(value.audit,['id','action','entity_type','created_at'],'created_at')
const validPlatformLogs=(value:unknown):value is PlatformLog[]=>rowsMatch(value,['timestamp','source','message'],'timestamp')

async function logPayload(response:Response,environment:'main'|'production'){
 if(!response.ok)throw Error('Logs unavailable')
 const json:unknown=await response.json()
 if(!record(json)||json.environment!==environment)throw Error('Unconfirmed log environment')
 return json.logs
}

function readLogs(url:string,environment:'main'|'production',cancel:AbortSignal){
 return withRequestDeadline(25_000,async signal=>logPayload(
  await fetch(url,{signal,cache:'no-store'}),environment
 ),cancel)
}

const openIncident={
 nl:{main:'Foutrapport openen in Main',production:'Foutrapport openen in Productie'},
 fr:{main:'Ouvrir le signalement dans Main',production:'Ouvrir le signalement en production'},
 en:{main:'Open incident in Main',production:'Open incident in Production'},
 de:{main:'Fehlerbericht in Main öffnen',production:'Fehlerbericht in Produktion öffnen'},
} as const

export function MakerLogs({onDiagnose,environment,externalDiagnosis=false}:{onDiagnose:(id:string,prompt:string)=>void;environment:'main'|'production';externalDiagnosis?:boolean}){
 const locale=useSyncExternalStore(
  notify=>{window.addEventListener(LANGUAGE_APPLIED_EVENT,notify);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,notify)},
  ()=>parseUiLocale(document.documentElement.lang)||initialUiLocale(),
  ()=>'nl' as SupportedUiLocale,
 )
 const t=dictionary[locale]
 const [snapshotState,setSnapshot]=useState<{environment:'main'|'production';rows:Snapshot}|null>(null)
 const [platformState,setPlatformLogs]=useState<{environment:'main'|'production';logs:PlatformLog[]}|null>(null)
 const [platformError,setPlatformError]=useState(false)
 const [cloudflareState,setCloudflareLogs]=useState<{environment:'main'|'production';logs:PlatformLog[]}|null>(null)
 const [cloudflareError,setCloudflareError]=useState(false)
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState(false)
 const [appGeneration,setAppGeneration]=useState(0)
 const [platformGeneration,setPlatformGeneration]=useState(0)
 const [cloudflareGeneration,setCloudflareGeneration]=useState(0)
 const [source,setSource]=useState<Source|'all'>('all')
 const [search,setSearch]=useState('')
 const snapshot=snapshotState?.environment===environment?snapshotState.rows:null
 const platformLogs=platformState?.environment===environment?platformState.logs:EMPTY_PLATFORM_LOGS
 const cloudflareLogs=cloudflareState?.environment===environment?cloudflareState.logs:EMPTY_PLATFORM_LOGS
 const counts={
  errors:snapshot?.errors.length,recovery:snapshot?.recovery.length,audit:snapshot?.audit.length,
  platform:platformState?.environment===environment?platformLogs.length:undefined,
  cloudflare:cloudflareState?.environment===environment?cloudflareLogs.length:undefined,
 }
 const platformPending=!platformState&&!platformError
 const cloudflarePending=!cloudflareState&&!cloudflareError
 const relevantPending=source==='platform'?platformPending:source==='cloudflare'?cloudflarePending:
  source==='all'?loading||platformPending||cloudflarePending:loading
 const relevantError=source==='platform'?platformError:source==='cloudflare'?cloudflareError:
  source==='all'?error||platformError||cloudflareError:error
 useEffect(()=>{
  const controller=new AbortController()
  void readLogs('/api/god/platform-logs?environment='+environment+'&limit=100',environment,controller.signal)
   .then(value=>{
    if(!validPlatformLogs(value))throw Error('Unconfirmed platform logs')
    return value
   })
   .then(logs=>{if(!controller.signal.aborted){setPlatformLogs({environment,logs});setPlatformError(false)}})
   .catch(()=>{if(!controller.signal.aborted){setPlatformLogs(null);setPlatformError(true)}})
  return()=>controller.abort()
 },[platformGeneration,environment])
 useEffect(()=>{
  const controller=new AbortController()
  void readLogs('/api/god/cloudflare-logs?environment='+environment+'&limit=100',environment,controller.signal)
   .then(value=>{
    if(!validPlatformLogs(value))throw Error('Unconfirmed Cloudflare logs')
    return value
   })
   .then(logs=>{if(!controller.signal.aborted){setCloudflareLogs({environment,logs});setCloudflareError(false)}})
   .catch(()=>{if(!controller.signal.aborted){setCloudflareLogs(null);setCloudflareError(true)}})
  return()=>controller.abort()
 },[cloudflareGeneration,environment])
 useEffect(()=>{
  const controller=new AbortController()
  void readLogs('/api/god/logs?environment='+environment+'&limit=100',environment,controller.signal)
   .then(value=>{
    if(!validSnapshot(value))throw Error('Unconfirmed logs')
    return value
   })
   .then(rows=>{if(!controller.signal.aborted){setSnapshot({environment,rows});setError(false)}})
   .catch(()=>{if(!controller.signal.aborted){setSnapshot(null);setError(true)}})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
  return()=>controller.abort()
 },[appGeneration,environment])
 const refresh=()=>{
  if(source==='all'||source==='platform'){
   setPlatformLogs(null);setPlatformError(false);setPlatformGeneration(x=>x+1)
  }
  if(source==='all'||source==='cloudflare'){
   setCloudflareLogs(null);setCloudflareError(false);setCloudflareGeneration(x=>x+1)
  }
  if(source!=='platform'&&source!=='cloudflare'){
   setLoading(true);setError(false);setSnapshot(null);setAppGeneration(x=>x+1)
  }
 }
 const rows=useMemo(()=>{
  const all=[
   ...(snapshot?.errors||[]).map(r=>({key:r.id,kind:'errors' as const,date:r.created_at,heading:r.error_name||'Application error',message:r.error_message,detail:r.route,level:r.status,report:r})),
   ...(snapshot?.recovery||[]).map(r=>({key:r.id,kind:'recovery' as const,date:r.checked_at,heading:r.check_type,message:r.status,detail:'',level:r.status,report:null})),
   ...(snapshot?.audit||[]).map(r=>({key:r.id,kind:'audit' as const,date:r.created_at,heading:r.action,message:r.entity_type,detail:'',level:'',report:null})),
   ...platformLogs.map((r,i)=>({key:String(i)+'-'+r.timestamp,kind:'platform' as const,date:r.timestamp,heading:r.source,message:r.message,detail:'',level:'',report:null})),
   ...cloudflareLogs.map((r,i)=>({key:'cf-'+String(i)+'-'+r.timestamp,kind:'cloudflare' as const,date:r.timestamp,heading:r.source,message:r.message,detail:'',level:'',report:null})),
  ]
  const needle=search.toLocaleLowerCase()
  return all.filter(item=>(source==='all'||item.kind===source)&&
   (!needle||[item.heading,item.message,item.detail,item.level,item.date].join(' ').toLocaleLowerCase().includes(needle)))
   .sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))
 },[snapshot,search,source,platformLogs,cloudflareLogs])
 return <section className="space-y-4">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div><h2 className="text-2xl font-black">{t.heading}</h2><p className="mt-1 text-sm text-muted-foreground">{environment==='production'?t.productionIntro:t.intro}</p></div>
   <button type="button" disabled={relevantPending} onClick={refresh} className="rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-50">{t.refresh}</button>
  </div>
  <div className="grid gap-2 sm:grid-cols-6">
   {(['all','errors','recovery','audit','platform','cloudflare'] as const).map(kind=>
    <button type="button" key={kind} aria-pressed={source===kind} onClick={()=>setSource(kind)} className={'rounded-xl border p-3 text-sm font-bold '+(source===kind?'bg-violet-600 text-white':'hover:border-violet-400')}>
     {kind==='all'?t.all:t[kind]}{kind!=='all'&&counts[kind]!==undefined?' · '+counts[kind]:''}
    </button>)}
  </div>
  <input aria-label={t.search} placeholder={t.search} value={search} onChange={e=>setSearch(e.target.value)} className="w-full rounded-xl border bg-background p-3"/>
  {relevantPending&&<p role="status" className="text-sm">{t.loading}</p>}
  {error&&<p role="alert" className="rounded-xl border border-red-500/40 p-3 text-sm">{t.error}</p>}
  {platformError&&<p role="status" className="rounded-xl border border-amber-500/40 p-3 text-sm">{t.platformUnavailable}</p>}
  {cloudflareError&&<p role="status" className="rounded-xl border border-amber-500/40 p-3 text-sm">{t.cloudflareUnavailable}</p>}
  {!relevantPending&&!relevantError&&!rows.length&&<p className="rounded-xl border border-dashed p-4 text-sm">{t.empty}</p>}
  <div className="space-y-2">
   {rows.map(item=>{
    const reportLink=item.report&&isActionableMakerStatus(item.report.status)?godReportHref(environment,item.report.id):null
    const report=reportLink?item.report:null
    const handoff=externalDiagnosis?reportLink:null
    return <article key={item.kind+'-'+item.key} className="rounded-xl border p-3">
    <div className="flex flex-wrap items-start justify-between gap-3">
     <div className="min-w-0 flex-1">
      <p className="break-words font-bold">{item.heading} · {t[item.kind]}</p>
      <p className="mt-1 break-words text-sm">{item.message}</p>
      <p className="mt-1 break-all text-xs text-muted-foreground">{t.timestamp}: {new Date(item.date).toLocaleString(locale==='nl'?'nl-BE':locale)} · {t.status}: {item.level||'—'} {item.detail&&' · '+t.route+': '+item.detail}</p>
     </div>
     {handoff?<a href={handoff} data-no-translate className="rounded-lg border border-violet-500/50 px-3 py-2 text-sm font-bold">{openIncident[locale][environment]}</a>:
      report&&!externalDiagnosis?<button type="button" onClick={()=>onDiagnose(report.id,
       makerIncidentPrompt(report))} className="rounded-lg border border-violet-500/50 px-3 py-2 text-sm font-bold">{t.diagnose}</button>:null}
    </div>
   </article>})}
  </div>
  <p className="text-xs text-muted-foreground">{t.limited}. {t.note}</p>
 </section>
}
