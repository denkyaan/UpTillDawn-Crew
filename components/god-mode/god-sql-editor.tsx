'use client'

import {withRequestDeadline} from '@/lib/request-deadline'
import {useId,useRef,useState,useSyncExternalStore} from 'react'
import {GOD_SQL_CHECKS,godSqlDiagnosticResult,type GodSqlCheck} from '@/lib/god-managed-sql'
import { showSaveSuccess } from '@/lib/client-save-success'
import { humanizeAppError } from '@/lib/client-error-message'
import {LANGUAGE_APPLIED_EVENT,initialUiLocale,parseUiLocale,type SupportedUiLocale} from '@/lib/locale-preferences'

const templates = [
  {name:'Workflowfuncties bekijken',sql:"select p.oid::regprocedure as functie, pg_get_functiondef(p.oid) as code\nfrom pg_proc p join pg_namespace n on n.oid=p.pronamespace\nwhere n.nspname='public' and p.prokind='f' and p.proname like 'upt_%'\norder by p.proname;"},
  {name:'Automatische triggers bekijken',sql:"select event_object_table as tabel, trigger_name, event_manipulation as gebeurtenis, action_statement as actie\nfrom information_schema.triggers where trigger_schema='public'\norder by event_object_table,trigger_name;"},
  {name:'Geplande automatiseringen bekijken',sql:'select jobid,schedule,command,active from cron.job order by jobid;'},
  {name:'God Mode wijzigingenlog',sql:'select * from upt_private.god_data_audit order by changed_at desc limit 100;'},
]

