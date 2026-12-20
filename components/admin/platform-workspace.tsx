import {eventTemplateSections,platformOperationCopy,platformSettingsCopy,platformOverviewReadCopy} from '@/lib/administration/platform-operation-receipts'
import {ConfirmedWriteForm} from '@/components/crew/task-create-form'
import {qrResourceRegistrationMessages,qrRegistrationFields,qrRegistrationFieldHelp} from '@/lib/qr-resource-registration'
import {EventTemplateApplyFields} from '@/components/events/event-template-apply-fields'
import Link from 'next/link'
import { EXPECTED_DB_MIGRATION_VERSION } from '@/lib/release-baseline'
import {eventCommandPath,type EventCommandWorkspace} from '@/lib/events/event-command-navigation'
import {administrationRoute} from '@/lib/administration/navigation'
import {belgianCalendarDay,operationalClock} from '@/lib/events/operational-clock'
import {platformLiveCenters,unavailablePlatformLiveCenters} from '@/lib/events/platform-live-centers'
import {AssetMaintenanceField} from '@/components/admin/asset-maintenance-field'
import {RetryPlatformAssetPage} from '@/components/admin/retry-platform-asset-page'
import {platformReleaseSnapshot,readPlatformRows,readPlatformRecovery} from '@/lib/administration/platform-overview-read'
import {requestUiLocale} from '@/lib/server-locale'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import { createClient } from '@/lib/supabase/crew-server'
import { PlatformAiAssistant } from '@/components/admin/platform-ai-assistant'
import { platformModuleHelp } from '@/lib/ui-field-help'
import { AutomationManager } from '@/components/admin/automation-manager'
import {
  applyEventTemplate, applyPlanningRecommendation, captureEventTemplate, createKnowledgeArticle,
  createQrResource, dismissPlanningRecommendation, generateEventReport, generatePlanningRecommendations,
  savePayRate, setFeatureRollout, snapshotPlatformConfiguration, updateAssetMetadata, restorePlatformConfiguration,
} from '@/lib/actions/platform'

const input='rounded-xl border bg-background p-3'

const releaseTexts={
 nl:{
  heading:'Releasecontrole · main',intro:'Live status uit de main-testdatabase. Een geslaagde CI/deploy is geen volledige E2E-acceptatie.',
  failed:'Releasegegevens konden niet worden geladen. Status onbekend: vrijgave geblokkeerd.',
  schema:'Databaseschema',current:'Actueel',drift:'Afwijking · blokkerend',expected:'Verwacht',actual:'Main',
  offline:'Offline synchronisatie',issue:'Probleem · blokkerend',clear:'Geen vastgestelde blokkade',failedCount:'Mislukt',stale:'Verouderd',pending:'In wachtrij',
  operational:'Operationele teststatus',noKnown:'Geen schema- of synchronisatieblokkade',unknown:'Technische blokkade of onbekende status',
  sessions:'Actieve sessies',incidents:'Open incidenten',checkins:'Check-in/out in behandeling',
  external:'Productieacceptatie NIET bevestigd: geauthenticeerde E2E voor zes rollen, externe providerverbindingen, Peppol-aflevering, bankafstemming, contractondertekening, OCR en herstel van een fysieke backup vereisen apart bewijsmateriaal.',
  environments:'Main / Production',separation:'Main is de ontwikkel- en testapp. Production is de gebruiksapp. Er bestaat geen staging-omgeving meer. Production-CI en deployment starten uitsluitend op expliciete opdracht.'
 },
 fr:{
  heading:'Contrôle de version · main',intro:"Statut en direct de la base de test main. Une CI et un déploiement réussis ne constituent pas une recette E2E complète.",
  failed:"Impossible de charger le statut. État inconnu : publication bloquée.",
  schema:'Schéma de base de données',current:'À jour',drift:'Écart · bloquant',expected:'Attendu',actual:'Main',
  offline:'Synchronisation hors ligne',issue:'Problème · bloquant',clear:'Aucun blocage détecté',failedCount:'Échecs',stale:'En retard',pending:'En attente',
  operational:'État des tests opérationnels',noKnown:'Aucun blocage connu du schéma ou de la synchronisation',unknown:'Blocage technique ou statut inconnu',
  sessions:'Sessions actives',incidents:'Incidents ouverts',checkins:'Pointages en attente',
  external:"Recette de production NON confirmée : tests E2E authentifiés des six rôles, connexions externes, livraison Peppol, rapprochement bancaire, signatures, OCR et restauration d'une sauvegarde réelle exigent des preuves distinctes.",
  environments:'Main / Production',separation:"Main sert au développement et aux tests. Production est l'application utilisée sur le terrain. Staging a été supprimé. La CI et le déploiement de Production exigent une instruction explicite."
 },
 en:{
  heading:'Release checks · main',intro:'Live status from the main test database. Passing CI/deploy does not establish complete E2E acceptance.',
  failed:'Release data could not be loaded. Status unknown; release blocked.',
  schema:'Database schema',current:'Current',drift:'Drift · blocking',expected:'Expected',actual:'Main',
  offline:'Offline synchronization',issue:'Problem · blocking',clear:'No known blocker',failedCount:'Failed',stale:'Stale',pending:'Pending',
  operational:'Operational test status',noKnown:'No known schema or sync blocker',unknown:'Technical blocker or unknown state',
  sessions:'Active sessions',incidents:'Open incidents',checkins:'Pending check-in/out',
  external:'Production acceptance NOT confirmed: six-role authenticated E2E, external providers, Peppol delivery, bank reconciliation, document signing, OCR and physical backup restoration need separate evidence.',
  environments:'Main / Production',separation:'Main is the development and test app. Production is the live app. Staging has been removed. Production CI/deployment starts only after an explicit instruction.'
 },
 de:{
  heading:'Releasekontrolle · Main',intro:'Live-Status der Main-Testdatenbank. Erfolgreiche CI/Deploy ist kein vollständiger E2E-Nachweis.',
  failed:'Releasedaten konnten nicht geladen werden. Status unbekannt; Freigabe gesperrt.',
  schema:'Datenbankschema',current:'Aktuell',drift:'Abweichung · sperrend',expected:'Erwartet',actual:'Main',
  offline:'Offline-Synchronisierung',issue:'Problem · sperrend',clear:'Keine bekannte Blockierung',failedCount:'Fehlgeschlagen',stale:'Veraltet',pending:'Ausstehend',
  operational:'Betrieblicher Teststatus',noKnown:'Keine bekannten Schema- oder Synchronisierungsblocker',unknown:'Technischer Blocker oder unbekannter Status',
  sessions:'Aktive Sitzungen',incidents:'Offene Vorfälle',checkins:'Offene Check-in/out',
  external:'Produktionsabnahme NICHT bestätigt: authentifizierte E2E-Tests für sechs Rollen, externe Anbieter, Peppol-Zustellung, Bankabgleich, Signatur, OCR und Wiederherstellung eines physischen Backups erfordern eigene Nachweise.',
  environments:'Main / Production',separation:'Main ist die Entwicklungs- und Test-App. Production ist die Live-App. Staging wurde entfernt. Production-CI und Deployment starten nur nach ausdrücklichem Auftrag.'
 }
} as const

