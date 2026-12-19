'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { maxAutomationDelayMinutes, parseAutomationDelayMinutes, type AutomationAction, type AutomationTrigger } from '@/lib/automation-engine'
import {withRequestDeadline} from '@/lib/request-deadline'
import { makerAutomationHealth } from '@/lib/maker-automation-health'
import { activeUiLocale, LANGUAGE_APPLIED_EVENT } from '@/lib/locale-preferences'

const triggers = ['shift-starting','shift-started','shift-ended','break-started','task-overdue',
 'briefing-updated','incident-created','occupancy-changed','event-phase-changed'] as const satisfies readonly AutomationTrigger[]
const actions = ['notify-user','notify-responsible','notify-admin','create-task',
 'reset-briefing-confirmation','escalate-incident'] as const satisfies readonly AutomationAction[]

const formCopy={
 nl:{
  builder:'Automatiseringen',heading:'Automaties maken en bewerken',intro:'Kies een trigger, actie en voorwaarden. Dit maakt een voorstel; het activeert niets.',
  newName:'Nieuwe automatisatie',name:'Naam',status:'Status',on:'Actief',off:'Uitgeschakeld',trigger:'Trigger',action:'Actie',delay:'Vertraging (minuten)',delayHelp:'Geef een geheel aantal minuten op: 0 tot 43.200.',
  event:'Evenementscope',eventHelp:'Laat leeg voor alle evenementen.',workplace:'Werkplekscope',workplaceHelp:'Laat leeg voor alle werkplekken.',
  condition:'Extra voorwaarde',conditionHelp:'Bijvoorbeeld: alleen als niemand is ingeklokt.',message:'Bericht of sjabloon',messageHelp:'Tekst of instructie voor de actie (optioneel).',
  prepare:'AI-implementatievoorstel maken',summary:'Samenvatting',when:'Wanneer',then:'Dan',after:'Na',minute:'min.',existing:'Bestaande automaties',edit:'Bewerken via AI',
  triggers:['Shift start binnenkort','Shift gestart','Shift beëindigd','Pauze gestart','Taak te laat','Briefing gewijzigd','Help of incident gemeld','Bezetting gewijzigd','Evenementfase gewijzigd'],
  actions:['Melding naar medewerker','Melding naar verantwoordelijke','Melding naar admin','Taak aanmaken','Briefingbevestiging resetten','Incident escaleren'],
 },
 fr:{
  builder:'Automatisations',heading:'Créer et modifier les automatisations',intro:'Choisissez un déclencheur, une action et des conditions. Cela crée une proposition sans rien activer.',
  newName:'Nouvelle automatisation',name:'Nom',status:'Statut',on:'Active',off:'Désactivée',trigger:'Déclencheur',action:'Action',delay:'Délai (minutes)',delayHelp:'Saisissez un nombre entier de minutes, de 0 à 43 200.',
  event:'Événements concernés',eventHelp:'Laissez vide pour inclure tous les événements.',workplace:'Postes concernés',workplaceHelp:'Laissez vide pour inclure tous les postes.',
  condition:'Condition supplémentaire',conditionHelp:'Par exemple : seulement si personne n’a pointé.',message:'Message ou modèle',messageHelp:'Texte ou consigne pour l’action (facultatif).',
  prepare:'Créer une proposition avec l’IA',summary:'Résumé',when:'Quand',then:'Alors',after:'Après',minute:'min',existing:'Automatisations existantes',edit:'Modifier avec l’IA',
  triggers:['Prise de poste imminente','Prise de poste commencée','Fin de poste','Pause commencée','Tâche en retard','Briefing modifié','Aide ou incident signalé','Occupation modifiée','Phase de l’événement modifiée'],
  actions:['Notifier le membre du personnel','Notifier le responsable','Notifier l’administrateur','Créer une tâche','Réinitialiser la confirmation du briefing','Faire remonter l’incident'],
 },
 en:{
  builder:'Automation Builder',heading:'Create and edit automations',intro:'Choose a trigger, action, and conditions. This creates a proposal without activating anything.',
  newName:'New automation',name:'Name',status:'Status',on:'Enabled',off:'Disabled',trigger:'Trigger',action:'Action',delay:'Delay (minutes)',delayHelp:'Enter a whole number of minutes from 0 to 43,200.',
  event:'Event scope',eventHelp:'Leave blank to include all events.',workplace:'Workplace scope',workplaceHelp:'Leave blank to include all workplaces.',
  condition:'Additional condition',conditionHelp:'For example: only when nobody has clocked in.',message:'Message or template',messageHelp:'Text or instructions for the action (optional).',
  prepare:'Create AI implementation proposal',summary:'Summary',when:'When',then:'Then',after:'After',minute:'min',existing:'Existing automations',edit:'Edit with AI',
  triggers:['Shift starting soon','Shift started','Shift ended','Break started','Task overdue','Briefing updated','Help or incident reported','Occupancy changed','Event phase changed'],
  actions:['Notify staff member','Notify supervisor','Notify admin','Create task','Reset briefing confirmation','Escalate incident'],
 },
 de:{
  builder:'Automatisierungen',heading:'Automatisierungen erstellen und bearbeiten',intro:'Wähle Auslöser, Aktion und Bedingungen. So entsteht ein Vorschlag, ohne etwas zu aktivieren.',
  newName:'Neue Automatisierung',name:'Name',status:'Status',on:'Aktiv',off:'Deaktiviert',trigger:'Auslöser',action:'Aktion',delay:'Verzögerung (Minuten)',delayHelp:'Gib eine ganze Minutenzahl zwischen 0 und 43.200 ein.',
  event:'Betroffene Veranstaltungen',eventHelp:'Leer lassen, um alle Veranstaltungen einzubeziehen.',workplace:'Betroffene Arbeitsplätze',workplaceHelp:'Leer lassen, um alle Arbeitsplätze einzubeziehen.',
  condition:'Zusätzliche Bedingung',conditionHelp:'Zum Beispiel: nur wenn sich niemand eingestempelt hat.',message:'Nachricht oder Vorlage',messageHelp:'Text oder Anweisung für die Aktion (optional).',
  prepare:'KI-Umsetzungsvorschlag erstellen',summary:'Zusammenfassung',when:'Wann',then:'Dann',after:'Nach',minute:'Min.',existing:'Bestehende Automatisierungen',edit:'Mit KI bearbeiten',
  triggers:['Schicht beginnt bald','Schicht begonnen','Schicht beendet','Pause begonnen','Aufgabe überfällig','Briefing aktualisiert','Hilfe oder Vorfall gemeldet','Auslastung geändert','Veranstaltungsphase geändert'],
  actions:['Mitarbeitenden benachrichtigen','Verantwortliche benachrichtigen','Admin benachrichtigen','Aufgabe erstellen','Briefing-Bestätigung zurücksetzen','Vorfall eskalieren'],
 },
} as const