const localized={
 nl:{main:'MAIN-TEST: controleer functies en automatiseringen. Wijzigingen raken productie niet.',production:'PRODUCTIE: live database. Alleen jouw expliciet bevestigde SQL-opdrachten mogen schrijven; wijzigingen worden niet teruggedraaid bij broncodeherstel.',approvalMain:'Ik heb deze SQL gecontroleerd en bevestig een wijziging aan main-test.',approvalProduction:'Ik heb deze SQL gecontroleerd en bevestig een wijziging aan de LIVE productiedatabase.',confirmation:'Typ PRODUCTION om de live databasewijziging te bevestigen',code:'PRODUCTION'},
 fr:{main:'MAIN-TEST : examinez les fonctions et automatisations. La production ne change pas.',production:'PRODUCTION : base active. Les écritures nécessitent votre confirmation explicite ; un retour arrière du code ne les annule pas.',approvalMain:'Je confirme cette modification SQL de main-test.',approvalProduction:'Je confirme cette modification de la base LIVE.',confirmation:'Saisissez PRODUCTION pour confirmer une modification en direct',code:'PRODUCTION'},
 en:{main:'MAIN-TEST: inspect functions and automation. Production remains untouched.',production:'PRODUCTION: live database. SQL writes require your explicit confirmation; source-code rollback does not undo database changes.',approvalMain:'I reviewed this SQL and approve changing main-test.',approvalProduction:'I reviewed this SQL and approve changing the LIVE production database.',confirmation:'Type PRODUCTION to confirm this live database change',code:'PRODUCTION'},
 de:{main:'MAIN-TEST: Funktionen und Automationen prüfen. Produktion bleibt unverändert.',production:'PRODUKTION: Live-Datenbank. SQL-Schreibzugriffe erfordern deine ausdrückliche Bestätigung; ein Code-Rollback setzt Datenänderungen nicht zurück.',approvalMain:'Ich habe dieses SQL geprüft und bestätige die Änderung an main-test.',approvalProduction:'Ich habe dieses SQL geprüft und bestätige die Änderung an der LIVE-Datenbank.',confirmation:'Tippe PRODUCTION zur Bestätigung dieser Live-Änderung',code:'PRODUCTION'},
} as const
const editorCopy={
 nl:{heading:'Logica, workflows en SQL',query:'SQL-opdracht',help:'Begin met alleen lezen. Controleer het resultaat en de gekozen omgeving voordat je iets wijzigt.',write:'Schrijven en structuurwijzigingen toestaan',busy:'Uitvoeren…',read:'Alleen lezen uitvoeren',apply:'Wijziging uitvoeren',failed:'Het resultaat kon niet worden opgehaald. Probeer opnieuw.',uncertain:'Het is niet zeker of de vorige wijziging uitgevoerd is. Controleer de database eerst met een leesopdracht. Herhaal de wijziging niet blind.',reviewed:'Ik heb de vorige wijziging gecontroleerd',storage:'Deze sessie kan een onbevestigde wijziging niet onthouden. Schrijven is niet gestart.',templates:['Workflowfuncties bekijken','Automatische triggers bekijken','Geplande automatiseringen bekijken','God Mode wijzigingenlog']},
 fr:{heading:'Logique, workflows et SQL',query:'Requête SQL',help:'Commencez en lecture seule. Vérifiez le résultat et l’environnement sélectionné avant toute modification.',write:'Autoriser les écritures et les changements de structure',busy:'Exécution…',read:'Exécuter en lecture seule',apply:'Exécuter la modification',failed:'Le résultat n’a pas pu être récupéré. Réessayez.',uncertain:'La modification précédente a peut-être été appliquée. Vérifiez d’abord la base en lecture seule. Ne relancez pas la modification à l’aveugle.',reviewed:'J’ai vérifié la modification précédente',storage:'Cette session ne peut pas mémoriser une modification non confirmée. Aucune écriture lancée.',templates:['Voir les fonctions de workflow','Voir les déclencheurs automatiques','Voir les automatisations planifiées','Journal des modifications God Mode']},
 en:{heading:'Logic, workflows and SQL',query:'SQL statement',help:'Start with a read-only query. Check the result and selected environment before making changes.',write:'Allow writes and schema changes',busy:'Running…',read:'Run read-only query',apply:'Apply change',failed:'The result could not be retrieved. Try again.',uncertain:'The previous change may have been applied. Check the database using a read-only query first. Do not retry the change blindly.',reviewed:'I checked the previous change',storage:'This session cannot remember an unconfirmed change. No write was started.',templates:['View workflow functions','View automatic triggers','View scheduled automations','God Mode change log']},
 de:{heading:'Logik, Workflows und SQL',query:'SQL-Anweisung',help:'Beginne mit einer Leseabfrage. Prüfe das Ergebnis und die gewählte Umgebung, bevor du Änderungen vornimmst.',write:'Schreibzugriffe und Schemaänderungen zulassen',busy:'Wird ausgeführt…',read:'Leseabfrage ausführen',apply:'Änderung ausführen',failed:'Das Ergebnis konnte nicht abgerufen werden. Versuche es erneut.',uncertain:'Die vorherige Änderung wurde möglicherweise ausgeführt. Prüfe zuerst die Datenbank mit einer Leseabfrage. Wiederhole die Änderung nicht ungeprüft.',reviewed:'Ich habe die vorherige Änderung geprüft',storage:'Diese Sitzung kann keine unbestätigte Änderung speichern. Es wurde nichts ausgeführt.',templates:['Workflow-Funktionen anzeigen','Automatische Trigger anzeigen','Geplante Automationen anzeigen','God-Mode-Änderungsprotokoll']},
} as const
const writeMarkerEvent='uptilldawn:god-sql-write-marker'

const diagnosticsCopy={
 nl:{heading:'Databasecontroles zonder sleutel',help:'Controleert alleen de database van dit portaal. Leest geen gegevens uit tabellen en wijzigt niets.',connection:'Verbinding controleren',schema:'Tabellen controleren',migrations:'Migraties bekijken',connected:'Verbinding bevestigd.',yes:'Aanwezig',no:'Ontbreekt',empty:'Geen migratieversies gevonden.',failed:'De controle is niet beschikbaar. Probeer opnieuw.'},
 fr:{heading:'Contrôles sans jeton',help:'Vérifie uniquement la base de ce portail, sans lire les données des tables ni rien modifier.',connection:'Vérifier la connexion',schema:'Vérifier les tables',migrations:'Voir les migrations',connected:'Connexion confirmée.',yes:'Présente',no:'Manquante',empty:'Aucune version de migration trouvée.',failed:'Contrôle indisponible. Réessayez.'},
 en:{heading:'Database checks without a token',help:'Checks only this portal’s database. It does not read table records or change anything.',connection:'Check connection',schema:'Check tables',migrations:'View migrations',connected:'Connection verified.',yes:'Present',no:'Missing',empty:'No migration versions found.',failed:'The check is unavailable. Try again.'},
 de:{heading:'Datenbankprüfung ohne Token',help:'Prüft nur die Datenbank dieses Portals. Liest keine Tabelleninhalte und ändert nichts.',connection:'Verbindung prüfen',schema:'Tabellen prüfen',migrations:'Migrationen ansehen',connected:'Verbindung bestätigt.',yes:'Vorhanden',no:'Fehlt',empty:'Keine Migrationsversionen gefunden.',failed:'Die Prüfung ist nicht verfügbar. Versuche es erneut.'},
} as const