const assetFieldNames=['asset_code','barcode','serial_number','location_label','reorder_threshold','unit_cost','asset_notes'] as const
const assetFormCopy={
 nl:[['Assetcode','Interne code om dit materiaal terug te vinden.'],['Barcode of QR','De code op het etiket.'],['Serienummer','Het nummer van de fabrikant.'],['Locatie','Waar het materiaal normaal ligt.'],['Voorraaddrempel','Waarschuw bij dit aantal beschikbare stuks of minder.'],['Eenheidskost (€)','Kostprijs van één stuk.'],['Notitie','Bijvoorbeeld de staat van het materiaal of afspraken.'],'Asset opslaan'],
 en:[['Asset code','Internal code for finding this asset.'],['Barcode or QR','The code on the label.'],['Serial number','The number assigned by the manufacturer.'],['Location','Where the asset is normally kept.'],['Stock threshold','Warn when available stock reaches this quantity or less.'],['Unit cost (€)','Cost of one item.'],['Notes','For example, asset condition or handling instructions.'],'Save asset'],
 fr:[['Code du matériel','Code interne pour retrouver le matériel.'],['Code-barres ou QR','Le code sur l’étiquette.'],['Numéro de série','Le numéro attribué par le fabricant.'],['Emplacement','L’endroit où le matériel est normalement rangé.'],['Seuil de stock','Alerte à ce nombre d’unités disponibles ou en dessous.'],['Coût unitaire (€)','Coût d’une unité.'],['Note','Par exemple, l’état du matériel ou les consignes.'],'Enregistrer le matériel'],
 de:[['Inventarcode','Interner Code zum Wiederfinden des Materials.'],['Barcode oder QR','Der Code auf dem Etikett.'],['Seriennummer','Die vom Hersteller vergebene Nummer.'],['Lagerort','Wo das Material normalerweise aufbewahrt wird.'],['Bestandsschwelle','Warnung bei dieser verfügbaren Menge oder weniger.'],['Stückpreis (€)','Kosten für ein Stück.'],['Notiz','Zum Beispiel Zustand oder Hinweise zur Nutzung.'],'Material speichern'],
} as const

const templateCaptureCopy={
 nl:['Bronevenement','Kies het evenement waarvan je onderdelen wilt bewaren.','Kies een evenement','Templatenaam','Kies een naam van minstens drie tekens.','Onderdelen om te kopiëren','Laat minstens één onderdeel aangevinkt.',['Werkplekken','Briefing','Taken','Checklists','Inventaris'],'Template opslaan','Template geweigerd. Controleer het evenement, de naam en de gekozen onderdelen.'],
 en:['Source event','Choose the event whose sections you want to save.','Choose an event','Template name','Enter a name with at least three characters.','Sections to copy','Leave at least one section checked.',['Workplaces','Briefing','Tasks','Checklists','Inventory'],'Save template','Template rejected. Check the event, name and selected sections.'],
 fr:['Événement source','Choisissez l’événement dont vous voulez enregistrer les éléments.','Choisir un événement','Nom du modèle','Saisissez un nom d’au moins trois caractères.','Éléments à copier','Laissez au moins un élément coché.',['Postes','Briefing','Tâches','Listes de contrôle','Inventaire'],'Enregistrer le modèle','Modèle refusé. Vérifiez l’événement, le nom et les éléments sélectionnés.'],
 de:['Quellveranstaltung','Wähle die Veranstaltung, deren Bereiche du speichern möchtest.','Veranstaltung auswählen','Vorlagenname','Gib einen Namen mit mindestens drei Zeichen ein.','Zu kopierende Bereiche','Lass mindestens einen Bereich ausgewählt.',['Arbeitsplätze','Briefing','Aufgaben','Checklisten','Inventar'],'Vorlage speichern','Vorlage abgelehnt. Prüfe Veranstaltung, Namen und gewählte Bereiche.'],
} as const

const rolloutFormCopy={
 nl:{fields:[['Doelgroep','Kies voor welke rol de functie wordt uitgerold.'],['Uitrolpercentage','Kies 0 tot 100% van die doelgroep.'],['Actief','Schakel deze uitrol in of uit.'],['Notitie','Optioneel. Noteer waarom je deze instelling wijzigt.']],roles:['Iedereen','Admin','Verantwoordelijke','Personeel'],save:'Opslaan'},
 en:{fields:[['Audience','Choose which role receives the feature.'],['Rollout percentage','Choose 0 to 100% of that audience.'],['Enabled','Turn this rollout on or off.'],['Note','Optional. Record why you are changing this setting.']],roles:['Everyone','Admin','Supervisor','Staff'],save:'Save'},
 fr:{fields:[['Public cible','Choisissez le rôle qui recevra la fonctionnalité.'],['Pourcentage de déploiement','Choisissez de 0 à 100 % du public cible.'],['Actif','Activez ou désactivez ce déploiement.'],['Note','Facultatif. Indiquez la raison de cette modification.']],roles:['Tout le monde','Admin','Responsable','Personnel'],save:'Enregistrer'},
 de:{fields:[['Zielgruppe','Wähle die Rolle, für die die Funktion ausgerollt wird.'],['Rollout-Prozentsatz','Wähle 0 bis 100 % dieser Zielgruppe.'],['Aktiv','Schalte diesen Rollout ein oder aus.'],['Notiz','Optional. Halte den Grund für die Änderung fest.']],roles:['Alle','Admin','Verantwortliche','Personal'],save:'Speichern'},
} as const