function subscribeLocale(listener:()=>void){
 window.addEventListener(LANGUAGE_APPLIED_EVENT,listener)
 return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,listener)
}
const healthLabels={
 nl:{disabled:'Uitgeschakeld',unchecked:'Nog geen geslaagde controle geregistreerd',unavailable:'Controlestatus niet beschikbaar',stale:'Laatst gemelde controle ouder dan 15 min',recent:'Recent gecontroleerd',loading:'Automatiseringen laden…',failed:'Automatiseringsstatus niet beschikbaar.',empty:'Geen bestaande automatiseringen.',enabled:'actief'},
 fr:{disabled:'Désactivée',unchecked:'Aucun contrôle réussi enregistré',unavailable:'Statut du contrôle indisponible',stale:'Dernier contrôle signalé il y a plus de 15 min',recent:'Contrôlée récemment',loading:'Chargement des automatisations…',failed:'Statut des automatisations indisponible.',empty:'Aucune automatisation trouvée.',enabled:'actives'},
 en:{disabled:'Disabled',unchecked:'No successful check recorded yet',unavailable:'Check status unavailable',stale:'Last reported check over 15 min ago',recent:'Checked recently',loading:'Loading automations…',failed:'Automation status unavailable.',empty:'No automations found.',enabled:'enabled'},
 de:{disabled:'Deaktiviert',unchecked:'Noch keine erfolgreiche Prüfung erfasst',unavailable:'Prüfstatus nicht verfügbar',stale:'Letzte gemeldete Prüfung älter als 15 Min.',recent:'Kürzlich geprüft',loading:'Automatisierungen werden geladen…',failed:'Automatisierungsstatus nicht verfügbar.',empty:'Keine Automatisierungen vorhanden.',enabled:'aktiv'},
} as const

