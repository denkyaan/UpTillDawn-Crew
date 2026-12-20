'use client'

import dynamic from 'next/dynamic'
import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react'
import {GodModeEditor} from './god-mode-editor'
import {GodVisualBuilder} from './god-visual-builder'
import {GodAutomationBuilder} from './god-automation-builder'
import {GodDataEditor} from './god-data-editor'
import {GodSqlEditor,ManagedDatabaseChecks} from './god-sql-editor'
import {MakerOverview} from './maker-overview'
import {MakerLogs} from './maker-logs'
import {GOD_ENVIRONMENTS,currentGodEnvironment} from '@/lib/god-mode-environments'
import {LANGUAGE_APPLIED_EVENT,initialUiLocale,parseUiLocale,type SupportedUiLocale} from '@/lib/locale-preferences'
import {changeSetSchema,editablePath,summarizeChanges,STUDIO_REPOSITORY,type SourceChange,type SourceEntry,type SourceTarget} from '@/lib/god-studio'
import {humanizeAppError} from '@/lib/client-error-message'
import {withRequestDeadline} from '@/lib/request-deadline'
import {confirmedGodGithubConnectionReply,GOD_GITHUB_CONNECTION_UNCONFIRMED} from '@/lib/god-github-connection-receipt'
import {confirmedGodSqlCredentialReply} from '@/lib/god-managed-sql'
import {readGodSourceWorkflowChecks,type GodSourceWorkflowRun} from '@/lib/god-studio-workflow-checks'
import {readGodCodeProposal,readGodProposalSaveReceipt,readGodTextProposal} from '@/lib/god-source-proposal-receipt'
import {readGodStudioHistory,type GodHistoryCommit as Commit,type GodHistoryPull as Pull} from '@/lib/god-studio-history'
import {translateGodUi} from '@/lib/ui-translation-catalog-god'
import {makerIncidentPrompt,pendingMakerIncidents,validExactMakerReport,validMakerReportList} from '@/lib/god-mode-error-triage'
import targets from '@/lib/god-source-index.json'