const snapshotFormCopy={
 nl:['Versienotitie','Optioneel. Noteer waarom je deze configuratieversie bewaart.','Configuratieversie opslaan'],
 en:['Version notes','Optional. Note why you are saving this configuration version.','Save configuration version'],
 fr:['Note de version','Facultatif. Indiquez pourquoi vous enregistrez cette version de configuration.','Enregistrer la version de configuration'],
 de:['Versionsnotiz','Optional. Notiere, warum du diese Konfigurationsversion speicherst.','Konfigurationsversion speichern'],
} as const

const knowledgeFormCopy={
 nl:[['Titel','Geef de instructie een herkenbare naam.'],['Categorie','Optioneel. Groepeer instructies op onderwerp.'],['Evenement','Kies een evenement of laat het artikel algemeen.'],['Werkplek','Een gekozen werkplek bepaalt het evenement. Kies je hierboven ook een evenement, dan moeten ze bij elkaar horen.'],['Instructie','Beschrijf de stappen die medewerkers moeten volgen.'],['Offline beschikbaar maken','Schakel dit in als medewerkers de instructie zonder internet nodig hebben.'],'Algemeen artikel','Alle werkplekken','Artikel publiceren'],
 en:[['Title','Give the instructions a recognizable name.'],['Category','Optional. Group instructions by topic.'],['Event','Select an event or keep the article general.'],['Workplace','A selected workplace sets the event. If you also select an event above, it must match the workplace.'],['Instructions','Describe the steps crew members should follow.'],['Make available offline','Enable this if crew members need the instructions without internet access.'],'General article','All workplaces','Publish article'],
 fr:[['Titre','Donnez un nom reconnaissable à la procédure.'],['Catégorie','Facultatif. Regroupez les consignes par sujet.'],['Événement','Choisissez un événement ou laissez l’article général.'],['Poste de travail','Le poste choisi détermine l’événement. Si vous choisissez aussi un événement ci-dessus, le poste doit en faire partie.'],['Consignes','Décrivez les étapes à suivre par le personnel.'],['Rendre disponible hors ligne','Activez cette option si le personnel en a besoin sans connexion Internet.'],'Article général','Tous les postes','Publier l’article'],
 de:[['Titel','Gib der Anleitung einen eindeutigen Namen.'],['Kategorie','Optional. Ordne Anleitungen nach Thema.'],['Veranstaltung','Wähle eine Veranstaltung oder lass den Artikel allgemein.'],['Arbeitsplatz','Der gewählte Arbeitsplatz bestimmt die Veranstaltung. Wählst du oben auch eine Veranstaltung, muss der Arbeitsplatz dazugehören.'],['Anleitung','Beschreibe die Schritte, die das Personal befolgen soll.'],['Offline verfügbar machen','Aktiviere dies, wenn das Personal die Anleitung ohne Internet benötigt.'],'Allgemeiner Artikel','Alle Arbeitsplätze','Artikel veröffentlichen'],
} as const
const knowledgeFields=['title','category','event_id','workplace_id','body','offline_critical'] as const

const payRateCopy={
 nl:[['Personeelslid','Kies voor wie dit tarief geldt.'],['Uurloon (€)','Het basisbedrag per gewerkt uur.'],['Werkgeversfactor','Vermenigvuldig het loon met deze factor om de totale werkgeverskost te schatten.'],['Geldig vanaf','De datum vanaf wanneer dit tarief geldt.'],['Notitie','Optionele toelichting bij de afspraak.'],'Kostentarief opslaan','Kies een personeelslid'],
 en:[['Crew member','Choose who this rate applies to.'],['Hourly wage (€)','Base amount per hour worked.'],['Employer cost multiplier','Multiply the wage by this factor to estimate total employer costs.'],['Effective from','The first date this rate applies.'],['Notes','Optional details about the agreement.'],'Save pay rate','Choose a crew member'],
 fr:[['Membre du personnel','Choisissez la personne concernée.'],['Salaire horaire (€)','Montant de base par heure prestée.'],['Coefficient de coût employeur','Multipliez le salaire par ce coefficient pour estimer le coût total employeur.'],['Date d’effet','Première date d’application de ce tarif.'],['Note','Précision facultative sur l’accord.'],'Enregistrer le tarif','Choisir une personne'],
 de:[['Personalmitglied','Wähle, für wen dieser Tarif gilt.'],['Stundenlohn (€)','Grundbetrag je gearbeiteter Stunde.'],['Arbeitgeber-Kostenfaktor','Multipliziere den Lohn mit diesem Faktor, um die gesamten Arbeitgeberkosten zu schätzen.'],['Gültig ab','Erster Geltungstag des Tarifs.'],['Notiz','Optionale Hinweise zur Vereinbarung.'],'Tarif speichern','Personalmitglied auswählen'],
} as const

const assetPageText={
 nl:{nav:'Paginering inventaris',prev:'Vorige',next:'Volgende',page:'Pagina',none:'Geen inventarisitems op deze pagina.',failed:'Inventaris kon niet worden geladen.',retry:'Opnieuw proberen'},
 en:{nav:'Inventory pagination',prev:'Previous',next:'Next',page:'Page',none:'No inventory items on this page.',failed:'Inventory could not be loaded.',retry:'Try again'},
 fr:{nav:'Pagination de l’inventaire',prev:'Précédent',next:'Suivant',page:'Page',none:'Aucun article d’inventaire sur cette page.',failed:'Impossible de charger l’inventaire.',retry:'Réessayer'},
 de:{nav:'Inventarseiten',prev:'Zurück',next:'Weiter',page:'Seite',none:'Keine Inventarartikel auf dieser Seite.',failed:'Das Inventar konnte nicht geladen werden.',retry:'Erneut versuchen'},
} as const
const assetPageSize=20