export function ManagedDatabaseChecks({locale,environment}:{locale:SupportedUiLocale;environment:'main'|'production'}){
 const t=diagnosticsCopy[locale]
 const inFlight=useRef(false)
 const [busy,setBusy]=useState(false)
 const [failed,setFailed]=useState(false)
 const [result,setResult]=useState<ReturnType<typeof godSqlDiagnosticResult>>(null)
 async function check(kind:GodSqlCheck){
  if(inFlight.current)return
  inFlight.current=true;setBusy(true);setFailed(false);setResult(null)
  try{
   const body=await withRequestDeadline(12_000,async signal=>{
    const response=await fetch('/api/god/sql?diagnostic='+kind+'&environment='+environment,{cache:'no-store',signal})
    if(!response.ok)throw Error('diagnostics')
    return response.json()
   })
   const parsed=body?.environment===environment?godSqlDiagnosticResult(body.diagnostic,kind):null
   if(!parsed)throw Error('diagnostics')
   setResult(parsed)
  }catch{setFailed(true)}
  finally{inFlight.current=false;setBusy(false)}
 }
 return <section className="space-y-3 rounded-xl border p-4" aria-busy={busy}>
  <h3 className="font-bold">{t.heading}</h3>
  <p className="text-sm">{t.help}</p>
  <div className="flex flex-wrap gap-2">{GOD_SQL_CHECKS.map(kind=><button type="button" className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50" key={kind} disabled={busy} onClick={()=>void check(kind)}>{t[kind]}</button>)}</div>
  {failed&&<p role="alert" className="text-sm">{t.failed}</p>}
  {result&&<div role="status" className="text-sm">{'ok' in result?t.connected:'relations' in result?
   <ul>{result.relations?.map(row=><li key={row.name}>{row.name}: {row.exists?t.yes:t.no}</li>)}</ul>:
   result.versions?.length?<ul>{result.versions.map(version=><li key={version}>{version}</li>)}</ul>:t.empty}</div>}
 </section>
}

export function GodSqlEditor({environment='main'}:{environment?:'main'|'production'}){
  const locale=useSyncExternalStore(
    notify=>{window.addEventListener(LANGUAGE_APPLIED_EVENT,notify);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,notify)},
    ()=>parseUiLocale(document.documentElement.lang)||initialUiLocale(),
    ()=>'nl' as SupportedUiLocale,
  )
  const t=localized[locale]
  const ui=editorCopy[locale]
  const queryId=useId()
  const helpId=useId()
  const inFlight=useRef(false)
  const marker='uptilldawn:god-sql-write-pending:'+environment
  const pendingWrite=useSyncExternalStore(
    notify=>{window.addEventListener(writeMarkerEvent,notify);return()=>window.removeEventListener(writeMarkerEvent,notify)},
    ()=>{try{return sessionStorage.getItem(marker)==='1'}catch{return false}},
    ()=>false,
  )
  const inProduction=environment==='production'
  const [sql,setSql]=useState(templates[0].sql)
  const [write,setWrite]=useState(false)
  const [confirmed,setConfirmed]=useState(false)
  const [productionConfirmation,setProductionConfirmation]=useState('')
  const [busy,setBusy]=useState(false)
  const [result,setResult]=useState('')
  const [failure,setFailure]=useState('')
  function clearConfirmation(){setConfirmed(false);setProductionConfirmation('')}
  function setMarker(pending:boolean){
    if(pending)sessionStorage.setItem(marker,'1')
    else sessionStorage.removeItem(marker)
    window.dispatchEvent(new Event(writeMarkerEvent))
  }
  async function run(){
    if(inFlight.current||!sql.trim()||(write&&!confirmed)||(write&&inProduction&&productionConfirmation!=='PRODUCTION'))return
    if(write){
      try{
        if(sessionStorage.getItem(marker)==='1')return
        setMarker(true)
      }catch{clearConfirmation();setFailure(ui.storage);return}
    }
    inFlight.current=true
    setBusy(true);setResult('');setFailure('');clearConfirmation()
    try{
      const {response,data}=await withRequestDeadline(35_000,async signal=>{
        const response=await fetch('/api/god/sql',{method:'POST',headers:{'Content-Type':'application/json'},
          signal,body:JSON.stringify({action:'query',query:sql,write,environment,...(write&&inProduction?{productionConfirmation}:{})})})
        // These statuses are issued by the app before the SQL provider is called.
        if(!signal.aborted&&write&&[401,403,428].includes(response.status))setMarker(false)
        return {response,data:await response.json()}
      })
      if(!response.ok){setFailure(typeof data?.error==='string'?humanizeAppError(data.error):ui.failed);return}
      if(data?.environment!==environment||!Object.hasOwn(data,'data'))throw Error('unconfirmed SQL result')
      if(write)setMarker(false)
      setResult(JSON.stringify(data.data,null,2))
      if(write)showSaveSuccess()
    }catch{setFailure(ui.failed)}
    finally{inFlight.current=false;setBusy(false)}
  }
  return <section className="space-y-4">
    <h2 className="text-xl font-black">{ui.heading}</h2>
    <p className="text-sm text-muted-foreground">{inProduction?t.production:t.main}</p>
    <ManagedDatabaseChecks key={environment} locale={locale} environment={environment}/>
    <div className="flex flex-wrap gap-2">{templates.map((template,index)=><button type="button" disabled={busy} key={template.name} onClick={()=>{setSql(template.sql);clearConfirmation()}} className="rounded-xl border px-3 py-2 text-sm">{ui.templates[index]}</button>)}</div>
    <div className="grid gap-1">
      <label htmlFor={queryId}>{ui.query}</label><span id={helpId} className="text-sm text-muted-foreground">{ui.help}</span>
      <textarea id={queryId} aria-describedby={helpId} disabled={busy} rows={22} value={sql} spellCheck={false} onChange={e=>{setSql(e.target.value);clearConfirmation()}} className="w-full rounded-xl border bg-background p-3 font-mono text-sm"/>
    </div>
    <label className="flex items-center gap-2"><input type="checkbox" disabled={busy||(pendingWrite&&!write)} checked={write} onChange={e=>{setWrite(e.target.checked);clearConfirmation()}}/> {ui.write}</label>
    {write&&<label className="flex items-start gap-2 rounded-xl border border-amber-500/50 p-3 text-sm"><input type="checkbox" disabled={busy||pendingWrite} checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setProductionConfirmation('')}}/> {inProduction?t.approvalProduction:t.approvalMain}</label>}
    {write&&inProduction&&<label className="grid gap-1 rounded-xl border border-red-500/50 p-3 text-sm"><span>{t.confirmation}</span><input disabled={busy||pendingWrite} aria-label={t.confirmation} value={productionConfirmation} onChange={e=>setProductionConfirmation(e.target.value)} placeholder={t.code} className="rounded-lg border bg-background p-2 font-mono"/></label>}
    {pendingWrite&&!busy&&<div className="space-y-2 rounded-xl border p-3"><p role="alert">{ui.uncertain}</p><button type="button" className="rounded-lg border px-3 py-2" onClick={()=>{try{setMarker(false);clearConfirmation();setWrite(false);setFailure('')}catch{setFailure(ui.storage)}}}>{ui.reviewed}</button></div>}
    <button type="button" disabled={busy||!sql.trim()||(write&&(!confirmed||pendingWrite))||(write&&inProduction&&productionConfirmation!=='PRODUCTION')} onClick={()=>void run()} className="rounded-xl bg-violet-600 px-5 py-3 font-bold text-white disabled:opacity-50">{busy?ui.busy:write?ui.apply:ui.read}</button>
    {failure&&<p role="alert">{failure}</p>}
    {result&&<pre role="status" className="max-h-[60vh] overflow-auto rounded-xl border p-3 text-xs">{result}</pre>}
  </section>
}