const CodeEditor=dynamic(()=>import('./code-editor'),{ssr:false,loading:()=> <p>Code-editor laden…</p>})
const tabs=[['overview','Overzicht'],['ai','AI tekstuitvoering'],['logs','Systeemlogs'],['builder','Live Builder'],['source','Programmering'],['elements','Knoppen & onderdelen'],['versions','Versies & publicatie'],['automations','Automaties'],['data','Gegevens'],['sql','Logica & workflows'],['roles','Rollen & navigatie'],['connections','Koppelingen']] as const
const sections={
 overview:['overview'],
 recovery:['ai','logs'],
 studio:['builder','source','elements'],
 release:['versions'],
 advanced:['automations','data','sql','roles','connections'],
} as const
type Section=keyof typeof sections
const navNames={
 nl:{overview:'Overzicht',recovery:'AI & herstel',studio:'App Studio',release:'Versies & CI',advanced:'Geavanceerd',main:'Main · test',production:'Productie · live',warning:'De productiegegevens zijn strikt gescheiden. Broncodevoorstellen worden eerst op main getest en pas na afzonderlijke productiegoedkeuring gepubliceerd.'},
 fr:{overview:'Vue générale',recovery:'IA & réparation',studio:'App Studio',release:'Versions & CI',advanced:'Avancé',main:'Main · test',production:'Production · réel',warning:'Les données de production restent séparées. Les changements de code passent d’abord par main et nécessitent une approbation de production distincte.'},
 en:{overview:'Overview',recovery:'AI & recovery',studio:'App Studio',release:'Versions & CI',advanced:'Advanced',main:'Main · test',production:'Production · live',warning:'Production data is isolated. Code proposals are tested on main first; a separate approval is required to release to production.'},
 de:{overview:'Übersicht',recovery:'KI & Reparatur',studio:'App Studio',release:'Versionen & CI',advanced:'Erweitert',main:'Main · Test',production:'Produktion · Live',warning:'Produktionsdaten bleiben getrennt. Codevorschläge werden zuerst auf main getestet und benötigen eine gesonderte Produktionsfreigabe.'},
} as const
const environmentLinks={nl:'Omgeving apart openen',fr:'Ouvrir cet environnement',en:'Open environment separately',de:'Umgebung separat öffnen'} as const
type Tab=typeof tabs[number][0]
const tabNames:Record<SupportedUiLocale,Record<Tab,string>>={
 nl:{overview:'Overzicht',ai:'AI tekstuitvoering',logs:'Systeemlogs',builder:'Live Builder',source:'Programmering',elements:'Knoppen en onderdelen',versions:'Versies en publicatie',automations:'Automaties',data:'Gegevens',sql:'Logica en workflows',roles:'Rollen en navigatie',connections:'Koppelingen'},
 fr:{overview:"Aperçu",ai:"Exécution IA",logs:"Journaux système",builder:"Éditeur visuel",source:"Programmation",elements:"Boutons et composants",versions:"Versions et publication",automations:"Automatisations",data:"Données",sql:"Logique et flux",roles:"Rôles et navigation",connections:"Connexions"},
 en:{overview:"Overview",ai:"AI execution",logs:"System logs",builder:"Live Builder",source:"Programming",elements:"Buttons and components",versions:"Versions and releases",automations:"Automations",data:"Data",sql:"Logic and workflows",roles:"Roles and navigation",connections:"Connections"},
 de:{overview:"Übersicht",ai:"KI-Ausführung",logs:"Systemprotokolle",builder:"Visueller Editor",source:"Programmierung",elements:"Schaltflächen und Komponenten",versions:"Versionen und Freigabe",automations:"Automatisierungen",data:"Daten",sql:"Logik und Abläufe",roles:"Rollen und Navigation",connections:"Verbindungen"},
}
const releaseChecksCopy={
 nl:{check:'Tests bekijken',refresh:'Status vernieuwen',loading:'Teststatus ophalen…',failed:'Teststatus niet bevestigd. Probeer opnieuw.',empty:'Nog geen tests gevonden voor deze versie.',log:'log openen'},
 en:{check:'View tests',refresh:'Refresh status',loading:'Loading test status…',failed:'Test status could not be confirmed. Try again.',empty:'No tests found for this version yet.',log:'open log'},
 fr:{check:'Voir les tests',refresh:'Actualiser le statut',loading:'Chargement du statut des tests…',failed:'Statut des tests non confirmé. Réessayez.',empty:'Aucun test trouvé pour cette version.',log:'ouvrir le journal'},
 de:{check:'Tests ansehen',refresh:'Status aktualisieren',loading:'Teststatus wird geladen…',failed:'Teststatus nicht bestätigt. Versuche es erneut.',empty:'Für diese Version wurden noch keine Tests gefunden.',log:'Protokoll öffnen'},
} as const
const releasePanelCopy={
 nl:{heading:'Versies, tests & publicatie',help:'Na een geslaagde CI kun je een voorstel samenvoegen naar Main. Main voert daarna zijn eigen controles en deploy uit. Productie wordt hier niet gewijzigd.',last:(n:number)=>`Laatst opgeslagen voorstel #${n}`,publish:'Geteste versie publiceren',history:'Broncodegeschiedenis',restore:'Herstelvoorstel',restoreHelp:(sha:string)=>`Broncode naar ${sha} herstellen? Dit maakt een nieuw voorstel dat eerst getest moet worden. Gegevens worden niet teruggezet.`,createRestore:'Herstelvoorstel maken',cancel:'Annuleren',dateLocale:'nl-BE'},
 en:{heading:'Versions, tests & releases',help:'Once CI passes, you can merge a proposal into Main. Main then runs its own checks and deployment. This does not change Production.',last:(n:number)=>`Last saved proposal #${n}`,publish:'Publish tested version',history:'Source code history',restore:'Restore proposal',restoreHelp:(sha:string)=>`Restore source code to ${sha}? This creates a new proposal that must be tested first. It does not roll back data.`,createRestore:'Create restore proposal',cancel:'Cancel',dateLocale:'en-GB'},
 fr:{heading:'Versions, tests et publication',help:'Une fois la CI réussie, vous pouvez fusionner une proposition dans Main. Main exécute ensuite ses propres contrôles et son déploiement. La production ne change pas ici.',last:(n:number)=>`Dernière proposition enregistrée nº ${n}`,publish:'Publier la version testée',history:'Historique du code source',restore:'Proposition de restauration',restoreHelp:(sha:string)=>`Restaurer le code source à la version ${sha} ? Cela crée une nouvelle proposition à tester. Les données ne sont pas restaurées.`,createRestore:'Créer une proposition de restauration',cancel:'Annuler',dateLocale:'fr-BE'},
 de:{heading:'Versionen, Tests und Freigabe',help:'Nach erfolgreicher CI kannst du einen Vorschlag in Main zusammenführen. Main führt danach eigene Prüfungen und die Bereitstellung aus. Die Produktion bleibt unverändert.',last:(n:number)=>`Zuletzt gespeicherter Vorschlag Nr. ${n}`,publish:'Getestete Version veröffentlichen',history:'Quellcodeverlauf',restore:'Wiederherstellungsvorschlag',restoreHelp:(sha:string)=>`Quellcode auf ${sha} zurücksetzen? Dadurch entsteht ein Vorschlag, der zuerst getestet werden muss. Daten werden nicht zurückgesetzt.`,createRestore:'Wiederherstellungsvorschlag erstellen',cancel:'Abbrechen',dateLocale:'de-DE'},
} as const
const historyFailureCopy={
 nl:'De versiegeschiedenis kon niet worden gecontroleerd. Kies Status vernieuwen om het opnieuw te proberen.',
 en:'Version history could not be verified. Select Refresh status to retry.',
 fr:'L’historique des versions n’a pas pu être vérifié. Sélectionnez Actualiser le statut pour réessayer.',
 de:'Der Versionsverlauf konnte nicht geprüft werden. Wähle Status aktualisieren, um es erneut zu versuchen.',
} as const
const publicationCopy={
 nl:['Publicatie niet bevestigd. Vernieuw de status voordat je opnieuw publiceert.','Samengevoegd naar Main. Productie is ongewijzigd.'],
 fr:['Publication non confirmée. Actualisez le statut avant de republier.','Fusionné dans Main. La production reste inchangée.'],
 en:['Publication not confirmed. Refresh the status before publishing again.','Merged into Main. Production is unchanged.'],
 de:['Veröffentlichung nicht bestätigt. Aktualisiere den Status vor einem erneuten Versuch.','In Main zusammengeführt. Produktion bleibt unverändert.'],
} as const
const restoreUnconfirmedCopy={
 nl:'Herstelvoorstel niet bevestigd. Controleer de open voorstellen voordat je opnieuw opslaat.',
 fr:'Proposition de restauration non confirmée. Vérifiez les propositions ouvertes avant de réessayer.',
 en:'Restore proposal was not confirmed. Check open proposals before trying again.',
 de:'Wiederherstellungsvorschlag nicht bestätigt. Prüfe offene Vorschläge, bevor du es erneut versuchst.',
} as const
const sourceFileCopy={
 nl:{loading:'Bestand ophalen…',failed:'Het bestand kon niet worden geladen.',retry:'Bestand opnieuw ophalen'},
 en:{loading:'Loading file…',failed:'The file could not be loaded.',retry:'Retry loading file'},
 fr:{loading:'Chargement du fichier…',failed:'Le fichier n’a pas pu être chargé.',retry:'Recharger le fichier'},
 de:{loading:'Datei wird geladen…',failed:'Die Datei konnte nicht geladen werden.',retry:'Datei erneut laden'},
} as const
const staleCodeProposal={
 nl:'Het codeconcept is gewijzigd. Vraag een nieuw AI-voorstel.',
 fr:'Le brouillon de code a changé. Demandez une nouvelle proposition à l’IA.',
 en:'The code draft changed. Ask the AI for a new proposal.',
 de:'Der Codeentwurf wurde geändert. Bitte die KI um einen neuen Vorschlag.',
} as const
const codeProposalUnavailable={
 nl:'Geen bevestigd codevoorstel ontvangen. Je concept is ongewijzigd. Probeer opnieuw wanneer je klaar bent.',
 en:'No confirmed code proposal received. Your draft is unchanged. Retry when you’re ready.',
 fr:'Aucune proposition de code confirmée. Votre brouillon est intact. Réessayez quand vous le souhaitez.',
 de:'Kein bestätigter Codevorschlag empfangen. Dein Entwurf ist unverändert. Versuche es erneut, wenn du bereit bist.',
} as const
const sourceImportCopy={
 nl:{unreadable:"Conceptbestand kon niet worden gelezen. Selecteer het opnieuw.",invalid:"Geen geldig conceptbestand. Selecteer een JSON-bestand dat je uit App Studio hebt gedownload.",revision:"Dit concept hoort bij een andere bronversie. Vergelijk de code voordat je wijzigingen overneemt.",failed:'Concept niet geïmporteerd: de bronbestanden konden niet worden geladen.',retry:'Concept opnieuw importeren'},
 en:{unreadable:"The draft file could not be read. Select it again.",invalid:"Invalid draft file. Select a JSON file exported from App Studio.",revision:"This draft belongs to a different source version. Compare the code before taking over changes.",failed:'Draft not imported: the source files could not be loaded.',retry:'Retry draft import'},
 fr:{unreadable:"Le fichier de brouillon n’a pas pu être lu. Sélectionnez-le à nouveau.",invalid:"Fichier de brouillon non valide. Sélectionnez un fichier JSON exporté depuis App Studio.",revision:"Ce brouillon correspond à une autre version du code source. Comparez le code avant de reprendre les modifications.",failed:'Brouillon non importé : impossible de charger les fichiers source.',retry:'Réimporter le brouillon'},
 de:{unreadable:"Die Entwurfsdatei konnte nicht gelesen werden. Wähle sie erneut aus.",invalid:"Ungültige Entwurfsdatei. Wähle eine aus App Studio exportierte JSON-Datei.",revision:"Dieser Entwurf gehört zu einer anderen Quellversion. Vergleiche den Code vor der Übernahme.",failed:'Entwurf nicht importiert: Die Quelldateien konnten nicht geladen werden.',retry:'Entwurf erneut importieren'},
} as const
const managedGitHubCopy={
 nl:{on:'De server leest GitHub zonder persoonlijk token. Schrijftoegang staat hier los van.',pending:'De beheerde verbinding is ingesteld, maar lezen is nog niet bevestigd.',invalid:'De GitHub-instelling op de server is onvolledig of hoort bij een andere omgeving.',absent:'Op deze server is geen beheerde GitHub-leestoegang ingesteld.',unavailable:'GitHub kon tijdelijk niet worden gelezen.',limited:'GitHub beperkt de aanvragen. Probeer het later opnieuw.',check:'GitHub-status opnieuw controleren'},
 fr:{on:'Le serveur lit GitHub sans jeton personnel. L’accès en écriture reste distinct.',pending:'La connexion gérée est configurée, mais la lecture n’est pas encore vérifiée.',invalid:'La configuration GitHub du serveur est incomplète ou vise un autre environnement.',absent:'L’accès géré à GitHub n’est pas configuré sur ce serveur.',unavailable:'La lecture de GitHub est temporairement indisponible.',limited:'GitHub limite les requêtes. Réessayez plus tard.',check:'Revérifier le statut GitHub'},
 en:{on:'The server reads GitHub without a personal token. Write access is separate.',pending:'The managed connection is configured, but reading has not been verified yet.',invalid:'The server’s GitHub configuration is incomplete or belongs to another environment.',absent:'Managed GitHub reads are not configured on this server.',unavailable:'GitHub reads are temporarily unavailable.',limited:'GitHub is limiting requests. Try again later.',check:'Check GitHub status again'},
 de:{on:'Der Server liest GitHub ohne persönliches Token. Schreibzugriff wird separat verwaltet.',pending:'Die verwaltete Verbindung ist eingerichtet, der Lesezugriff ist noch nicht bestätigt.',invalid:'Die GitHub-Einrichtung des Servers ist unvollständig oder gehört zu einer anderen Umgebung.',absent:'Auf diesem Server ist kein verwalteter GitHub-Lesezugriff eingerichtet.',unavailable:'GitHub kann vorübergehend nicht gelesen werden.',limited:'GitHub begrenzt die Anfragen. Versuche es später erneut.',check:'GitHub-Status erneut prüfen'},
} as const
const databaseAccessCopy={
 nl:{intro:'Vaste controles gebruiken de serververbinding. Persoonlijke sleutels voor geavanceerde handelingen worden alleen op de server gebruikt.',heading:'Geavanceerde SQL-toegang',help:'Alleen nodig voor eigen SQL-opdrachten. De vaste databasecontroles hierboven hebben geen persoonlijke sleutel nodig.',linked:'Beheersleutel opgeslagen',unlinked:'Geen beheersleutel opgeslagen',unknown:'Status van beheersleutel niet bevestigd',link:'Supabase-token beheren',token:'Supabase Management API-token',connect:'SQL koppelen',disconnect:'SQL-sleutel verwijderen',saved:'SQL-sleutel opgeslagen.'},
 en:{intro:'Built-in checks use the server connection. Personal tokens for advanced actions are used only on the server.',heading:'Advanced SQL access',help:'Only needed to run custom SQL. The built-in checks above do not need a personal token.',linked:'Management token saved',unlinked:'No management token saved',unknown:'Management token status unverified',link:'Manage Supabase tokens',token:'Supabase Management API token',connect:'Connect SQL',disconnect:'Remove SQL token',saved:'SQL token saved.'},
 fr:{intro:'Les contrôles intégrés utilisent la connexion du serveur. Les jetons personnels des actions avancées sont utilisés uniquement sur le serveur.',heading:'Accès SQL avancé',help:'Nécessaire uniquement pour les requêtes SQL personnalisées. Les contrôles ci-dessus ne nécessitent aucun jeton personnel.',linked:'Jeton de gestion enregistré',unlinked:'Aucun jeton de gestion enregistré',unknown:'Statut du jeton de gestion non confirmé',link:'Gérer les jetons Supabase',token:'Jeton Supabase Management API',connect:'Connecter SQL',disconnect:'Supprimer le jeton SQL',saved:'Jeton SQL enregistré.'},
 de:{intro:'Integrierte Prüfungen nutzen die Serververbindung. Persönliche Token für erweiterte Aktionen werden nur auf dem Server verwendet.',heading:'Erweiterter SQL-Zugriff',help:'Nur für eigene SQL-Abfragen erforderlich. Die integrierten Prüfungen oben benötigen kein persönliches Token.',linked:'Verwaltungstoken gespeichert',unlinked:'Kein Verwaltungstoken gespeichert',unknown:'Status des Verwaltungstokens nicht bestätigt',link:'Supabase-Token verwalten',token:'Supabase-Management-API-Token',connect:'SQL verbinden',disconnect:'SQL-Token entfernen',saved:'SQL-Token gespeichert.'},
} as const
const databaseStatusCopy={
 nl:{checking:'SQL-sleutelstatus controleren…',again:'SQL-sleutelstatus opnieuw controleren'},
 en:{checking:'Checking SQL token status…',again:'Check SQL token status again'},
 fr:{checking:'Vérification du statut du jeton SQL…',again:'Revérifier le statut du jeton SQL'},
 de:{checking:'SQL-Tokenstatus wird geprüft…',again:'SQL-Tokenstatus erneut prüfen'},
} as const
const databaseChangeUnconfirmed={
 nl:'De wijziging is niet bevestigd. Controleer eerst opnieuw de SQL-sleutelstatus.',
 fr:'La modification n’est pas confirmée. Vérifiez d’abord le statut du jeton SQL.',
 en:'The change was not confirmed. Check the SQL token status again first.',
 de:'Die Änderung ist nicht bestätigt. Prüfe zuerst erneut den SQL-Tokenstatus.',
} as const
const incidentLinkCopy={
  nl:{refresh:'Vernieuwen',loading:'Gekoppeld foutrapport controleren…',missing:'Het gekoppelde foutrapport is niet meer open in deze omgeving.',error:'Het gekoppelde foutrapport kon niet worden gecontroleerd. Kies Vernieuwen om het opnieuw te proberen.'},
  en:{refresh:'Refresh',loading:'Checking the linked incident…',missing:'The linked incident is no longer open in this environment.',error:'The linked incident could not be checked. Select Refresh to try again.'},
  fr:{refresh:'Actualiser',loading:'Vérification du signalement lié…',missing:'Le signalement lié n’est plus ouvert dans cet environnement.',error:'Le signalement lié n’a pas pu être vérifié. Sélectionnez Actualiser pour réessayer.'},
  de:{refresh:'Aktualisieren',loading:'Verknüpften Fehlerbericht prüfen…',missing:'Der verknüpfte Fehlerbericht ist in dieser Umgebung nicht mehr offen.',error:'Der verknüpfte Fehlerbericht konnte nicht geprüft werden. Wähle Aktualisieren, um es erneut zu versuchen.'},
} as const
const proposalReadCopy={
 nl:['De AI heeft GitHub-leestoegang nodig om een concept te maken. Controleer de leesstatus bij Koppelingen.','AI tekstuitvoering opdracht','AI OPDRACHT UITVOEREN','AI maakt een concept…','Beschrijf de wijziging. De AI maakt een concept; niets wordt gepubliceerd.'],
 fr:['L’IA doit pouvoir lire GitHub pour créer un brouillon. Vérifiez le statut de lecture dans Connexions.','Demande de modification pour l’IA','Exécuter la demande IA','L’IA prépare un brouillon…','Décrivez la modification. L’IA prépare un brouillon ; rien n’est publié.'],
 en:['AI needs GitHub read access to create a draft. Check read status in Connections.','AI change request','Run AI request','AI is preparing a draft…','Describe the change. AI prepares a draft; nothing is published.'],
 de:['Die KI benötigt GitHub-Lesezugriff für einen Entwurf. Prüfe den Lesestatus unter Verbindungen.','KI-Änderungsauftrag','KI-Auftrag ausführen','Die KI erstellt einen Entwurf…','Beschreibe die Änderung. Die KI erstellt einen Entwurf; nichts wird veröffentlicht.'],
} as const
const proposalExecutionUnavailable={
 nl:'De AI-opdracht is niet bevestigd. Je invoer blijft staan; er is geen concept geopend.',
 fr:'La demande IA n’a pas été confirmée. Votre saisie est conservée ; aucun brouillon n’a été ouvert.',
 en:'The AI request was not confirmed. Your input is intact; no draft was opened.',
 de:'Der KI-Auftrag wurde nicht bestätigt. Deine Eingabe bleibt erhalten; es wurde kein Entwurf geöffnet.',
} as const
const proposalSourceRetry={
 nl:['Het AI-voorstel is ontvangen, maar de broncontext is nog niet bevestigd.','Broncontext opnieuw ophalen','Voorstel negeren'],
 fr:['La proposition IA a été reçue, mais le contexte source reste à vérifier.','Recharger le contexte source','Ignorer la proposition'],
 en:['The AI proposal was received, but its source context could not be verified.','Reload source context','Discard proposal'],
 de:['Der KI-Vorschlag wurde empfangen, aber der Quellkontext ist noch nicht bestätigt.','Quellkontext erneut laden','Vorschlag verwerfen'],
} as const
const incidentUi={
 nl:{linked:'Foutrapport gekoppeld:',detach:'Loskoppelen',heading:'AI foutherstel',intro:'Gebruikersrapporten worden op de achtergrond geanalyseerd. Alleen fouten waarvoor makeractie nodig is komen hier bovenaan.',loading:'Foutrapporten laden…',unavailable:'Foutrapporten zijn tijdelijk niet beschikbaar. Probeer opnieuw; dit betekent niet dat alle fouten zijn opgelost.',empty:'Geen open foutrapporten in de recente lijst.',error:'Fout',diagnosis:'AI-diagnose:',action:'Makeractie:',prepare:'AI OPLOSSEN',verify:'HERSTEL CONTROLEREN',explanation:'Een AI-diagnose is geen reparatie. Test de fout opnieuw en geef de SHA van een daarna geslaagde deployment op. Productie vereist een afzonderlijk bevestigde productierelease.',sha:'Gedeployde commit-SHA',note:'Reproductie- en herstelbewijs',hint:'Welke fout kwam voor, welke stappen zijn herhaald en wat is het geteste resultaat?',shaHint:'Geef de volledige SHA van de gecontroleerde, gedeployde versie in.',noteHint:'Beschrijf de herhaalde test en het resultaat in minimaal 30 tekens.',confirm:'BEVESTIG GECONTROLEERD HERSTEL',closed:'Herstel bevestigd met deploymentbewijs (#{run}). Het rapport is afgesloten.',status:['MAKERACTIE','IN BEHANDELING','AI ANALYSEERT','GERAPPORTEERD','OPGELOST','MISLUKT','AFGEWEZEN']},
 en:{linked:'Linked error report:',detach:'Unlink',heading:'AI error recovery',intro:'User reports are analysed in the background. Reports needing Maker attention appear first.',loading:'Loading error reports…',unavailable:'Error reports are temporarily unavailable. Try again; this does not mean all errors have been resolved.',empty:'No open error reports in the recent list.',error:'Error',diagnosis:'AI diagnosis:',action:'Maker action:',prepare:'PREPARE AI FIX',verify:'VERIFY THE FIX',explanation:'An AI diagnosis is not a fix. Retest the error and enter the SHA of a subsequent successful deployment. Production requires a separately verified release.',sha:'Deployed commit SHA',note:'Evidence of the error and the fix',hint:'What failed, which steps did you repeat, and what was the result?',shaHint:'Enter the full SHA of the verified deployed version.',noteHint:'Describe the repeated test and outcome in at least 30 characters.',confirm:'CONFIRM VERIFIED FIX',closed:'Fix confirmed by deployment evidence (#{run}). The report is closed.',status:['MAKER ACTION','IN PROGRESS','AI ANALYSING','REPORTED','RESOLVED','FAILED','DISMISSED']},
 fr:{linked:'Signalement lié :',detach:'Dissocier',heading:'Correction des erreurs par IA',intro:'Les signalements sont analysés en arrière-plan. Ceux qui nécessitent une intervention du Créateur apparaissent en premier.',loading:'Chargement des signalements…',unavailable:'Les signalements sont temporairement indisponibles. Réessayez ; cela ne signifie pas que toutes les erreurs sont corrigées.',empty:'Aucun signalement ouvert dans la liste récente.',error:'Erreur',diagnosis:'Diagnostic IA :',action:'Action du Créateur :',prepare:'PRÉPARER UNE CORRECTION PAR IA',verify:'VÉRIFIER LA CORRECTION',explanation:'Un diagnostic IA ne corrige pas une erreur. Refaites le test et saisissez le SHA d’un déploiement réussi après la correction. La version de production doit être vérifiée séparément.',sha:'SHA du commit déployé',note:'Preuve de l’erreur et de sa correction',hint:'Quelle erreur est survenue, quelles étapes avez-vous répétées et quel résultat avez-vous obtenu ?',shaHint:'Saisissez le SHA complet de la version déployée et vérifiée.',noteHint:'Décrivez le test répété et son résultat en au moins 30 caractères.',confirm:'CONFIRMER LA CORRECTION VÉRIFIÉE',closed:'Correction confirmée par le déploiement (nº {run}). Le signalement est clôturé.',status:['ACTION DU CRÉATEUR','EN COURS','ANALYSE IA','SIGNALÉ','CORRIGÉ','ÉCHEC','ÉCARTÉ']},
 de:{linked:'Verknüpfter Fehlerbericht:',detach:'Verknüpfung lösen',heading:'KI-gestützte Fehlerbehebung',intro:'Fehlerberichte werden im Hintergrund analysiert. Berichte, die deine Aktion erfordern, stehen an erster Stelle.',loading:'Fehlerberichte werden geladen…',unavailable:'Fehlerberichte sind vorübergehend nicht verfügbar. Versuche es erneut. Das bedeutet nicht, dass alle Fehler behoben sind.',empty:'Keine offenen Fehlerberichte in der aktuellen Liste.',error:'Fehler',diagnosis:'KI-Diagnose:',action:'Deine Aktion:',prepare:'KI-KORREKTUR VORBEREITEN',verify:'KORREKTUR PRÜFEN',explanation:'Eine KI-Diagnose behebt keinen Fehler. Wiederhole den Test und gib den SHA eines danach erfolgreichen Deployments ein. Die Produktionsversion muss separat bestätigt werden.',sha:'SHA des bereitgestellten Commits',note:'Nachweis des Fehlers und der Korrektur',hint:'Welcher Fehler trat auf, welche Schritte hast du wiederholt und was war das Ergebnis?',shaHint:'Gib den vollständigen SHA der geprüften bereitgestellten Version ein.',noteHint:'Beschreibe den wiederholten Test und sein Ergebnis in mindestens 30 Zeichen.',confirm:'GEPRÜFTE KORREKTUR BESTÄTIGEN',closed:'Korrektur durch Deployment-Nachweis bestätigt (#{run}). Der Bericht ist abgeschlossen.',status:['DEINE AKTION','IN BEARBEITUNG','KI ANALYSIERT','GEMELDET','BEHOBEN','FEHLGESCHLAGEN','VERWORFEN']},
} as const
const incidentStatuses=['needs_maker','maker_working','processing','reported','resolved','failed','dismissed']
const incidentClosureUnconfirmed={
 nl:'De afsluiting is niet bevestigd. Controleer eerst de afsluitstatus.',
 en:'Closure is not confirmed. Check the closure status first.',
 fr:'La clôture n’est pas confirmée. Vérifiez d’abord son statut.',
 de:'Der Abschluss ist nicht bestätigt. Prüfe zuerst den Abschlussstatus.',
} as const
const closureStatusCopy={
 nl:['Afsluitstatus controleren','Het rapport is nog open. Je kunt het herstel opnieuw bevestigen.','Het rapport is niet meer open. De vorige afsluiting is niet bevestigd.'],
 en:['Check closure status','The report is still open. You can confirm the fix again.','The report is no longer open. The previous closure was not confirmed.'],
 fr:['Vérifier le statut de clôture','Le signalement est toujours ouvert. Vous pouvez confirmer à nouveau la correction.','Le signalement n’est plus ouvert. La clôture précédente n’a pas été confirmée.'],
 de:['Abschlussstatus prüfen','Der Bericht ist noch offen. Du kannst die Korrektur erneut bestätigen.','Der Bericht ist nicht mehr offen. Der frühere Abschluss wurde nicht bestätigt.'],
} as const
type GitHubSetup='not-configured'|'invalid'|'configured'
type GitHubStatus={credentialStored:boolean|null;managedReadStatus?:GitHubSetup}
class MakerRequestError extends Error{
 constructor(message:string,readonly status:number,readonly code?:string){super(message)}
}
type SourceTree={head:string;connected:boolean;credentialStored:boolean|null;managedReadConnected?:boolean;personalWriteStatus?:'none'|'verified'|'denied'|'unavailable';files:SourceEntry[]}
const rejectedGitHubKey={
 nl:'De persoonlijke GitHub-sleutel is geweigerd. Vervang of ontkoppel de sleutel.',
 fr:'Le jeton GitHub personnel a été refusé. Remplacez-le ou déconnectez-le.',
 en:'The personal GitHub token was denied. Replace or disconnect it.',
 de:'Der persönliche GitHub-Token wurde abgelehnt. Ersetze oder trenne ihn.',
} as const
const githubStatusCopy={
 nl:{personal:'Persoonlijke GitHub-koppeling',setup:'Persoonlijke sleutel instellen',link:'GitHub koppelen',unlink:'Ontkoppelen',saved:'Persoonlijke GitHub-sleutel opgeslagen.',linked:'gekoppeld',unlinked:'niet gekoppeld',unknown:'status niet bevestigd',unverified:'Er is een GitHub-sleutel opgeslagen. De toegang kon nog niet worden gecontroleerd. Je kunt de sleutel wel vervangen of ontkoppelen.'},
 fr:{personal:'Connexion GitHub personnelle',setup:'Configurer un jeton personnel',link:'Connecter GitHub',unlink:'Déconnecter',saved:'Jeton GitHub personnel enregistré.',linked:'connecté',unlinked:'non connecté',unknown:'statut non confirmé',unverified:'Un jeton GitHub est enregistré. Son accès n’a pas encore pu être vérifié. Vous pouvez toutefois le remplacer ou le déconnecter.'},
 en:{personal:'Personal GitHub connection',setup:'Set up a personal token',link:'Connect GitHub',unlink:'Disconnect',saved:'Personal GitHub token saved.',linked:'linked',unlinked:'not linked',unknown:'status unconfirmed',unverified:'A GitHub token is saved. Its access could not yet be verified. You can still replace or disconnect it.'},
 de:{personal:'Persönliche GitHub-Verbindung',setup:'Persönlichen Token einrichten',link:'GitHub verbinden',unlink:'Trennen',saved:'Persönlicher GitHub-Token gespeichert.',linked:'verbunden',unlinked:'nicht verbunden',unknown:'Status nicht bestätigt',unverified:'Ein GitHub-Token ist gespeichert. Sein Zugriff konnte noch nicht geprüft werden. Du kannst ihn trotzdem ersetzen oder trennen.'},
} as const
const githubChangeUnconfirmed={
 nl:'De wijziging is niet bevestigd. Vernieuw eerst de GitHub-status.',
 fr:'La modification n’est pas confirmée. Actualisez d’abord le statut GitHub.',
 en:'The change was not confirmed. Refresh the GitHub status first.',
 de:'Die Änderung ist nicht bestätigt. Aktualisiere zuerst den GitHub-Status.',
} as const
const sourceSaveCopy={
 nl:{unconfirmed:'Opslaan is niet bevestigd. Je concept is behouden.',review:'Controleer open voorstellen',resume:'Ik heb de voorstellen nagekeken'},
 fr:{unconfirmed:'Enregistrement non confirmé. Votre brouillon a été conservé.',review:'Vérifier les propositions ouvertes',resume:'J’ai vérifié les propositions'},
 en:{unconfirmed:'Save was not confirmed. Your draft was kept.',review:'Check open proposals',resume:'I checked the proposals'},
 de:{unconfirmed:'Speichern nicht bestätigt. Dein Entwurf wurde behalten.',review:'Offene Vorschläge prüfen',resume:'Ich habe die Vorschläge geprüft'},
} as const
type Proposal={number:number;url:string;sha:string;branch:string}
type Run=GodSourceWorkflowRun
type PullChecks={number:number;sha:string}&({state:'loading'|'failed'}|{state:'loaded';runs:Run[]})
type RecoveryReport={
  id:string
  route:string
  error_name:string|null
  error_message:string
  status:string
  ai_severity:string|null
  ai_summary:string|null
  maker_action:string|null
  reported_count:number
  created_at:string
}
type TextAiResult=NonNullable<ReturnType<typeof readGodTextProposal>>