const changeLabels={
 nl:{enable:'Inschakelen',disable:'Uitschakelen',retry:'Automatiseringen opnieuw ophalen',saved:'Automatisering opgeslagen.',uncertain:'Wijziging niet bevestigd. Controleer eerst de actuele status.'},
 fr:{enable:'Activer',disable:'Désactiver',retry:'Recharger les automatisations',saved:'Automatisation enregistrée.',uncertain:'Modification non confirmée. Vérifiez d’abord le statut actuel.'},
 en:{enable:'Enable',disable:'Disable',retry:'Reload automations',saved:'Automation saved.',uncertain:'Change not confirmed. Check the current status first.'},
 de:{enable:'Aktivieren',disable:'Deaktivieren',retry:'Automatisierungen neu laden',saved:'Automatisierung gespeichert.',uncertain:'Änderung nicht bestätigt. Bitte zuerst den aktuellen Status prüfen.'},
} as const

type ExistingRule={automation_key:string;label:string;description:string;enabled:boolean;last_run_at?:string|null}
function validRules(value:unknown):value is ExistingRule[]{
 if(!Array.isArray(value))return false
 const keys=new Set<string>()
 return value.every(rule=>{
  if(!rule||typeof rule.automation_key!=='string'||!/^[a-z0-9_-]{1,120}$/.test(rule.automation_key)||
     typeof rule.label!=='string'||typeof rule.description!=='string'||typeof rule.enabled!=='boolean'||keys.has(rule.automation_key))return false
  keys.add(rule.automation_key)
  return true
 })
}