export async function PlatformWorkspace({workspace='crew',assetsPage}:{workspace?:EventCommandWorkspace;assetsPage?:string}){
  const assetPage=assetsPage&&/^[1-9]\d{0,6}$/.test(assetsPage)?Number(assetsPage):1
  const assetOffset=(assetPage-1)*assetPageSize
  const office=workspace==='administration'
  const inventoryHref=office?administrationRoute('inventory'):'/inventory'
  const eventManagerHref=office?administrationRoute('events')+'?view=management':'/events'
  const operationsHref=office?'/portals/administration?view=operations':'/admin'
  const current=await getCurrentUser()
  if(!current?.isAdmin)redirect(office?administrationRoute('settings'):'/')
  const locale=await requestUiLocale()
  const qrRegistrationCopy=qrResourceRegistrationMessages(locale)
  const qr=qrRegistrationFields[locale],qrHelp=qrRegistrationFieldHelp(locale)
  const platformMessages=platformOperationCopy(locale)
  const settingsMessages=platformSettingsCopy(locale)
  const platformRead=platformOverviewReadCopy[locale]
  const t=releaseTexts[locale]
  const assets=assetPageText[locale]
  const assetLink=(page:number)=>(office?administrationRoute('settings')+'?platform=1&':'/admin/platform?')+'assetsPage='+page+'#platform-assets'
  const s=await createClient()
  const now=new Date().toISOString()

  const [
    eventsResult,recommendationsResult,featuresResult,knowledgeResult,qrResult,templatesResult,
    versionsResult,profilesResult,workplacesResult,inventoryResult,reportsResult,recoveryResult,automationResult,releaseResult,
  ]=await Promise.all([
    readPlatformRows(signal=>s.from('events').select('id,name,status,start_at,end_at,venue,address').neq('status','archived').order('start_at').retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('planning_recommendations').select('id,event_id,workplace_id,recommended_user_id,role_name,scheduled_start,scheduled_end,score,reasons,status').eq('status','proposed').order('score',{ascending:false}).limit(100).retry(false).abortSignal(signal),3500),
    readPlatformRows(signal=>s.from('feature_rollouts').select('*').order('feature_key').retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('knowledge_articles').select('id,event_id,workplace_id,category,title,offline_critical,is_published,updated_at').order('updated_at',{ascending:false}).limit(30).retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('qr_resources').select('id,code,event_id,workplace_id,resource_type,title,route,active').order('created_at',{ascending:false}).limit(30).retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('event_templates').select('id,name,source_event_id,sections,updated_at').order('updated_at',{ascending:false}).limit(30).retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('configuration_versions').select('id,kind,note,created_at').order('created_at',{ascending:false}).limit(10).retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.rpc('upt_admin_personnel_details_v2').retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('workplaces').select('id,event_id,name').eq('is_active',true).order('name').retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('inventory_items').select('id,event_id,workplace_id,name,asset_code,barcode,serial_number,location_label,maintenance_due_at,reorder_threshold,unit_cost_cents,asset_notes,available_quantity,total_quantity,missing_quantity,damaged_quantity').eq('is_active',true).order('name').order('id').range(assetOffset,assetOffset+assetPageSize).retry(false).abortSignal(signal),7500),
    readPlatformRows(signal=>s.from('event_report_snapshots').select('id,event_id,snapshot,generated_at,generation_kind').order('generated_at',{ascending:false}).limit(20).retry(false).abortSignal(signal),3500),
    readPlatformRecovery(signal=>s.rpc('upt_recovery_readiness').retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.from('automation_rules').select('automation_key,label,description,enabled,trigger_key,action_key,delay_minutes,reminder_minutes,escalation_minutes,audience,channels,auto_action,audit_enabled,cooldown_minutes,max_retries,last_run_at,settings').order('automation_key').retry(false).abortSignal(signal)),
    readPlatformRows(signal=>s.rpc('upt_admin_release_readiness_snapshot').retry(false).abortSignal(signal)),
  ])

  const assetUnavailable=inventoryResult.error
  const inventoryPage=inventoryResult?.data??[]
  const release=platformReleaseSnapshot(releaseResult.data)
  const events=(eventsResult.data||[]).filter(event=>typeof event.id==='string'&&typeof event.name==='string'&&
    typeof event.start_at==='string'&&Number.isFinite(Date.parse(event.start_at))&&
    typeof event.end_at==='string'&&Number.isFinite(Date.parse(event.end_at)))
  const eventsUnavailable=eventsResult.error||events.length!==eventsResult.data?.length
  const profiles=(profilesResult.data||[]).filter(person=>typeof person.id==='string'&&person.id.length>0)
  const workplaces=(workplacesResult.data||[]).filter(place=>typeof place.id==='string'&&place.id.length>0)
  const profilesUnavailable=profilesResult.error||profiles.length!==profilesResult.data?.length
  const scopeUnavailable=eventsUnavailable||workplacesResult.error||workplaces.length!==workplacesResult.data?.length
  const loadProblems=[
    eventsUnavailable,recommendationsResult.error,featuresResult.error,knowledgeResult.error,
    qrResult.error,templatesResult.error,versionsResult.error,profilesUnavailable,workplacesResult.error||workplaces.length!==workplacesResult.data?.length,
    reportsResult.error,recoveryResult.error,!release,automationResult.error,
  ].flatMap((failed,index)=>failed?[platformRead.panels[index]]:[])

  const schemaMatches=Boolean(release&&release.latest_migration_version===EXPECTED_DB_MIGRATION_VERSION)
  const offlineBlocked=Boolean(release&&(Number(release.offline_failed)>0||Number(release.offline_stale)>0))
  // These are live operational signals only. A green schema/sync check cannot
  // certify provider credentials, authenticated E2E or disaster recovery.
  const mainOperationalGate=Boolean(release&&schemaMatches&&!offlineBlocked)
  const activeEvents=events.filter(e=>e.start_at<=now&&e.end_at>=now)
  const {centers:commandCenters,unavailable:centersUnavailable}=await platformLiveCenters(activeEvents.map(e=>e.id),
    (id,signal)=>s.rpc('upt_command_center',{p_event:id}).retry(false).abortSignal(signal))
  const liveUnavailable=centersUnavailable||eventsUnavailable

  const eventName=new Map(events.map(e=>[e.id,e.name]))
  const workplaceName=new Map(workplaces.map(w=>[w.id,w.name]))
  const profileName=new Map(profiles.map(p=>[p.id,p.full_name||'Personeelslid']))

  return <main className="mx-auto max-w-7xl space-y-7 p-4 pb-28 md:p-8">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">PLATFORM OPERATIONS</p>
        <h1 className="text-3xl font-black">Platformbeheer</h1>
        <p className="mt-1 text-sm text-muted-foreground">Centraal beheer voor planning, eventtemplates, operationele signalen, materiaal, rapportage, kosten, QR, kennis, rollouts en herstelcontrole.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link prefetch={false} href={operationsHref} className="rounded-xl border px-4 py-3 font-bold">COMMAND CENTER</Link>
        <Link prefetch={false} href={inventoryHref} className="rounded-xl border px-4 py-3 font-bold">INVENTARIS</Link>
      </div>
    </header>

    {loadProblems.length>0&&<div data-platform-read-status data-no-translate className="space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 text-sm">
      <p role="alert">{platformRead.partial}</p>
      <p className="text-muted-foreground">{loadProblems.join(" · ")}</p>
      <RetryPlatformAssetPage label={platformMessages.refresh}/>
    </div>}

    {!eventsUnavailable&&!events.length&&<section data-platform-no-events className="rounded-2xl border border-violet-500/30 p-4">
      <h2 className="text-xl font-black">Begin hier</h2>
      <p className="mt-1 text-sm text-muted-foreground">Er zijn nog geen evenementen. Stel eerst je permanente werkplekken en standaardinventaris in; maak daarna een evenement. De masterlijst wordt automatisch overgenomen.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link prefetch={false} href={inventoryHref} className="rounded-xl bg-violet-600 px-4 py-3 font-bold text-white">STANDAARDINVENTARIS INSTELLEN</Link>
        <Link prefetch={false} href={eventManagerHref} className="rounded-xl border px-4 py-3 font-bold">EVENEMENT AANMAKEN</Link>
      </div>
    </section>}

    {!office&&<PlatformAiAssistant/>}

    {!office&&!automationResult.error&&<AutomationManager observedAt={Date.parse(now)} rules={(automationResult.data||[]).map(rule=>({
      ...rule,
      channels:rule.channels||[],
    }))}/>}

    <section className="space-y-3">
      <h2 className="text-xl font-black">Live event-command-center</h2>
      {liveUnavailable&&<div data-no-translate className="space-y-2"><p role="alert">{unavailablePlatformLiveCenters[locale]}</p><RetryPlatformAssetPage label={platformMessages.refresh}/></div>}
      {!liveUnavailable&&!commandCenters.length&&<p className="rounded-xl border p-4 text-muted-foreground">Geen lopend evenement.</p>}
      <div className="grid gap-3 lg:grid-cols-2">{commandCenters.map(center=><article key={center.event?.id} className="rounded-2xl border p-4">
        <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="font-black">{center.event?.name}</h3><p className="text-xs text-muted-foreground">{center.event?.status}</p></div><Link prefetch={false} href={office&&center.event?.id?eventCommandPath(workspace,center.event.id):operationsHref} className="text-sm underline">Open live beheer</Link></div>
        <div className="grid gap-2 sm:grid-cols-2">{(center.workplaces||[]).map(w=>{
          const under=w.activeStaff<w.minimumStaff
          return <div key={w.id} className={'rounded-xl border p-3 '+(under?'border-red-500/50':'')}>
            <div className="flex items-center justify-between gap-2"><b>{w.name}</b><span className="text-xs font-black">{w.activeStaff}/{w.targetStaff}</span></div>
            <p className="mt-1 text-xs text-muted-foreground">{w.responsibleCount+' verantwoordelijke(n)'} · {w.openIncidents} incident(en) · {w.lowInventory} lage voorraad</p>
          </div>
        })}</div>
      </article>)}</div>
    </section>

    <section className="grid gap-5 xl:grid-cols-2">
      <article id="platform-planning" className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('planning').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('planning').description}</p></div>
        <ConfirmedWriteForm createAction={generatePlanningRecommendations} disabled={eventsUnavailable} messages={platformMessages} className="flex flex-col gap-2 sm:flex-row" submitLabel="GENEREER VOORSTELLEN" submitClassName="rounded-xl bg-violet-600 px-4 py-3 font-bold text-white" keepValues>
          <select name="event_id" required className={input+' flex-1'}><option value="">Evenement kiezen…</option>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>
        </ConfirmedWriteForm>
        {recommendationsResult.error?<div data-no-translate className="space-y-2"><p role="alert">{platformRead.planning}</p><RetryPlatformAssetPage label={platformMessages.refresh}/></div>:
         !recommendationsResult.data?.length&&<p className="text-sm text-muted-foreground">Geen open planningvoorstellen.</p>}
        {!recommendationsResult.error&&(recommendationsResult.data||[]).slice(0,12).map(r=><div key={r.id} className="rounded-xl border p-3">
          <p className="font-semibold">{profileName.get(r.recommended_user_id)} → {workplaceName.get(r.workplace_id)||'Werkplek'}</p>
          <p className="text-xs text-muted-foreground">{eventName.get(r.event_id)} · score {r.score} · <time dateTime={r.scheduled_start}>{operationalClock(r.scheduled_start,locale)}</time></p>
          <div className="mt-2 flex gap-2"><ConfirmedWriteForm createAction={applyPlanningRecommendation} messages={platformMessages} submitLabel="TOEPASSEN" submitClassName="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white"><input type="hidden" name="recommendation_id" value={r.id}/></ConfirmedWriteForm><ConfirmedWriteForm createAction={dismissPlanningRecommendation} messages={platformMessages} submitLabel="AFWIJZEN" submitClassName="rounded-lg border px-3 py-2 text-xs font-bold"><input type="hidden" name="recommendation_id" value={r.id}/></ConfirmedWriteForm></div>
        </div>)}
      </article>

      <article className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('templates').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('templates').description}</p></div>
        <ConfirmedWriteForm createAction={captureEventTemplate} disabled={eventsUnavailable}
          messages={{...platformMessages,errors:{platform_operation_rejected:templateCaptureCopy[locale][9]}}}
          timeoutMs={16000} className="grid gap-2" submitLabel={templateCaptureCopy[locale][8]}
          submitClassName="rounded-xl bg-violet-600 p-3 font-bold text-white disabled:opacity-50">
          <div className="grid gap-1" data-no-translate>
            <label htmlFor="template-source-event" className="text-sm font-semibold">{templateCaptureCopy[locale][0]}</label>
            <p id="template-source-help" className="text-xs text-muted-foreground">{templateCaptureCopy[locale][1]}</p>
            <select id="template-source-event" aria-describedby="template-source-help" name="event_id" required className={input}><option value="">{templateCaptureCopy[locale][2]}</option>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>
            <label htmlFor="template-capture-name" className="text-sm font-semibold">{templateCaptureCopy[locale][3]}</label>
            <p id="template-name-help" className="text-xs text-muted-foreground">{templateCaptureCopy[locale][4]}</p>
            <input id="template-capture-name" aria-describedby="template-name-help" name="name" required minLength={3} maxLength={200} className={input}/>
          </div>
          <div role="group" aria-labelledby="template-sections-label" aria-describedby="template-sections-help" data-no-translate>
            <p id="template-sections-label" className="text-sm font-semibold">{templateCaptureCopy[locale][5]}</p>
            <p id="template-sections-help" className="text-xs text-muted-foreground">{templateCaptureCopy[locale][6]}</p>
            <div className="grid grid-cols-2 gap-2 text-sm">{eventTemplateSections.map((value,index)=><label key={value} className="flex items-center gap-2"><input type="checkbox" name="section" value={value} defaultChecked/> {templateCaptureCopy[locale][7][index]}</label>)}</div>
          </div>
        </ConfirmedWriteForm>
        {(templatesResult.data||[]).map(t=><details key={t.id} className="rounded-xl border p-3">
          <summary className="cursor-pointer font-semibold">{t.name}</summary>
          <ConfirmedWriteForm createAction={applyEventTemplate} timeoutMs={18000} messages={platformMessages}
            className="mt-3 grid gap-2" submitLabel="MAAK EVENEMENT UIT TEMPLATE" submitClassName="rounded-xl border p-3 font-bold disabled:opacity-50">
            {office&&<input type="hidden" name="platform_origin" value="administration"/>}
            <input type="hidden" name="template_id" value={t.id}/>
            <EventTemplateApplyFields locale={locale}/>
          </ConfirmedWriteForm>
        </details>)}
      </article>
    </section>

    <section className="grid gap-5 xl:grid-cols-2">
      <article id="platform-reporting" className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('reporting').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('reporting').description}</p></div>
        <ConfirmedWriteForm createAction={generateEventReport} disabled={eventsUnavailable} messages={platformMessages} className="flex flex-col gap-2 sm:flex-row" submitLabel="GENEREER RAPPORT" submitClassName="rounded-xl border px-4 py-3 font-bold" keepValues><select name="event_id" required className={input+' flex-1'}><option value="">Evenement…</option>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></ConfirmedWriteForm>
        <ConfirmedWriteForm createAction={savePayRate} disabled={profilesUnavailable} messages={settingsMessages} className="grid gap-2 sm:grid-cols-2" submitLabel={payRateCopy[locale][5]} submitClassName="rounded-xl bg-violet-600 p-3 font-bold text-white sm:col-span-2">
          {(['user_id','hourly_rate','employer_multiplier','effective_from','notes'] as const).map((name,index)=>{
            const id='platform-pay-rate-'+name,[label,help]=payRateCopy[locale][index as 0|1|2|3|4]
            const common={id,name,'aria-describedby':id+'-help',className:input+' w-full'}
            return <div key={name} data-no-translate className={index===4?'space-y-1 sm:col-span-2':'space-y-1'}>
              <label htmlFor={id} className="block text-sm">{label}</label>
              {index===0?<select {...common} required><option value="">{payRateCopy[locale][6]}</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.full_name||label}</option>)}</select>:
               index===1?<input {...common} type="number" min="0" step="0.01" required/>:
               index===2?<input {...common} type="number" min="1" max="5" step="0.01" defaultValue="1"/>:
               index===3?<input {...common} type="date" required defaultValue={belgianCalendarDay()}/>:<input {...common} maxLength={1000}/>}
              <p id={id+'-help'} className="text-xs text-muted-foreground">{help}</p>
            </div>
          })}
        </ConfirmedWriteForm>
        <p className="text-xs text-muted-foreground">Kosten blijven indicatieve operationele schattingen tot officiële loon- en toeslagregels zijn geconfigureerd.</p>
        {reportsResult.error?<div data-no-translate className="space-y-2"><p role="alert">{platformRead.reports}</p><RetryPlatformAssetPage label={platformMessages.refresh}/></div>:
         (reportsResult.data||[]).slice(0,5).map(r=><div key={r.id} className="rounded-xl border p-3 text-sm"><b>{eventName.get(r.event_id)||'Evenement'}</b><p className="text-xs text-muted-foreground"><time dateTime={r.generated_at}>{operationalClock(r.generated_at,locale)}</time> · {r.generation_kind}</p></div>)}
      </article>

      <article id="platform-assets" className="scroll-mt-24 space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('assets').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('assets').description}</p></div>
        {assetUnavailable?<div data-no-translate className="space-y-2"><p role="status">{assets.failed}</p><RetryPlatformAssetPage label={assets.retry}/></div>:
          !inventoryPage.length&&<p data-no-translate className="text-sm text-muted-foreground">{assets.none}</p>}
        {inventoryPage.slice(0,assetPageSize).map(item=>{
          const copy=assetFormCopy[locale]
          const values=[item.asset_code,item.barcode,item.serial_number,item.location_label,item.reorder_threshold,
            item.unit_cost_cents==null?'':item.unit_cost_cents/100,item.asset_notes]
          const field=(index:0|1|2|3|4|5|6)=>{
            const name=assetFieldNames[index],id=item.id+'-'+name,[label,help]=copy[index],numeric=index===4||index===5
            return <div key={name} data-no-translate className="space-y-1">
              <label htmlFor={id} className="block text-sm">{label}</label>
              <input id={id} name={name} type={numeric?'number':'text'} min={numeric?0:undefined} step={index===5?'0.01':undefined}
                defaultValue={values[index]??''} aria-describedby={id+'-help'} className={input}/>
              <p id={id+'-help'} className="text-xs text-muted-foreground">{help}</p>
            </div>
          }
          return <details key={item.id} className="rounded-xl border p-3">
            <summary className="cursor-pointer font-semibold">{item.name} · {item.available_quantity}/{item.total_quantity}</summary>
            <ConfirmedWriteForm createAction={updateAssetMetadata} messages={settingsMessages} className="mt-3 grid gap-2 sm:grid-cols-2" submitLabel={copy[7]} submitClassName="rounded-xl border p-3 font-bold sm:col-span-2" keepValues>
              <input type="hidden" name="item_id" value={item.id}/>
              {([0,1,2,3] as const).map(field)}
              <AssetMaintenanceField key={item.maintenance_due_at??'none'} stored={item.maintenance_due_at} locale={locale}/>
              {([4,5,6] as const).map(field)}
            </ConfirmedWriteForm>
          </details>
        })}
        {(assetPage>1||inventoryPage.length>assetPageSize)&&<nav data-no-translate aria-label={assets.nav} className="flex flex-wrap items-center gap-3 text-sm">
          {assetPage>1&&<Link className="rounded-lg border px-3 py-2" href={assetLink(assetPage-1)}>{assets.prev}</Link>}
          <span>{assets.page} {assetPage}</span>
          {!assetUnavailable&&inventoryPage.length>assetPageSize&&<Link className="rounded-lg border px-3 py-2" href={assetLink(assetPage+1)}>{assets.next}</Link>}
        </nav>}
      </article>
    </section>

    <section className="grid gap-5 xl:grid-cols-2">
      <article className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('knowledge').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('knowledge').description}</p></div>
        <ConfirmedWriteForm createAction={createKnowledgeArticle} disabled={scopeUnavailable} messages={settingsMessages} className="grid gap-2" submitLabel={knowledgeFormCopy[locale][8]} submitClassName="rounded-xl bg-violet-600 p-3 font-bold text-white">
          {knowledgeFields.map((name,index)=>{
            const id='platform-knowledge-'+name,copy=knowledgeFormCopy[locale],[label,help]=copy[index as 0|1|2|3|4|5]
            const common={id,name,'aria-describedby':id+'-help'}
            return <div key={name} data-no-translate className="space-y-1">
              <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
              <p id={id+'-help'} className="text-xs text-muted-foreground">{help}</p>
              {name==='title'?<input {...common} required maxLength={200} className={input+' w-full'}/>:
                name==='category'?<input {...common} maxLength={120} className={input+' w-full'}/>:
                name==='event_id'?<select {...common} className={input+' w-full'}><option value="">{copy[6]}</option>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>:
                name==='workplace_id'?<select {...common} className={input+' w-full'}><option value="">{copy[7]}</option>{workplaces.map(w=><option key={w.id} value={w.id}>{eventName.get(w.event_id)} — {w.name}</option>)}</select>:
                name==='body'?<textarea {...common} required maxLength={20000} className={input+' w-full min-h-28'}/>:
                <input {...common} type="checkbox"/>}
            </div>
          })}
        </ConfirmedWriteForm>
        {(knowledgeResult.data||[]).slice(0,8).map(a=><div key={a.id} className="rounded-xl border p-3"><b>{a.title}</b><p className="text-xs text-muted-foreground">{a.category||'Algemeen'}{a.offline_critical?' · offline':''}</p></div>)}
      </article>

      <article className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('qr').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('qr').description}</p></div>
        <ConfirmedWriteForm createAction={createQrResource} disabled={scopeUnavailable} timeoutMs={16_000} messages={qrRegistrationCopy} className="grid gap-2" submitLabel={qrHelp.submit} submitClassName="rounded-xl border p-3 font-bold">
          {(['title','type','event','workplace','route'] as const).map(field=>{
            const id='platform-qr-'+field,help=field==='route'?qr.help:qrHelp[field]
            const common={id,'aria-describedby':id+'-help',className:input+' w-full'}
            return <div key={field} data-no-translate className="grid gap-1">
              <label htmlFor={id} className="text-sm font-semibold">{qr[field]}</label>
              <p id={id+'-help'} className="text-xs text-muted-foreground">{help}</p>
              {field==='title'?<input {...common} name="title" required maxLength={200}/>:
               field==='type'?<select {...common} name="resource_type" defaultValue="workplace">{['workplace','inventory','document','checklist','task','knowledge'].map((x,i)=><option key={x} value={x}>{qr.types[i]}</option>)}</select>:
               field==='event'?<select {...common} name="event_id"><option value="">{qrHelp.allEvents}</option>{events.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>:
               field==='workplace'?<select {...common} name="workplace_id"><option value="">{qrHelp.allWorkplaces}</option>{workplaces.map(w=><option key={w.id} value={w.id}>{eventName.get(w.event_id)} — {w.name}</option>)}</select>:
               <input {...common} name="route" required maxLength={500} placeholder="/inventory"/>}
            </div>
          })}
        </ConfirmedWriteForm>
        {(qrResult.data||[]).slice(0,8).map(q=><div key={q.id} className="rounded-xl border p-3"><b>{q.title}</b><p className="break-all text-xs text-muted-foreground">{'/q/'+q.code+' → '+q.route}</p></div>)}
      </article>
    </section>

    <section className="grid gap-5 xl:grid-cols-2">
      <article className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('rollouts').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('rollouts').description}</p></div>
        {(featuresResult.data||[]).map(feature=>{
          const copy=rolloutFormCopy[locale]
          return <ConfirmedWriteForm key={feature.feature_key} createAction={setFeatureRollout} messages={settingsMessages} timeoutMs={16_000} keepValues
            className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2" submitLabel={copy.save} submitClassName="rounded-xl border px-3 py-2 font-bold">
            <input type="hidden" name="feature_key" value={feature.feature_key}/>
            <b className="break-all sm:col-span-2">{feature.feature_key}</b>
            {(['audience','rollout_percentage','enabled','notes'] as const).map((name,index)=>{
              const id='rollout-'+encodeURIComponent(feature.feature_key)+'-'+name
              const [label,help]=copy.fields[index]!
              const common={id,name,'aria-describedby':id+'-help'}
              return <div key={name} data-no-translate className="space-y-1">
                <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
                <p id={id+'-help'} className="text-xs text-muted-foreground">{help}</p>
                {name==='audience'?<select {...common} defaultValue={feature.audience} className={input+' w-full'}>
                  {(['all','admin','responsible','staff'] as const).map((role,i)=><option key={role} value={role}>{copy.roles[i]}</option>)}
                </select>:name==='rollout_percentage'?<input {...common} type="number" min="0" max="100" step="1" required defaultValue={feature.rollout_percentage} className={input+' w-full'}/>:
                name==='enabled'?<input {...common} type="checkbox" defaultChecked={feature.enabled}/>:
                <input {...common} maxLength={1000} defaultValue={feature.notes||''} className={input+' w-full'}/>}
              </div>
            })}
          </ConfirmedWriteForm>
        })}
      </article>

      <article className="space-y-3 rounded-2xl border p-4">
        <div><h2 className="text-xl font-black">{platformModuleHelp('recovery').label}</h2><p className="text-sm text-muted-foreground">{platformModuleHelp('recovery').description}</p></div>
        <ConfirmedWriteForm createAction={snapshotPlatformConfiguration} messages={settingsMessages} timeoutMs={16000}
          className="space-y-2" submitLabel={snapshotFormCopy[locale][2]} submitClassName="rounded-xl border px-4 py-3 font-bold">
          <div className="grid gap-1" data-no-translate>
            <label htmlFor="configuration-version-note" className="text-sm font-semibold">{snapshotFormCopy[locale][0]}</label>
            <p id="configuration-version-note-help" className="text-xs text-muted-foreground">{snapshotFormCopy[locale][1]}</p>
            <input id="configuration-version-note" name="note" maxLength={1000} aria-describedby="configuration-version-note-help" className={input}/>
          </div>
        </ConfirmedWriteForm>
        <div className="rounded-xl border p-3 text-sm">
          <b>{t.heading}</b>
          <p className="mt-1 text-muted-foreground">{t.intro}</p>
          {!release?<p role="alert" className="mt-2 text-red-500">{t.failed}</p>:<div data-release-known className="mt-3 grid gap-2 sm:grid-cols-2">
            <p className="rounded-lg border p-2">{t.schema}: <b className={schemaMatches?'text-emerald-500':'text-red-500'}>{schemaMatches?t.current:t.drift}</b><span className="block break-all text-xs text-muted-foreground">{t.expected}: {EXPECTED_DB_MIGRATION_VERSION} · {t.actual}: {release.latest_migration_version||'—'}</span></p>
            <p className="rounded-lg border p-2">{t.offline}: <b className={offlineBlocked?'text-red-500':'text-emerald-500'}>{offlineBlocked?t.issue:t.clear}</b><span className="block text-xs text-muted-foreground">{t.failedCount}: {release.offline_failed} · {t.stale}: {release.offline_stale} · {t.pending}: {release.offline_pending}</span></p>
            <p className="rounded-lg border p-2 sm:col-span-2">{t.operational}: <b>{mainOperationalGate?t.noKnown:t.unknown}</b><span className="block text-xs text-muted-foreground">{t.sessions}: {release.active_sessions} · {t.incidents}: {release.open_incidents} · {t.checkins}: {Number(release.pending_checkins)+Number(release.pending_checkouts)}</span></p>
          </div>}
          <p className="mt-3 text-xs font-semibold text-amber-500">{t.external}</p>
        </div>
        <div className="rounded-xl border p-3 text-sm"><b>{t.environments}</b><p className="mt-1 text-muted-foreground">{t.separation}</p></div>
        <div className="rounded-xl border p-3 text-sm"><b>Recovery readiness</b>{recoveryResult.error?<p role="alert" data-no-translate>{platformRead.recovery}</p>:<pre className="mt-2 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">{JSON.stringify(recoveryResult.data,null,2)}</pre>}</div>
        {(versionsResult.data||[]).map(v=><div key={v.id} className="rounded-xl border p-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div><b>{v.kind}</b><p className="text-xs text-muted-foreground"><time dateTime={v.created_at}>{operationalClock(v.created_at,locale)}</time> · {v.note||'zonder notitie'}</p></div><form action={restorePlatformConfiguration}><input type="hidden" name="version_id" value={v.id}/><button className="rounded-lg border border-amber-500/50 px-3 py-2 text-xs font-bold">CONFIGURATIE HERSTELLEN</button></form></div></div>)}
      </article>
    </section>
  </main>
}