async function api<T>(url:string,body?:unknown,method=body?'POST':'GET',signal?:AbortSignal):Promise<T>{
  const response=await fetch(url,{method,cache:'no-store',signal,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})})
  const data=await response.json()
  if(!response.ok)throw new MakerRequestError(humanizeAppError(data.error||'De actie is mislukt.'),response.status,typeof data.code==='string'?data.code:undefined)
  return data as T
}

export function GodStudio(){
  const locale=useSyncExternalStore(
    notify=>{window.addEventListener(LANGUAGE_APPLIED_EVENT,notify);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,notify)},
    ()=>parseUiLocale(document.documentElement.lang)||initialUiLocale(),
    ()=>'nl' as SupportedUiLocale,
  )
  const t=navNames[locale]
  const incident=incidentUi[locale]
  const dbAccess=databaseAccessCopy[locale]
  const checksCopy=releaseChecksCopy[locale]
  const releasePanel=releasePanelCopy[locale]
  const [environment,setEnvironment]=useState<'main'|'production'>(currentGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)||'main')
  const localEnvironment=currentGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)||'main'
  const [tab,setTab]=useState<Tab>('overview')
  const [files,setFiles]=useState<SourceEntry[]>([])
  const [base,setBase]=useState('')
  const [connected,setConnected]=useState(false)
  const [githubCredentialStored,setGithubCredentialStored]=useState<boolean|null>(null)
  const [githubCredentialDenied,setGithubCredentialDenied]=useState(false)
  const [managedGitHubRead,setManagedGitHubRead]=useState(false)
  const [managedGitHubSetup,setManagedGitHubSetup]=useState<GitHubSetup|null>(null)
  const [githubReadFailure,setGitHubReadFailure]=useState<'limited'|'unavailable'|null>(null)
  const [githubChecks,setGitHubChecks]=useState(0)
  const [githubChecking,setGitHubChecking]=useState(true)
  const [githubChangePending,setGithubChangePending]=useState(false)
  const githubCredentialVersion=useRef(0)
  const githubWriteInFlight=useRef(false)
  const proposalBase=useRef<string|null>(null)
  const manualDraftBase=useRef<string|null>(null)
  const sourceRevision=useRef('')
  const [databaseConnected,setDatabaseConnected]=useState<boolean|null>(null)
  const [databaseChecking,setDatabaseChecking]=useState(true)
  const [databaseChecks,setDatabaseChecks]=useState(0)
  const databaseCredentialVersion=useRef(0)
  const [databaseChangePending,setDatabaseChangePending]=useState(false)
  const databaseWriteInFlight=useRef(false)
  const [path,setPath]=useState('')
  const [fileRead,setFileRead]=useState<{path:string;state:'loading'|'failed'}|null>(null)
  const [line,setLine]=useState(1)
  const [originals,setOriginals]=useState<Record<string,string>>({})
  const [drafts,setDrafts]=useState<Record<string,string|null>>({})
  const [search,setSearch]=useState('')
  const [newPath,setNewPath]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [title,setTitle]=useState('')
  const [aiPrompt,setAiPrompt]=useState('')
  const [aiReply,setAiReply]=useState<{answer:string;changes:SourceChange[];base:string;drafts:typeof drafts;originals:typeof originals}|null>(null)
  const aiReplyStale=Boolean(aiReply&&(aiReply.base!==base||aiReply.drafts!==drafts||aiReply.originals!==originals))
  const [textAiPrompt,setTextAiPrompt]=useState('')
  const [textAiResult,setTextAiResult]=useState<TextAiResult|null>(null)
  const [pendingTextAiResult,setPendingTextAiResult]=useState<{result:TextAiResult;reportId:string|null}|null>(null)
  const [errorReports,setErrorReports]=useState<RecoveryReport[]>([])
  const [errorReportsStatus,setErrorReportsStatus]=useState<'loading'|'ready'|'error'>('loading')
  const [linkedReport,setLinkedReport]=useState<RecoveryReport|null>(null)
  const linkedReportId=useRef<string|null>(null)
  const [incidentLinkStatus,setIncidentLinkStatus]=useState<'idle'|'loading'|'missing'|'error'>('idle')
  const visibleErrorReports=linkedReport&&!errorReports.some(report=>report.id===linkedReport.id)?[linkedReport,...errorReports]:errorReports
  const [selectedErrorReport,setSelectedErrorReport]=useState<string|null>(null)
  const incidentUnverified=selectedErrorReport!==null&&incidentLinkStatus!=='idle'
  const incidentIntent=useRef(false)
  const incidentRead=useRef(0)
  const [verifyReportId,setVerifyReportId]=useState<string|null>(null)
  const [closureReviews,setClosureReviews]=useState<ReadonlySet<string>>(()=>new Set())
  const [verifiedReleaseSha,setVerifiedReleaseSha]=useState('')
  const [verificationNote,setVerificationNote]=useState('')
  const [proposal,setProposal]=useState<Proposal|null>(null)
  const [history,setHistory]=useState<Commit[]>([])
  const [historyState,setHistoryState]=useState<'idle'|'loading'|'ready'|'failed'>('idle')
  const [pulls,setPulls]=useState<Pull[]>([])
  const [versionUnconfirmed,setVersionUnconfirmed]=useState<"publish"|"restore"|null>(null)
  const versionWriteInFlight=useRef(false)
  const [pullChecks,setPullChecks]=useState<PullChecks|null>(null)
  const [credential,setCredential]=useState('')
  const [databaseKey,setDatabaseKey]=useState('')
  const [elementSearch,setElementSearch]=useState('')
  const [previewPath,setPreviewPath]=useState('/')
  const [preview,setPreview]=useState('')
  const [previewWidth,setPreviewWidth]=useState('100%')
  const [restore,setRestore]=useState('')
  const requestId=useRef(0)
  const uploadRef=useRef<HTMLInputElement>(null)
  const [saveNeedsReview,setSaveNeedsReview]=useState(false)
  const [saveHistoryChecked,setSaveHistoryChecked]=useState(false)
  const [failedImport,setFailedImport]=useState<File|null>(null)
  const [localImportFailure,setLocalImportFailure]=useState<"unreadable"|"invalid"|"revision"|null>(null)
  const changes=Object.entries(drafts).filter(([file,content])=>content===null||!files.some(f=>f.path===file)||content!==originals[file]).map(([file,content])=>({path:file,content}))
  const fileReady=Object.hasOwn(originals,path)||Object.hasOwn(drafts,path)
  const value=drafts[path]===null?'':drafts[path]??originals[path]??''
  useEffect(()=>{
    if(changes.length===0){proposalBase.current=null;manualDraftBase.current=null}
  },[drafts,changes.length])

  const acceptSourceTree=useCallback((data:SourceTree)=>{
    if(!/^[a-f0-9]{40}$/.test(data.head)||!Array.isArray(data.files))throw Error('De bronversie is niet bevestigd.')
    // Refresh connection status independently from the editing snapshot. A
    // draft authored against SHA A must never be resubmitted as if based on B.
    if(proposalBase.current||manualDraftBase.current)return
    if(sourceRevision.current!==data.head){
      sourceRevision.current=data.head
      requestId.current++
      setOriginals({});setDrafts({});setAiReply(null);setPath('')
    }
    setBase(data.head);setFiles(data.files)
  },[])

  function pinManualBase(revision=base){
    if(revision!==sourceRevision.current||!/^[a-f0-9]{40}$/.test(revision))return false
    manualDraftBase.current=revision
    return true
  }

  async function action(task:()=>Promise<unknown>){
    if(busy)return
    setBusy(true);setMessage('')
    try{await task()}catch(error){setMessage(humanizeAppError(error))}
    finally{setBusy(false)}
  }
  async function changeGithubConnection(disconnect:boolean){
    if(githubWriteInFlight.current||busy||githubChecking||githubChangePending)return
    githubWriteInFlight.current=true
    try{
      await action(async()=>{
        try{
          const result=await withRequestDeadline(31_000,signal=>api<unknown>(
            '/api/god/connection',disconnect?undefined:{credential},disconnect?'DELETE':'POST',signal,
          ))
          if(!confirmedGodGithubConnectionReply(result))throw new Error()
          githubCredentialVersion.current++
          setConnected(!disconnect)
          setGithubCredentialDenied(false)
          setGithubCredentialStored(!disconnect)
          if(!disconnect){setCredential('');setMessage(githubStatusCopy[locale].saved)}
        }catch(error){
          if(error instanceof MakerRequestError&&[400,401,403,413,429].includes(error.status)&&error.code!==GOD_GITHUB_CONNECTION_UNCONFIRMED)throw error
          githubCredentialVersion.current++
          setConnected(false);setGithubCredentialDenied(false);setGithubCredentialStored(null)
          setGithubChangePending(true)
          setMessage(githubChangeUnconfirmed[locale])
        }
      })
    }finally{githubWriteInFlight.current=false}
  }
  async function changeDatabaseConnection(disconnect:boolean){
    if(databaseWriteInFlight.current||busy||databaseChecking||databaseChangePending)return
    databaseWriteInFlight.current=true
    try{
      await action(async()=>{
        try{
          const result=await withRequestDeadline(31_000,signal=>api<unknown>(
            '/api/god/sql',disconnect?{action:'disconnect'}:{action:'connect',credential:databaseKey},'POST',signal,
          ))
          if(!confirmedGodSqlCredentialReply(result,localEnvironment))throw new Error()
          databaseCredentialVersion.current++
          setDatabaseConnected(!disconnect)
          if(!disconnect){setDatabaseKey('');setMessage(dbAccess.saved)}
        }catch(error){
          if(error instanceof MakerRequestError&&[400,401,403,413,429].includes(error.status))throw error
          databaseCredentialVersion.current++
          setDatabaseConnected(null);setDatabaseChangePending(true)
          setMessage(databaseChangeUnconfirmed[locale])
        }
      })
    }finally{databaseWriteInFlight.current=false}
  }
  const proposalReadReady=managedGitHubRead||managedGitHubSetup==='configured'||connected&&managedGitHubSetup!=='invalid'
  async function load(){
    const version=githubCredentialVersion.current
    const data=await withRequestDeadline(12_000,signal=>api<SourceTree>('/api/god/source',undefined,'GET',signal))
    acceptSourceTree(data)
    if(version===githubCredentialVersion.current){
      setConnected(data.connected);setGithubCredentialDenied(data.personalWriteStatus==='denied'||(!data.managedReadConnected&&data.credentialStored===true&&!data.connected))
      setManagedGitHubRead(data.managedReadConnected===true);setGitHubReadFailure(null)
    }
  }
  useEffect(()=>{
    const controller=new AbortController()
    const version=githubCredentialVersion.current
    const credentialUnchanged=()=>!controller.signal.aborted&&version===githubCredentialVersion.current
    const checkLocal=withRequestDeadline(25_000,signal=>api<GitHubStatus>('/api/god/source?action=connection-status',undefined,'GET',signal),controller.signal)
      .then(data=>{
        if(!credentialUnchanged())return
        setGithubCredentialStored(typeof data?.credentialStored==='boolean'?data.credentialStored:null)
        if(typeof data?.credentialStored==='boolean')setGithubChangePending(false)
        setManagedGitHubSetup(data.managedReadStatus==='configured'||data.managedReadStatus==='not-configured'||data.managedReadStatus==='invalid'?data.managedReadStatus:null)
      }).catch(()=>{if(credentialUnchanged()){setGithubCredentialStored(null);setManagedGitHubSetup(null)}})
    const checkProvider=withRequestDeadline(25_000,signal=>api<SourceTree>('/api/god/source',undefined,'GET',signal),controller.signal).then(data=>{
      if(!credentialUnchanged())return
      acceptSourceTree(data)
      setConnected(data.connected===true);setGithubCredentialDenied(data.personalWriteStatus==='denied'||(!data.managedReadConnected&&data.credentialStored===true&&!data.connected))
      setManagedGitHubRead(data.managedReadConnected===true)
      setGitHubReadFailure(null)
    }).catch(error=>{
      if(!credentialUnchanged())return
      setConnected(false);setGithubCredentialDenied(false);setManagedGitHubRead(false)
      setGitHubReadFailure(error instanceof MakerRequestError&&error.status===429?'limited':'unavailable')
      setMessage(humanizeAppError(error))
    })
    void Promise.all([checkLocal,checkProvider]).finally(()=>{if(!controller.signal.aborted)setGitHubChecking(false)})
    return()=>controller.abort()
  },[githubChecks,acceptSourceTree])
  useEffect(()=>{
    const controller=new AbortController()
    const version=databaseCredentialVersion.current
    const isCurrent=()=>!controller.signal.aborted&&databaseCredentialVersion.current===version
    void withRequestDeadline(8_000,signal=>api<{connected:unknown;environment?:unknown}>('/api/god/sql',undefined,'GET',signal),controller.signal).then(data=>{
      if(!isCurrent())return
      const confirmed=data?.environment===localEnvironment&&typeof data.connected==='boolean'
      setDatabaseConnected(confirmed?data.connected as boolean:null)
      if(confirmed)setDatabaseChangePending(false)
    }).catch(()=>{if(isCurrent())setDatabaseConnected(null)})
      .finally(()=>{if(isCurrent())setDatabaseChecking(false)})
    return()=>controller.abort()
  },[databaseChecks,localEnvironment])
  const readErrorReports=useCallback((cancel?:AbortSignal)=>{
    const read=++incidentRead.current
    let missingId:string|null=null
    const isCurrent=()=>!cancel?.aborted&&read===incidentRead.current
    const requested=new URLSearchParams(window.location.search).get('error-report')
    const recent=withRequestDeadline(15_000,signal=>api<{reports:RecoveryReport[]}>('/api/god/error-reports?limit=60',undefined,'GET',signal),cancel).then(data=>{
      if(!isCurrent())return
      if(!validMakerReportList(data?.reports,60))throw new Error('Foutrapporten ontbreken.')
      setErrorReports(pendingMakerIncidents(data.reports).filter(report=>report.id!==missingId))
      setErrorReportsStatus('ready')
    }).catch(()=>{
      if(isCurrent())setErrorReportsStatus('error')
    })
    const offerLink=!incidentIntent.current&&requested!==null
    const id=offerLink?requested:linkedReportId.current
    if(id===null)return recent
    if(offerLink)setTab('ai')
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)){
      incidentIntent.current=true
      setIncidentLinkStatus('missing')
      return recent
    }
    if(offerLink)setIncidentLinkStatus('loading')
    const exact=withRequestDeadline(15_000,signal=>api<{report:RecoveryReport|null}>('/api/god/error-reports?id='+id.toLowerCase(),undefined,'GET',signal),cancel).then(data=>{
      if(!isCurrent()||(offerLink?incidentIntent.current:linkedReportId.current!==id))return
      if(!validExactMakerReport(data?.report,id))throw new Error('Onbevestigd foutrapport.')
      // An existing draft stays linked until deliberately detached, even if its incident has closed.
      linkedReportId.current=data.report?.id??(offerLink?null:id)
      setLinkedReport(data.report)
      if(!data.report){
        missingId=id.toLowerCase()
        setErrorReports(current=>current.filter(report=>report.id!==missingId))
      }
      if(!offerLink){
        setIncidentLinkStatus(data.report?'idle':'missing')
        return
      }
      incidentIntent.current=true
      if(!data.report){setIncidentLinkStatus('missing');return}
      setIncidentLinkStatus('idle')
      setSelectedErrorReport(data.report.id)
      setTextAiPrompt(makerIncidentPrompt(data.report))
    }).catch(()=>{
      if(isCurrent()&&(offerLink?!incidentIntent.current:linkedReportId.current===id))setIncidentLinkStatus('error')
    })
    return Promise.all([recent,exact]).then(()=>{})
  },[])
  useEffect(()=>{
    const controller=new AbortController()
    void readErrorReports(controller.signal).catch(()=>{})
    return()=>controller.abort()
  },[readErrorReports])
  useEffect(()=>{if(!changes.length)return;const guard=(event:BeforeUnloadEvent)=>{event.preventDefault()};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard)},[changes.length])

  async function open(file:string,targetLine=1){
    const id=++requestId.current
    setPath(file);setLine(targetLine);setTab('source');setMessage('');setFileRead(null)
    if(!base||base!==sourceRevision.current||originals[file]!==undefined||drafts[file]!==undefined)return
    setFileRead({path:file,state:'loading'})
    try{
      const sourceBase=base
      const purpose=proposalBase.current?'&purpose=proposal':''
      const data=await withRequestDeadline(12_000,signal=>api<{content:string}>(`/api/god/source?action=file${purpose}&path=${encodeURIComponent(file)}&ref=${sourceBase}`,undefined,'GET',signal))
      if(sourceRevision.current!==sourceBase)return
      if(typeof data?.content!=='string')throw Error('Unconfirmed source file')
      setOriginals(current=>({...current,[file]:data.content}))
      if(requestId.current===id){setLine(targetLine);setFileRead(null)}
    }catch{if(requestId.current===id)setFileRead({path:file,state:'failed'})}
  }
  function addFile(){
    const file=newPath.trim()
    if(!editablePath(file)){setMessage('Gebruik een geldig bronpad, bijvoorbeeld components/mijn-knop.tsx.');return}
    if(files.some(f=>f.path===file)||Object.hasOwn(drafts,file)){setMessage('Dit bestand bestaat al.');return}
    if(!pinManualBase())return
    setOriginals(current=>({...current,[file]:''}));setDrafts(current=>({...current,[file]:''}));setPath(file);setTab('source');setLine(1);setNewPath('')
  }
  function exportDraft(){
    const blob=new Blob([JSON.stringify({base,title:title||'God Mode concept',changes},null,2)],{type:'application/json'})
    const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='god-mode-concept.json';link.click();URL.revokeObjectURL(url)
  }
  async function importDraft(file:File){
    setFailedImport(null);setLocalImportFailure(null)
    let text:string
    try{text=await withRequestDeadline(6_000,()=>file.text())}
    catch{setLocalImportFailure('unreadable');return}
    let decoded:unknown
    try{decoded=JSON.parse(text)}
    catch{setLocalImportFailure('invalid');return}
    const parsed=changeSetSchema.safeParse(decoded)
    if(!parsed.success){setLocalImportFailure('invalid');return}
    const data=parsed.data
    if(data.base!==base){setLocalImportFailure('revision');return}
    const missing=data.changes.filter(c=>originals[c.path]===undefined&&files.some(f=>f.path===c.path))
    let loaded:ReadonlyArray<readonly [string,string]>
    try{
      const result=await withRequestDeadline(12_000,signal=>Promise.allSettled(missing.map(async c=>{
        const item=await api<{content:string}>(`/api/god/source?action=file&path=${encodeURIComponent(c.path)}&ref=${data.base}`,undefined,'GET',signal)
        if(typeof item?.content!=='string')throw Error('Unconfirmed source file')
        return [c.path,item.content] as const
      })))
      loaded=result.map(item=>{
        if(item.status==='rejected')throw item.reason
        return item.value
      })
    }catch{setFailedImport(file);return}
    if(!pinManualBase(data.base)){setLocalImportFailure('revision');return}
    setOriginals(current=>({...current,...Object.fromEntries(loaded)}));setDrafts(current=>({...current,...Object.fromEntries(data.changes.map(c=>[c.path,c.content]))}));setTitle(data.title)
  }
  async function save(){
    if(saveNeedsReview)return
    const submitted=changes
    try{
      const data=await withRequestDeadline(12_000,signal=>api<unknown>('/api/god/source',
        {action:'save',base,title,changes:submitted},'POST',signal))
      const receipt=readGodProposalSaveReceipt(data,STUDIO_REPOSITORY)
      if(!receipt)throw Error('UNCONFIRMED_PROPOSAL')
      setProposal(receipt)
      setDrafts(current=>{
        const remaining={...current}
        for(const change of submitted)if(remaining[change.path]===change.content)delete remaining[change.path]
        return remaining
      })
      setTab('versions')
      setMessage('Codevoorstel opgeslagen. GitHub voert de tests uit. De live app is nog niet gewijzigd.')
      await loadHistory()
    }catch(error){
      if(error instanceof MakerRequestError&&[400,401,403,409,428].includes(error.status))throw error
      setSaveNeedsReview(true);setSaveHistoryChecked(false)
    }
  }
  async function checkSaveHistory(){
    if(await loadHistory()){
      setSaveHistoryChecked(true)
      setTab('versions')
    }else setMessage(historyFailureCopy[locale])
  }

  async function loadPullChecks(pull:Pull){
    const target={number:pull.number,sha:pull.head.sha}
    setPullChecks({...target,state:'loading'})
    try{
      const data=await withRequestDeadline(12_000,signal=>api<{runs:Run[]}>(`/api/god/source?action=checks&sha=${target.sha}`,undefined,'GET',signal))
      const runs=readGodSourceWorkflowChecks(data?.runs,target.sha)
      if(!runs)throw new Error('Unconfirmed check revision')
      setPullChecks({...target,state:'loaded',runs})
    }catch{
      setPullChecks({...target,state:'failed'})
    }
  }
  async function loadHistory(){
    setPullChecks(null);setHistoryState('loading')
    try{
      const data=await withRequestDeadline(12_000,signal=>api<unknown>('/api/god/source?action=history',undefined,'GET',signal))
      const verified=readGodStudioHistory(data)
      if(!verified)throw Error('Unconfirmed history')
      setHistory(verified.commits);setPulls(verified.pulls);setHistoryState('ready');setVersionUnconfirmed(null)
      return true
    }catch{setHistoryState('failed');return false}
  }
  async function publishVersion(pull:Pull){
    if(versionWriteInFlight.current||versionUnconfirmed||!connected||historyState!=='ready')return
    versionWriteInFlight.current=true
    try{
      const data=await withRequestDeadline(25_000,signal=>api<{ok?:unknown;sha?:unknown}>(
        '/api/god/source',{action:'publish',number:pull.number,sha:pull.head.sha},'POST',signal))
      if(data?.ok!==true||typeof data.sha!=='string'||!/^[a-f0-9]{40}$/.test(data.sha))throw new Error()
      setMessage(publicationCopy[locale][1])
      setPulls(current=>current.filter(item=>item.number!==pull.number))
      await Promise.all([loadHistory(),load().catch(()=>{})])
    }catch(error){
      if(error instanceof MakerRequestError&&[400,401,403,409,428].includes(error.status))throw error
      setVersionUnconfirmed("publish")
    }finally{versionWriteInFlight.current=false}
  }
  async function createRestoreProposal(){
    const latest=history[0]?.sha
    if(versionWriteInFlight.current||versionUnconfirmed||!connected||historyState!=='ready'||
      !latest||!history.some(commit=>commit.sha===restore))return
    versionWriteInFlight.current=true
    try{
      const data=await withRequestDeadline(25_000,signal=>api<unknown>(
        '/api/god/source',{action:'restore',target:restore,base:latest},'POST',signal))
      const receipt=readGodProposalSaveReceipt(data,STUDIO_REPOSITORY)
      if(!receipt)throw new Error()
      setProposal(receipt)
      setRestore('')
      await loadHistory()
    }catch(error){
      if(error instanceof MakerRequestError&&[400,401,403,409,428].includes(error.status))throw error
      setVersionUnconfirmed("restore")
    }finally{versionWriteInFlight.current=false}
  }
  async function askAi(){
    if(!fileReady)return
    const selected=Array.from(new Set([path,...changes.map(c=>c.path)])).filter(Boolean)
    const context=selected.map(file=>({path:file,content:drafts[file]??originals[file]??''})).filter(f=>drafts[f.path]!==null)
    setAiReply(null)
    try{
      const payload=await withRequestDeadline(26_000,signal=>api<unknown>('/api/god/code-assistant',{
        message:aiPrompt,files:context,
      },'POST',signal))
      if(sourceRevision.current!==base)return
      const reply=readGodCodeProposal(payload,editablePath)
      if(!reply){setMessage(codeProposalUnavailable[locale]);return}
      setAiReply({...reply,base,drafts,originals})
    }catch(error){
      if(sourceRevision.current===base)setMessage(error instanceof MakerRequestError&&error.status<500
        ?humanizeAppError(error):codeProposalUnavailable[locale])
    }
  }
  async function applyAi(){
    if(!aiReply)return
    if(aiReplyStale||aiReply.base!==sourceRevision.current){setAiReply(null);setMessage(staleCodeProposal[locale]);return}
    const existing=aiReply.changes.filter(c=>files.some(f=>f.path===c.path)&&originals[c.path]===undefined)
    if(existing.length)throw new Error('De AI wil een bestaand bestand wijzigen dat niet was geopend. Open dat bestand eerst en vraag een nieuw voorstel met die context.')
    if(!pinManualBase())return
    setDrafts(current=>({...current,...Object.fromEntries(aiReply.changes.map(c=>[c.path,c.content]))}));setAiReply(null);setMessage('AI-voorstel in je concept gezet. Controleer de verschillen voordat je opslaat.')
  }

  async function loadErrorReports(){
    setErrorReportsStatus('loading')
    await readErrorReports()
  }

  function selectErrorReport(id:string,prompt:string){
    if(incidentUnverified&&id===selectedErrorReport)return
    incidentIntent.current=true
    linkedReportId.current=id
    setLinkedReport(current=>current?.id===id?current:errorReports.find(report=>report.id===id)??null)
    setIncidentLinkStatus('idle')
    setSelectedErrorReport(id)
    setTextAiPrompt(prompt)
    setTextAiResult(null)
  }

  function detachErrorReport(clearPrompt=false){
    incidentIntent.current=true
    linkedReportId.current=null
    setLinkedReport(null)
    setIncidentLinkStatus('idle')
    setSelectedErrorReport(null)
    if(clearPrompt&&selectedErrorReport){setTextAiPrompt('');setTextAiResult(null)}
  }

  async function executeTextAi(){
    if(pendingTextAiResult)return
    if(incidentUnverified)throw new Error(incidentLinkCopy[locale][incidentLinkStatus])
    const prompt=textAiPrompt.trim()
    if(!prompt)throw new Error('Beschrijf eerst wat de AI moet uitvoeren.')
    if(changes.length)throw new Error('Er staan al conceptwijzigingen klaar. Sla ze eerst op, exporteer ze of maak ze ongedaan voordat je een nieuwe AI-uitvoering start.')

    function unconfirmedProposal(){
      if(selectedErrorReport&&linkedReportId.current===selectedErrorReport)setIncidentLinkStatus('error')
      setMessage(proposalExecutionUnavailable[locale])
    }

    let payload:unknown
    try{
      // This bounds the entire response, not just individual server steps.
      // Never replay: a linked incident update might already have succeeded.
      payload=await withRequestDeadline(120_000,signal=>api<unknown>('/api/god/text-execution',{
        message:prompt,
        ...(selectedErrorReport?{errorReportId:selectedErrorReport}:{}),
      },'POST',signal))
    }catch(error){
      if(!(error instanceof MakerRequestError)||error.code==='incident_status_unconfirmed'||
         error.status===408||error.status>=500){
        unconfirmedProposal()
        return
      }
      throw error
    }

    const result=readGodTextProposal(payload,editablePath)
    if(!result){unconfirmedProposal();return}
    await loadTextAiProposal({result,reportId:selectedErrorReport})
  }

  async function loadTextAiProposal(candidate:{result:TextAiResult;reportId:string|null}){
    if(changes.length||incidentUnverified||candidate.reportId!==selectedErrorReport)return
    const {result}=candidate
    const selected=new Set(result.selectedFiles)
    const existingChanges=result.changes.filter(change=>selected.has(change.path))
    let source:{tree:SourceTree;originalFiles:Record<string,string>}
    try{
      source=await withRequestDeadline(12_000,async signal=>{
        const loaded=await Promise.all(existingChanges.map(async change=>{
          const data=await api<{content:string}>(`/api/god/source?action=file&purpose=proposal&path=${encodeURIComponent(change.path)}&ref=${result.base}`,undefined,'GET',signal)
          if(typeof data?.content!=='string')throw new Error('Onbevestigde broninhoud.')
          return [change.path,data.content] as const
        }))
        signal.throwIfAborted()
        const tree=await api<SourceTree>('/api/god/source?purpose=proposal&ref='+result.base,undefined,'GET',signal)
        if(tree?.head!==result.base||!Array.isArray(tree.files))throw new Error('De bronversie van het concept is niet bevestigd.')
        return {tree,originalFiles:Object.fromEntries(loaded)}
      })
    }catch{
      setPendingTextAiResult(candidate)
      return
    }
    const {tree,originalFiles}=source
    setPendingTextAiResult(null)
    if(result.changes.some(change=>change.content!==originalFiles[change.path]))proposalBase.current=result.base
    sourceRevision.current=result.base
    requestId.current++
    setBase(result.base)
    setFiles(tree.files)
    setOriginals(originalFiles)
    setDrafts(Object.fromEntries(result.changes.map(change=>[change.path,change.content])))
    setTitle(result.title)
    setTextAiResult(result)
    if(result.changes[0])setPath(result.changes[0].path)
    if(candidate.reportId)await loadErrorReports().catch(()=>{})
    setMessage('AI tekstuitvoering is als concept klaargezet. Controleer de wijzigingen en publiceer pas na geslaagde tests.')
  }

  function requireClosureStatus(reportId:string){
    setClosureReviews(current=>new Set([...current,reportId]))
    setMessage(incidentClosureUnconfirmed[locale])
  }

  async function checkClosureStatus(reportId:string){
    try{
      const data=await withRequestDeadline(12_000,signal=>api<{report:RecoveryReport|null}>(
        '/api/god/error-reports?id='+encodeURIComponent(reportId),undefined,'GET',signal))
      if(!validExactMakerReport(data?.report,reportId)){setMessage(incidentClosureUnconfirmed[locale]);return}
      const report=data.report
      setClosureReviews(current=>new Set([...current].filter(id=>id!==reportId)))
      if(report){
        setErrorReports(current=>current.some(row=>row.id===reportId)?current.map(row=>row.id===reportId?report:row):[report,...current])
        if(linkedReportId.current===reportId){setLinkedReport(report);setIncidentLinkStatus('idle')}
        setMessage(closureStatusCopy[locale][1])
      }else{
        setErrorReports(current=>current.filter(row=>row.id!==reportId))
        if(linkedReportId.current===reportId){setLinkedReport(null);setIncidentLinkStatus('missing')}
        setVerifyReportId(current=>current===reportId?null:current)
        setMessage(closureStatusCopy[locale][2])
      }
    }catch{setMessage(incidentClosureUnconfirmed[locale])}
  }

  async function resolveErrorReport(reportId:string){
    if(closureReviews.has(reportId)){setMessage(incidentClosureUnconfirmed[locale]);return}
    if(!/^[a-f0-9]{40}$/i.test(verifiedReleaseSha.trim()))throw new Error(incident.shaHint)
    if(verificationNote.trim().length<30)throw new Error(incident.noteHint)
    const sha=verifiedReleaseSha.trim().toLowerCase()
    let result:{ok?:unknown;reportId?:unknown;evidence?:{runId:number;sha:string;environment:string}}
    try{
      result=await withRequestDeadline(20_000,signal=>api<typeof result>('/api/god/error-reports',{
        action:'resolve',reportId,sha,note:verificationNote.trim(),
      },'POST',signal))
    }catch(error){
      if(!(error instanceof MakerRequestError)||error.status===408||error.status>=500||error.code==='maker_report_changed'){
        requireClosureStatus(reportId);return
      }
      throw error
    }
    const proof=result?.evidence
    if(result?.ok!==true||result.reportId!==reportId||proof?.sha!==sha||proof.environment!==localEnvironment||
       !Number.isSafeInteger(proof.runId)||proof.runId<=0){
      requireClosureStatus(reportId);return
    }
    if(linkedReportId.current===reportId){linkedReportId.current=null;setLinkedReport(null)}
    setErrorReports(current=>current.filter(report=>report.id!==reportId))
    if(selectedErrorReport===reportId)detachErrorReport(true)
    setVerifyReportId(null);setVerifiedReleaseSha('');setVerificationNote('')
    await loadErrorReports().catch(()=>{})
    setMessage(incident.closed.replace('{run}',String(proof.runId)))
  }
  function inspectFrame(frame:HTMLIFrameElement){
    try{
      const doc=frame.contentDocument;if(!doc)return
      doc.addEventListener('click',event=>{
        event.preventDefault();event.stopPropagation();event.stopImmediatePropagation()
        const element=event.target && (event.target as Node).nodeType===1 ? event.target as HTMLElement : null
        const target=element?.closest('button,a,input,select,textarea,label,h1,h2,h3')||element
        const text=(target?.getAttribute('aria-label')||target?.textContent||'').trim().replace(/\s+/g,' ').slice(0,80)
        if(text){setElementSearch(text);setMessage(`Onderdeel geselecteerd: ${text}`)}
      },true)
      doc.addEventListener('submit',event=>event.preventDefault(),true)
    }catch{setMessage('Deze pagina kan niet worden geïnspecteerd. Gebruik de onderdelenzoeker hieronder.')}
  }
  const indexed=(targets as SourceTarget[]).filter(t=>`${t.label} ${t.handler} ${t.file}`.toLowerCase().includes(elementSearch.toLowerCase())).slice(0,100)

  function prepareAiFromBuilder(prompt:string,file?:string,line=1){
    setAiPrompt(prompt)
    if(file){
      void open(file,line)
      return
    }
    setTab('source')
    setMessage('AI-opdracht voorbereid. Open het relevante bronbestand zodat de AI voldoende context krijgt.')
  }

  return <div className="space-y-4">
    <nav aria-label="God Mode gereedschappen" className="min-w-0 space-y-3 rounded-2xl border p-3">
      <div className="flex flex-wrap gap-2">
        {(['main','production'] as const).map(target=><button key={target} type="button" aria-pressed={environment===target} disabled={busy||!!pendingTextAiResult} onClick={()=>{setEnvironment(target);detachErrorReport(true);setTab('overview')}} className={'rounded-xl border px-4 py-2 text-sm font-black '+(environment===target?'border-amber-500 bg-amber-500/15':'hover:border-violet-500')}>{t[target]}</button>)}
        <a href={GOD_ENVIRONMENTS[environment].origin+'/god-mode'} target="_blank" rel="noopener noreferrer" className="ml-auto rounded-xl border border-violet-500/50 px-3 py-2 text-xs font-bold text-violet-400">{environmentLinks[locale]}</a>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" aria-label={t.studio}>{(Object.keys(sections) as Section[]).map(section=><button key={section} type="button" aria-pressed={(sections[section] as readonly string[]).includes(tab)} onClick={()=>{const destination=sections[section][0] as Tab;setTab(destination);if(destination==='versions')void action(loadHistory)}} className={'min-w-0 rounded-xl px-3 py-3 text-sm font-bold leading-snug sm:px-4 '+((sections[section] as readonly string[]).includes(tab)?'bg-violet-600 text-white':'border hover:bg-muted')}>{t[section]}</button>)}</div>
      {(['overview','recovery','studio','release','advanced'] as const).map(section=>(sections[section] as readonly string[]).includes(tab)&&sections[section].length>1?<div key={section} className="min-w-0 border-t pt-3" aria-label={t[section]}>
        <label className="block text-xs font-bold sm:hidden">{t[section]}
          <select aria-label={t[section]} value={tab} onChange={event=>{const next=event.target.value as Tab;setTab(next);if(next==='versions')void action(loadHistory)}} className="mt-2 w-full min-w-0 rounded-xl border bg-background px-3 py-3 text-sm font-semibold">
            {tabs.filter(([key])=>(sections[section] as readonly string[]).includes(key)).map(([key])=><option key={key} value={key}>{tabNames[locale][key]}</option>)}
          </select>
        </label>
        <div className="hidden min-w-0 flex-wrap gap-2 sm:flex">{tabs.filter(([key])=>(sections[section] as readonly string[]).includes(key)).map(([key])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);if(key==='versions')void action(loadHistory)}} className={'min-w-0 break-words rounded-lg border px-3 py-3 text-left text-xs font-bold leading-snug sm:text-center '+(tab===key?'border-violet-500 bg-violet-500/10':'hover:border-violet-500')}>{tabNames[locale][key]}</button>)}</div>
      </div>:null)}
    </nav>
    {environment==='production'&&<p className="rounded-xl border border-amber-500/40 p-3 text-sm">{t.warning}</p>}
        {saveNeedsReview&&environment===localEnvironment&&<div className="flex flex-wrap items-center gap-2">
      <p role="alert" data-no-translate className="text-sm">{sourceSaveCopy[locale].unconfirmed}</p>
      <button type="button" disabled={busy} onClick={()=>void action(checkSaveHistory)} className="rounded border px-3 py-2 text-sm">{sourceSaveCopy[locale].review}</button>
      {tab==='versions'&&saveHistoryChecked&&historyState==='ready'&&<button type="button" disabled={busy} onClick={()=>{setSaveNeedsReview(false);setSaveHistoryChecked(false);setTab('source')}} className="rounded border px-3 py-2 text-sm">{sourceSaveCopy[locale].resume}</button>}
    </div>}
{message&&<p role="status" className="whitespace-pre-wrap rounded-xl border border-violet-500/40 p-3 text-sm">{message}</p>}
    {environment!==localEnvironment&&tab!=='overview'&&tab!=='logs'?<section className="rounded-xl border border-amber-500/50 p-5">
      <a href={GOD_ENVIRONMENTS[environment].origin+'/god-mode'} className="font-bold text-violet-400 underline">{GOD_ENVIRONMENTS[environment].label}</a>
      <p className="mt-2 text-sm text-muted-foreground">{t.warning}</p>
    </section>:<>
    {tab==='overview'&&<MakerOverview key={environment} environment={environment} navigate={destination=>{setTab(destination);if(destination==='versions')void action(loadHistory)}}/>}
    {tab==='logs'&&<MakerLogs key={environment} environment={environment} onDiagnose={(reportId,prompt)=>{
      if(environment===localEnvironment&&!pendingTextAiResult&&!busy){
        if(reportId)selectErrorReport(reportId,prompt)
        else{detachErrorReport();setTextAiPrompt(prompt);setTextAiResult(null)}
      }
      setTab('ai')
    }} externalDiagnosis={environment!==localEnvironment}/>}
    {tab==='builder'&&<GodVisualBuilder onOpenSource={(file,line)=>void open(file,line)} onPrepareAi={prepareAiFromBuilder}/>}
    {tab==='ai'&&<section className="space-y-5">
      <div className="space-y-3 rounded-2xl border border-violet-500/40 bg-violet-500/5 p-4">
        <div>
          <h2 className="text-xl font-black">{tabNames[locale].ai}</h2>
          <p className="text-sm text-muted-foreground">{proposalReadCopy[locale][4]}</p>
        </div>
        {selectedErrorReport&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 p-3 text-sm">
          <span>{incident.linked} {selectedErrorReport.slice(0,8)}</span>
          <button type="button" disabled={busy||!!pendingTextAiResult} onClick={()=>detachErrorReport()} className="rounded-lg border px-3 py-2">{incident.detach}</button>
        </div>}
        <textarea
          aria-label={proposalReadCopy[locale][1]}
          disabled={busy||!!pendingTextAiResult}
          value={textAiPrompt}
          onChange={event=>{incidentIntent.current=true;if(!selectedErrorReport)setIncidentLinkStatus('idle');setTextAiPrompt(event.target.value)}}
          rows={7}
          maxLength={8000}
          placeholder="Bijvoorbeeld: voeg bij elke foutmelding een rapportageknop toe en laat de achtergrond-AI de oorzaak analyseren."
          className="w-full rounded-xl border bg-background p-3"
        />
        <button
          type="button"
          disabled={busy||!!pendingTextAiResult||incidentUnverified||!textAiPrompt.trim()||changes.length>0||!proposalReadReady}
          onClick={()=>void action(executeTextAi)}
          className="w-full rounded-xl bg-violet-600 p-3 font-black text-white disabled:opacity-50"
        >{busy?proposalReadCopy[locale][3]:proposalReadCopy[locale][2]}</button>
        {pendingTextAiResult&&<div className="space-y-2 rounded-xl border p-3">
          <p role="alert">{proposalSourceRetry[locale][0]}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy||incidentUnverified||changes.length>0} onClick={()=>void action(()=>loadTextAiProposal(pendingTextAiResult))} className="rounded border px-3 py-2">{proposalSourceRetry[locale][1]}</button>
            <button type="button" disabled={busy} onClick={()=>setPendingTextAiResult(null)} className="rounded border px-3 py-2">{proposalSourceRetry[locale][2]}</button>
          </div>
        </div>}
        {!proposalReadReady&&<p className="text-sm text-muted-foreground">{proposalReadCopy[locale][0]}</p>}
        {changes.length>0&&<p className="text-sm text-amber-500">Er staan al conceptwijzigingen klaar. Rond die eerst af voordat je een nieuwe tekstuitvoering start.</p>}
        {textAiResult&&<div className="space-y-3 rounded-xl border bg-background p-4">
          <div><b>{textAiResult.title}</b><p className="mt-1 whitespace-pre-wrap text-sm">{textAiResult.answer}</p></div>
          <p className="text-xs text-muted-foreground">Broncontext: {textAiResult.selectedFiles.join(', ')}</p>
          <p className="text-sm font-semibold">{textAiResult.changes.length} wijziging(en) staan in je concept.</p>
          <button type="button" onClick={()=>setTab('source')} className="rounded-xl border px-4 py-2 font-bold">CONCEPT CONTROLEREN</button>
        </div>}
      </div>

      <div className="space-y-3 rounded-2xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-xl font-black">{incident.heading}</h2><p className="text-sm text-muted-foreground">{incident.intro}</p></div>
          <button type="button" disabled={busy} onClick={()=>void action(loadErrorReports)} className="rounded-xl border px-4 py-2">{incidentLinkCopy[locale].refresh}</button>
        </div>
        {incidentLinkStatus!=='idle'&&<p role={incidentLinkStatus==='loading'?'status':'alert'} className="rounded-xl border p-4 text-sm">
          {incidentLinkCopy[locale][incidentLinkStatus]}
        </p>}
        {errorReportsStatus==='loading'&&<p role="status" className="rounded-xl border border-dashed p-4 text-sm">{incident.loading}</p>}
        {errorReportsStatus==='error'&&<p role="alert" className="rounded-xl border border-red-500/40 p-4 text-sm">{incident.unavailable}</p>}
        {errorReportsStatus==='ready'&&!visibleErrorReports.length&&<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{incident.empty}</p>}
        {visibleErrorReports.map(report=><article key={report.id} className={"space-y-3 rounded-xl border p-4 "+(report.status==='needs_maker'?'border-amber-500/50':'')}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-bold">{report.error_name||incident.error} · {report.route}</p>
              <p className="mt-1 text-sm text-muted-foreground">{report.error_message}</p>
            </div>
            <span className="rounded-full border px-2 py-1 text-xs font-black">{incident.status[incidentStatuses.indexOf(report.status==='auto_resolved'?'resolved':report.status)]??report.status}</span>
          </div>
          {report.ai_summary&&<p className="text-sm"><b>{incident.diagnosis}</b> {report.ai_summary}</p>}
          {report.maker_action&&<p className="rounded-lg border border-amber-500/30 p-3 text-sm"><b>{incident.action}</b> {report.maker_action}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy||!!pendingTextAiResult||incidentUnverified&&selectedErrorReport===report.id} onClick={()=>{
              selectErrorReport(report.id,makerIncidentPrompt(report))
              window.scrollTo({top:0,behavior:'smooth'})
            }} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-bold text-white">{incident.prepare}</button>
            <button type="button" aria-expanded={verifyReportId===report.id} disabled={busy} onClick={()=>{setVerifyReportId(id=>id===report.id?null:report.id);setVerifiedReleaseSha('');setVerificationNote('')}} className="rounded-lg border px-3 py-2 text-sm font-bold">{incident.verify}</button>
          </div>
          {verifyReportId===report.id&&<div className="space-y-3 rounded-lg border border-amber-500/40 p-3">
            <p className="text-sm">{incident.explanation}</p>
            <label className="block text-sm font-semibold">{incident.sha}
              <input aria-label={incident.sha} value={verifiedReleaseSha} onChange={event=>setVerifiedReleaseSha(event.target.value)} maxLength={40} spellCheck={false} autoComplete="off" className="mt-1 block w-full rounded border bg-background p-2 font-mono text-xs"/>
            </label>
            <label className="block text-sm font-semibold">{incident.note}
              <textarea aria-label={incident.note} value={verificationNote} onChange={event=>setVerificationNote(event.target.value)} maxLength={4000} rows={3} className="mt-1 block w-full rounded border bg-background p-2 text-sm" placeholder={incident.hint}/>
            </label>
            {closureReviews.has(report.id)&&<button data-incident-closure-status type="button" disabled={busy} onClick={()=>void action(()=>checkClosureStatus(report.id))} className="rounded-lg border px-3 py-2 text-sm">{closureStatusCopy[locale][0]}</button>}
            <button type="button" disabled={busy||closureReviews.has(report.id)||!/^[a-f0-9]{40}$/i.test(verifiedReleaseSha.trim())||verificationNote.trim().length<30} onClick={()=>void action(()=>resolveErrorReport(report.id))} className="rounded-lg border border-violet-500 px-3 py-2 text-sm font-bold disabled:opacity-50">{incident.confirm}</button>
          </div>}
        </article>)}
      </div>
    </section>}
    {tab==='automations'&&<GodAutomationBuilder onPrepareAi={prepareAiFromBuilder}/>}
    {tab==='source'&&<div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">Volledige broncode · {base.slice(0,8)||'laden…'} · {changes.length} conceptwijzigingen</p><div className="flex gap-2"><button onClick={exportDraft} disabled={!changes.length} className="rounded-xl border px-3 py-2 text-sm">Concept downloaden</button><button disabled={busy} onClick={()=>uploadRef.current?.click()} className="rounded-xl border px-3 py-2 text-sm">Concept importeren</button><input ref={uploadRef} type="file" accept="application/json" disabled={busy} hidden onChange={e=>{const file=e.target.files?.[0];if(file)void action(()=>importDraft(file));e.target.value=''}}/></div></div>
      {localImportFailure&&<p role="status" data-no-translate>{sourceImportCopy[locale][localImportFailure]}</p>}
      {failedImport&&<div className="space-y-2 rounded-xl border p-4">
        <p role="status">{sourceImportCopy[locale].failed}</p>
        <button type="button" disabled={busy} onClick={()=>void action(()=>importDraft(failedImport))} className="rounded border px-3 py-2 text-sm">{sourceImportCopy[locale].retry}</button>
      </div>}
      <div className="grid min-w-0 gap-4 lg:grid-cols-[260px_minmax(0,1fr)]"><aside className="space-y-3 rounded-xl border p-3"><input aria-label="Bestand zoeken" placeholder="Bestand of map zoeken…" value={search} onChange={e=>setSearch(e.target.value)} className="w-full rounded-lg border bg-background p-2 text-sm"/><div className="max-h-[55vh] overflow-auto">{Array.from(new Set([...files.map(f=>f.path),...Object.keys(drafts)])).filter(f=>f.toLowerCase().includes(search.toLowerCase())).sort().map(file=><button key={file} disabled={!base||busy} onClick={()=>void open(file)} className={`block w-full break-all rounded p-2 text-left font-mono text-xs ${path===file?'bg-violet-600 text-white':'hover:bg-muted'}`}>{Object.hasOwn(drafts,file)?'● ':''}{file}</button>)}</div><input aria-label="Nieuw bestandspad" placeholder="components/nieuwe-knop.tsx" value={newPath} onChange={e=>setNewPath(e.target.value)} className="w-full rounded-lg border bg-background p-2 text-xs"/><button disabled={busy||!base} onClick={addFile} className="w-full rounded-lg border p-2 text-sm font-bold">Bestand toevoegen</button></aside><section className="min-w-0 space-y-3">{path?<><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="break-all font-mono text-sm">{path}</h2><button disabled={busy||!fileReady} onClick={()=>{if(!fileReady||!pinManualBase())return;setDrafts(current=>({...current,[path]:null}));setMessage('Verwijdering staat klaar in je concept; pas definitief na publicatie.')}} className="rounded border border-red-500/50 px-3 py-2 text-xs text-red-500">Bestand verwijderen</button></div>{!fileReady?<div className="space-y-2 rounded-xl border p-4">
        <p role="status">{fileRead?.path===path&&fileRead.state==='loading'?sourceFileCopy[locale].loading:sourceFileCopy[locale].failed}</p>
        <button type="button" disabled={busy||!base||fileRead?.path===path&&fileRead.state==='loading'} onClick={()=>void open(path,line)} className="rounded border px-3 py-2 text-sm">{sourceFileCopy[locale].retry}</button>
      </div>:drafts[path]===null?<div className="rounded-xl border border-red-500 p-4">Bestand gemarkeerd voor verwijdering. <button onClick={()=>setDrafts(current=>{const next={...current};delete next[path];return next})} className="underline">Ongedaan maken</button></div>:<CodeEditor key={path} path={path} line={line} value={value} onChange={content=>{if(pinManualBase())setDrafts(current=>({...current,[path]:content}))}} readOnly={busy}/>}</>:<div className="grid min-h-80 place-items-center rounded-xl border border-dashed p-6 text-center text-muted-foreground">Open een bestand of kies een knop onder Knoppen & onderdelen.</div>}</section></div>
      <section className="space-y-3 rounded-xl border p-4"><h2 className="font-black">AI-programmeur</h2><p className="text-sm text-muted-foreground">De AI krijgt het geopende bestand en je gewijzigde bestanden. Open aanvullende bestanden en bewerk ze in het concept om die context mee te geven. Voorstellen worden nooit automatisch gepubliceerd.</p><textarea aria-label="Codeopdracht aan AI" rows={3} value={aiPrompt} onChange={e=>setAiPrompt(e.target.value)} placeholder="Voeg een knop toe die… / Verander deze workflow zodat…" className="w-full rounded-xl border bg-background p-3"/><button disabled={busy||!path||!fileReady||!aiPrompt.trim()} onClick={()=>void action(askAi)} className="rounded-xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50">Codevoorstel maken</button>{aiReplyStale?<p role="alert" data-no-translate className="text-sm">{staleCodeProposal[locale]}</p>:aiReply&&<div className="space-y-3"><p className="whitespace-pre-wrap text-sm">{aiReply.answer}</p>{aiReply.changes.map(c=><details key={c.path} className="rounded border p-2"><summary>{c.content===null?'Verwijderen':'Wijzigen'}: {c.path}</summary><pre className="max-h-64 overflow-auto text-xs">{c.content??'Bestand verwijderen'}</pre></details>)}<button disabled={busy||!aiReply.changes.length} onClick={()=>void action(applyAi)} className="rounded border px-4 py-2">Voorstel in concept overnemen</button></div>}</section>
      {changes.length>0&&<section className="space-y-3 rounded-xl border border-amber-500/40 p-4"><h2 className="font-black">Wijzigingen controleren</h2>{changes.map(change=>{const diff=summarizeChanges(originals[change.path]||'',change.content||'');return <details key={change.path} className="rounded border p-3"><summary className="break-all font-mono text-xs">{change.content===null?'Verwijderen':files.some(f=>f.path===change.path)?'Wijzigen':'Toevoegen'} · {change.path}</summary><p className="mt-2 text-xs">Vanaf regel {diff.line}</p><pre className="max-h-60 overflow-auto text-xs text-red-400">{diff.removed.map(l=>'- '+l).join('\n')}</pre><pre className="max-h-60 overflow-auto text-xs text-green-400">{diff.added.map(l=>'+ '+l).join('\n')}</pre></details>})}<input aria-label="Beschrijving codewijziging" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Beschrijf wat je verandert" className="w-full rounded-xl border bg-background p-3"/><button disabled={busy||saveNeedsReview||title.trim().length<3||!connected} onClick={()=>void action(save)} className="rounded-xl bg-violet-600 px-5 py-3 font-black text-white disabled:opacity-50">Concept opslaan & tests starten</button>{!connected&&<p className="text-sm">Verbind GitHub onder Koppelingen om code op te slaan.</p>}</section>}
    </div>}
    {tab==='elements'&&<section className="space-y-4"><h2 className="text-xl font-black">Van knop naar programmering</h2><p className="text-sm text-muted-foreground">Selecteer een knop, invoerveld, formulier of functie. De editor opent het bijbehorende bestand en de regel.</p><div className="flex flex-wrap gap-2"><input aria-label="Pagina inspecteren" value={previewPath} onChange={e=>setPreviewPath(e.target.value)} className="min-w-0 flex-1 rounded-xl border bg-background p-3"/><button onClick={()=>{if(!previewPath.startsWith('/')||previewPath.startsWith('//')||previewPath.startsWith('/god-mode')){setMessage('Gebruik een intern app-pad, bijvoorbeeld /events.');return}setPreview(previewPath)}} className="rounded-xl border px-4 py-2">Pagina inspecteren</button><select aria-label="Schermbreedte" value={previewWidth} onChange={e=>setPreviewWidth(e.target.value)} className="rounded-xl border bg-background p-2"><option value="100%">Desktop</option><option value="390px">Mobiel</option><option value="768px">Tablet</option></select></div>{preview&&<div className="overflow-auto rounded-xl border bg-zinc-950 p-2"><p className="p-2 text-xs text-zinc-400">Selectiestand: klikken selecteert een onderdeel. De pagina toont je huidige gewone app-sessie; meld daar eerst aan als dat nodig is.</p><iframe title="App onderdelen selecteren" src={preview} onLoad={e=>inspectFrame(e.currentTarget)} className="mx-auto h-[55vh] max-w-full bg-white" style={{width:previewWidth}}/></div>}<input aria-label="Onderdeel zoeken" value={elementSearch} onChange={e=>setElementSearch(e.target.value)} placeholder="Zoek knoptekst, functienaam of bestand…" className="w-full rounded-xl border bg-background p-3"/><div className="max-h-[65vh] space-y-2 overflow-auto">{indexed.map((t,i)=><button key={`${t.file}:${t.line}:${i}`} disabled={!base} onClick={()=>void open(t.file,t.line)} className="block w-full rounded-xl border p-3 text-left hover:border-violet-500"><span className="text-xs font-bold text-violet-400">{t.kind}</span><p className="break-words text-sm">{t.label||t.handler}</p><p className="mt-1 break-all font-mono text-xs text-muted-foreground">{t.file}:{t.line} {t.handler}</p></button>)}</div></section>}
    {tab==='data'&&<GodDataEditor locale={locale}/>}
    {tab==='sql'&&<GodSqlEditor key={environment} environment={environment}/>}
    {tab==='roles'&&<GodModeEditor/>}
    {tab==='versions'&&<section className="space-y-4"><h2 className="text-xl font-black">{releasePanel.heading}</h2><p className="text-sm text-muted-foreground">{releasePanel.help}</p><button disabled={busy} onClick={()=>void action(loadHistory)} className="rounded-xl border px-4 py-2">{checksCopy.refresh}</button>
      {versionUnconfirmed&&<p role="status" className="rounded border border-amber-500/40 p-3 text-sm">{versionUnconfirmed==='restore'?restoreUnconfirmedCopy[locale]:publicationCopy[locale][0]}</p>}
      {historyState==='failed'&&<p role="status" className="rounded border border-amber-500/40 p-3 text-sm">{historyFailureCopy[locale]}</p>}
      {proposal&&<a href={proposal.url} target="_blank" rel="noreferrer" className="block text-violet-400 underline">{releasePanel.last(proposal.number)}</a>}
      {pulls.map(p=>{
        const result=pullChecks?.number===p.number&&pullChecks.sha===p.head.sha?pullChecks:null
        return <article key={p.number} className="space-y-3 rounded-xl border p-4">
          <a href={p.html_url} target="_blank" rel="noreferrer" className="font-bold underline">#{p.number} {p.title}</a>
          <p className="font-mono text-xs">{p.head.sha.slice(0,8)}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={()=>void action(()=>loadPullChecks(p))} className="rounded-xl border px-4 py-2">{checksCopy.check}</button>
            <button disabled={busy||!connected||!!versionUnconfirmed||historyState!=='ready'} onClick={()=>void action(()=>publishVersion(p))} className="rounded-xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50">{releasePanel.publish}</button>
          </div>
          {result&&<div role="status" className="space-y-2 text-sm">
            {result.state==='loading'?checksCopy.loading:result.state==='failed'?checksCopy.failed:
              result.state==='loaded'&&(result.runs.length?result.runs.map(r=><a key={r.id} href={r.html_url} target="_blank" rel="noreferrer" className="block rounded-xl border p-3">{r.name}: {r.conclusion||r.status} · {checksCopy.log}</a>):checksCopy.empty)}
          </div>}
        </article>
      })}
      <h3 className="pt-3 font-black">{releasePanel.history}</h3>{history.map(c=><article key={c.sha} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"><div><a href={c.html_url} target="_blank" rel="noreferrer" className="text-sm font-bold underline">{c.commit.message.split('\n')[0]}</a><p className="text-xs text-muted-foreground">{c.sha.slice(0,8)} · {new Date(c.commit.author.date).toLocaleString(releasePanel.dateLocale)}</p></div><button disabled={busy||!connected||!!versionUnconfirmed||historyState!=='ready'} onClick={()=>setRestore(c.sha)} className="rounded border px-3 py-2 text-xs">{releasePanel.restore}</button></article>)}{restore&&<div className="space-y-2 rounded-xl border border-amber-500 p-4"><p>{releasePanel.restoreHelp(restore.slice(0,8))}</p><button disabled={busy||!connected||!!versionUnconfirmed||historyState!=='ready'||!history.some(commit=>commit.sha===restore)} onClick={()=>void action(createRestoreProposal)} className="rounded bg-violet-600 px-4 py-2 text-white">{releasePanel.createRestore}</button><button onClick={()=>setRestore('')} className="ml-2 rounded border px-4 py-2">{releasePanel.cancel}</button></div>}</section>}
    {tab==='connections'&&<section className="space-y-5"><h2 className="text-xl font-black">{tabNames[locale].connections}</h2><p className="text-sm text-muted-foreground">{dbAccess.intro}</p><div className="space-y-3 rounded-xl border p-4"><h3 className="font-bold">GitHub</h3><p className="text-sm">{githubStatusCopy[locale].personal} · {githubChangePending?githubStatusCopy[locale].unknown:connected?githubStatusCopy[locale].linked:githubCredentialStored===false?githubStatusCopy[locale].unlinked:githubStatusCopy[locale].unknown}</p>{githubCredentialStored&&!connected&&<p role="status" className="text-sm text-amber-600 dark:text-amber-400">{githubCredentialDenied?rejectedGitHubKey[locale]:githubStatusCopy[locale].unverified}</p>}{(managedGitHubRead||managedGitHubSetup)&&<p role="status" className="text-sm">{managedGitHubCopy[locale][managedGitHubRead?'on':managedGitHubSetup==='configured'?'pending':managedGitHubSetup==='invalid'?'invalid':'absent']}</p>}{githubReadFailure&&<p role="status" className="text-sm">{managedGitHubCopy[locale][githubReadFailure]}</p>}<button type="button" disabled={githubChecking||busy} onClick={()=>{setMessage('');setGitHubChecking(true);setGitHubChecks(n=>n+1)}} className="rounded border px-3 py-2 text-sm">{managedGitHubCopy[locale].check}</button><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="block text-sm text-violet-400 underline">{githubStatusCopy[locale].setup}</a><input aria-label={translateGodUi('Persoonlijke GitHub-sleutel',locale)} type="password" autoComplete="off" value={credential} onChange={e=>setCredential(e.target.value)} placeholder={translateGodUi('Persoonlijke GitHub-sleutel',locale)} className="w-full rounded-xl border bg-background p-3"/><div className="flex gap-2"><button disabled={busy||githubChecking||githubChangePending||!credential} onClick={()=>void changeGithubConnection(false)} className="rounded-xl bg-violet-600 px-4 py-2 text-white">{githubStatusCopy[locale].link}</button><button disabled={busy||githubChecking||githubChangePending||!githubCredentialStored} onClick={()=>void changeGithubConnection(true)} className="rounded-xl border px-4 py-2">{githubStatusCopy[locale].unlink}</button></div></div>
      <ManagedDatabaseChecks key={environment} locale={locale} environment={environment}/>
      <details className="space-y-3 rounded-xl border p-4">
        <summary className="cursor-pointer font-bold">{dbAccess.heading}</summary>
        <p className="text-sm">{dbAccess.help}</p>
        <p className="text-sm" role="status" data-god-sql-token-status>{databaseChecking?databaseStatusCopy[locale].checking:databaseConnected===null?dbAccess.unknown:databaseConnected?dbAccess.linked:dbAccess.unlinked}</p>
        <button type="button" disabled={busy||databaseChecking} onClick={()=>{setMessage('');setDatabaseChecking(true);setDatabaseChecks(count=>count+1)}} className="rounded-xl border px-4 py-2">{databaseStatusCopy[locale].again}</button>
        <a href="https://supabase.com/dashboard/account/tokens" target="_blank" rel="noreferrer" className="block text-sm text-violet-400 underline">{dbAccess.link}</a>
        <label className="block text-sm">{dbAccess.token}<input type="password" autoComplete="off" value={databaseKey} onChange={e=>setDatabaseKey(e.target.value)} className="w-full rounded-xl border bg-background p-3"/></label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy||databaseChecking||databaseChangePending||!databaseKey} onClick={()=>void changeDatabaseConnection(false)} className="rounded-xl bg-violet-600 px-4 py-2 text-white">{dbAccess.connect}</button>
          <button type="button" disabled={busy||databaseChecking||databaseChangePending||databaseConnected!==true} onClick={()=>void changeDatabaseConnection(true)} className="rounded-xl border px-4 py-2">{dbAccess.disconnect}</button>
        </div>
      </details></section>}
    </>}
  </div>
}