export function GodAutomationBuilder({
  onPrepareAi,
}:{
  onPrepareAi:(prompt:string,file?:string,line?:number)=>void
}) {
  const locale=useSyncExternalStore(subscribeLocale,activeUiLocale,()=>'nl' as const)
  const health=healthLabels[locale]
  const changes=changeLabels[locale]
  const copy=formCopy[locale]
  const [draftName,setName]=useState<string|null>(null)
  const name=draftName??copy.newName
  const proposalName=name.trim()||copy.newName
  const [trigger,setTrigger]=useState<AutomationTrigger>('shift-starting')
  const [action,setAction]=useState<AutomationAction>('notify-user')
  const [delayInput,setDelay]=useState('0')
  const delay=parseAutomationDelayMinutes(delayInput)
  const [eventScope,setEventScope]=useState('')
  const [workplaceScope,setWorkplaceScope]=useState('')
  const [condition,setCondition]=useState('')
  const [message,setMessage]=useState('')
  const [enabled,setEnabled]=useState(true)
  const [existingRules,setExistingRules]=useState<ExistingRule[]>([])
  const [loadingRules,setLoadingRules]=useState(true)
  const [rulesUnavailable,setRulesUnavailable]=useState(false)
  const [observedAt,setObservedAt]=useState<number|null>(null)
  const [ruleStatus,setRuleStatus]=useState<keyof typeof changes|null>(null)
  const [saving,setSaving]=useState(false)
  const pending=useRef(false)

  const loadRules=useCallback(async (signal?:AbortSignal)=>{
    try{
      const data=await withRequestDeadline(8_000,async requestSignal=>{
        const response=await fetch('/api/god/automation-rules',{cache:'no-store',signal:requestSignal})
        if(!response.ok)throw new Error('Automation status unavailable')
        return await response.json() as {rules?:unknown}
      },signal)
      if(!validRules(data?.rules))throw new Error('Automation status unavailable')
      if(!signal?.aborted){
        setExistingRules(data.rules);setObservedAt(Date.now())
        setRulesUnavailable(false);setRuleStatus(null)
      }
    }catch{if(!signal?.aborted)setRulesUnavailable(true)}
    finally{if(!signal?.aborted)setLoadingRules(false)}
  },[])

  useEffect(()=>{
    const request=new AbortController()
    queueMicrotask(()=>{if(!request.signal.aborted)void loadRules(request.signal)})
    const clock=window.setInterval(()=>setObservedAt(Date.now()),30_000)
    return()=>{request.abort();window.clearInterval(clock)}
  },[loadRules])

  async function reloadRules(){
    if(pending.current||loadingRules)return
    pending.current=true
    setLoadingRules(true)
    try{await loadRules()}finally{pending.current=false}
  }

  async function toggleRule(rule:ExistingRule){
    if(pending.current||rulesUnavailable||loadingRules)return
    pending.current=true
    setSaving(true);setRuleStatus(null)
    try{
      await withRequestDeadline(10_000,async signal=>{
        const response=await fetch('/api/god/automation-rules',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({automation_key:rule.automation_key,enabled:!rule.enabled})})
        if(!response.ok||(await response.json())?.ok!==true)throw new Error('Unconfirmed automation change')
      })
      setExistingRules(current=>current.map(item=>item.automation_key===rule.automation_key?{...item,enabled:!rule.enabled}:item))
      setRuleStatus('saved')
    }catch{
      setRulesUnavailable(true);setRuleStatus('uncertain')
    }finally{
      pending.current=false;setSaving(false)
    }
  }

  function prepareProposal() {
    if(delay===null)return
    const proposal=[
      'Breid de bestaande automation-engine van Up Till Dawn uit met een configureerbare automatisering.',
      `Naam: ${proposalName}.`,
      `Trigger: ${trigger}.`,
      `Actie: ${action}.`,
      `Vertraging: ${delay} minuten.`,
      eventScope?`Evenementscope: ${eventScope}.`:'',
      workplaceScope?`Werkplekscope: ${workplaceScope}.`:'',
      condition?`Extra voorwaarde: ${condition}.`:'',
      message?`Bericht/template: ${message}.`:'',
      `Standaard actief: ${enabled?'ja':'nee'}.`,
      'Maak dit persistent en bewerkbaar vanuit God Mode, met validatie, auditlogging en bestaande autorisatie. Gebruik de bestaande automation-engine in plaats van een tweede systeem. Voeg zo nodig een nieuwe Supabase-migratie en God Mode API toe. Laat bestaande automaties compatibel.',
    ].filter(Boolean).join(' ')
    onPrepareAi(proposal,'lib/automation-engine.ts',1)
  }

  return <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
    <section className="space-y-4 rounded-2xl border p-5">
      <div>
        <p className="text-xs font-black uppercase tracking-[0.2em] text-violet-400">{copy.builder}</p>
        <h2 className="text-2xl font-black">{copy.heading}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{copy.intro}</p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-sm">{copy.name}<input value={name} onChange={e=>setName(e.target.value)} className="mt-1 w-full rounded-xl border bg-background p-3"/></label>
        <label className="text-sm">{copy.status}<select value={enabled?'on':'off'} onChange={e=>setEnabled(e.target.value==='on')} className="mt-1 w-full rounded-xl border bg-background p-3"><option value="on">{copy.on}</option><option value="off">{copy.off}</option></select></label>
        <label className="text-sm">{copy.trigger}<select value={trigger} onChange={e=>setTrigger(e.target.value as AutomationTrigger)} className="mt-1 w-full rounded-xl border bg-background p-3">{triggers.map((value,index)=><option key={value} value={value}>{copy.triggers[index]}</option>)}</select></label>
        <label className="text-sm">{copy.action}<select value={action} onChange={e=>setAction(e.target.value as AutomationAction)} className="mt-1 w-full rounded-xl border bg-background p-3">{actions.map((value,index)=><option key={value} value={value}>{copy.actions[index]}</option>)}</select></label>
        <div className="text-sm"><label htmlFor="god-automation-delay">{copy.delay}</label><input id="god-automation-delay" type="number" min={0} max={maxAutomationDelayMinutes} step={1} value={delayInput} onChange={e=>setDelay(e.target.value)} aria-invalid={delay===null} aria-describedby="god-automation-delay-help" className="mt-1 w-full rounded-xl border bg-background p-3"/><span id="god-automation-delay-help" className="block text-xs text-muted-foreground">{copy.delayHelp}</span></div>
        <div className="text-sm"><label htmlFor="god-automation-event">{copy.event}</label><input id="god-automation-event" value={eventScope} onChange={e=>setEventScope(e.target.value)} aria-describedby="god-automation-event-help" className="mt-1 w-full rounded-xl border bg-background p-3"/><span id="god-automation-event-help" className="block text-xs text-muted-foreground">{copy.eventHelp}</span></div>
        <div className="text-sm"><label htmlFor="god-automation-workplace">{copy.workplace}</label><input id="god-automation-workplace" value={workplaceScope} onChange={e=>setWorkplaceScope(e.target.value)} aria-describedby="god-automation-workplace-help" className="mt-1 w-full rounded-xl border bg-background p-3"/><span id="god-automation-workplace-help" className="block text-xs text-muted-foreground">{copy.workplaceHelp}</span></div>
        <div className="text-sm"><label htmlFor="god-automation-condition">{copy.condition}</label><input id="god-automation-condition" value={condition} onChange={e=>setCondition(e.target.value)} aria-describedby="god-automation-condition-help" className="mt-1 w-full rounded-xl border bg-background p-3"/><span id="god-automation-condition-help" className="block text-xs text-muted-foreground">{copy.conditionHelp}</span></div>
      </div>

      <div className="block text-sm"><label htmlFor="god-automation-message">{copy.message}</label><textarea id="god-automation-message" rows={4} value={message} onChange={e=>setMessage(e.target.value)} aria-describedby="god-automation-message-help" className="mt-1 w-full rounded-xl border bg-background p-3"/><span id="god-automation-message-help" className="block text-xs text-muted-foreground">{copy.messageHelp}</span></div>

      <button type="button" disabled={delay===null} onClick={prepareProposal} className="rounded-xl bg-violet-600 px-5 py-3 font-black text-white disabled:opacity-50">{copy.prepare}</button>
    </section>

    <aside className="space-y-4">
      <section className="rounded-2xl border p-4">
        <p className="text-xs font-black uppercase tracking-wider text-violet-400">{copy.summary}</p>
        <h3 className="mt-1 font-black">{proposalName}</h3>
        <dl className="mt-3 space-y-2 text-sm">
          <div><dt className="text-muted-foreground">{copy.when}</dt><dd>{copy.triggers[triggers.findIndex(value=>value===trigger)]}</dd></div>
          <div><dt className="text-muted-foreground">{copy.then}</dt><dd>{copy.actions[actions.findIndex(value=>value===action)]}</dd></div>
          <div><dt className="text-muted-foreground">{copy.after}</dt><dd>{delay===null?null:delay+" "+copy.minute}</dd></div>
          <div><dt className="text-muted-foreground">{copy.status}</dt><dd>{enabled?copy.on:copy.off}</dd></div>
        </dl>
      </section>

      <section className="rounded-2xl border p-4">
        <p className="text-xs font-black uppercase tracking-wider text-violet-400">{copy.existing}</p>
        <p className="mt-2 text-sm text-muted-foreground">{loadingRules?health.loading:rulesUnavailable?health.failed:!existingRules.length?health.empty:existingRules.filter(rule=>rule.enabled).length+'/'+existingRules.length+' '+health.enabled}</p>
        <div className="mt-3 max-h-80 space-y-2 overflow-auto">{existingRules.map(rule=><article key={rule.automation_key} className="rounded-lg border p-3">
          <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-bold">{rule.label}</p><p className="mt-1 text-xs text-muted-foreground">{rule.description}</p></div><span className="rounded-full border px-2 py-1 text-[10px] font-black">{rule.enabled?copy.on:copy.off}</span></div>
          <p className="mt-2 text-xs text-muted-foreground">{health[makerAutomationHealth(rule.enabled,rule.last_run_at,observedAt??NaN)]}</p>
          <div className="mt-2 grid grid-cols-2 gap-2"><button type="button" disabled={saving||loadingRules||rulesUnavailable} onClick={()=>void toggleRule(rule)} className="rounded-lg border px-3 py-2 text-xs font-bold">{rule.enabled?changes.disable:changes.enable}</button><button type="button" onClick={()=>onPrepareAi('Pas de bestaande automation rule '+rule.automation_key+' aan. Behoud de bestaande automation-engine, auditlogging en autorisatie. Regel: '+rule.label+' — '+rule.description+'.','lib/automation-engine.ts',1)} className="rounded-lg border px-3 py-2 text-xs font-bold">{copy.edit}</button></div>
        </article>)}</div>
        {rulesUnavailable&&<button type="button" disabled={loadingRules} onClick={()=>void reloadRules()} className="mt-3 rounded-lg border px-3 py-2 text-xs font-bold">{changes.retry}</button>}
        {ruleStatus&&<p role="status" className="mt-3 text-xs">{changes[ruleStatus]}</p>}
      </section>
    </aside>
  </div>
}
