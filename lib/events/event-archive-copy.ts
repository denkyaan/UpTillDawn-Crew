import {pickLifecycle,type LifecycleLocale} from './event-lifecycle-copy.ts'

type Phrase=readonly [string,string,string,string]
const copy={
 archive:['Archiveren','Archive','Archiver','Archivieren'],
 restore:['Herstellen','Restore','Restaurer','Wiederherstellen'],
 archiving:['Archiveren…','Archiving…','Archivage…','Wird archiviert…'],
 restoring:['Herstellen…','Restoring…','Restauration…','Wird wiederhergestellt…'],
 archiveTitle:['Evenement archiveren?','Archive event?','Archiver l’événement ?','Veranstaltung archivieren?'],
 restoreTitle:['Evenement herstellen?','Restore event?','Restaurer l’événement ?','Veranstaltung wiederherstellen?'],
 archiveHint:['Historische gegevens blijven bewaard en het evenement verdwijnt uit actieve overzichten.','Historical records are kept and the event is removed from active views.','Les données historiques sont conservées et l’événement disparaît des vues actives.','Historische Daten bleiben erhalten; die Veranstaltung verschwindet aus aktiven Übersichten.'],
 restoreHint:['Het evenement krijgt de status van vóór het archiveren en verschijnt opnieuw in de relevante overzichten.','The event returns to its pre-archive status and reappears in the relevant views.','L’événement retrouve son statut précédent et réapparaît dans les vues concernées.','Die Veranstaltung erhält ihren vorherigen Status und erscheint wieder in den entsprechenden Übersichten.'],
 notClosed:['Dit evenement is nog niet afgesloten.','This event is not closed yet.','Cet événement n’est pas encore clôturé.','Diese Veranstaltung ist noch nicht abgeschlossen.'],
 forceHint:['Geforceerd archiveren vereist een reden. Actieve werkuren moeten eerst gestopt zijn.','Forced archiving requires a reason. End active work sessions first.','Indiquez un motif pour forcer l’archivage. Clôturez d’abord les heures de travail en cours.','Für die erzwungene Archivierung ist ein Grund nötig. Beende zuerst laufende Arbeitssitzungen.'],
 forceReason:['Reden voor geforceerd archiveren','Reason for forced archiving','Motif de l’archivage forcé','Grund für erzwungene Archivierung'],
 restoreNote:['Notitie bij herstel (optioneel)','Restore note (optional)','Note de restauration (facultative)','Hinweis zur Wiederherstellung (optional)'],
 cancel:['Annuleren','Cancel','Annuler','Abbrechen'],
 refresh:['Status vernieuwen','Refresh status','Actualiser le statut','Status aktualisieren'],
 unconfirmed:['De opslag kon niet worden bevestigd. Controleer het evenementenoverzicht voordat je opnieuw opslaat.','Saving was not confirmed. Check the event list before trying again.','L’enregistrement n’est pas confirmé. Vérifiez la liste des événements avant de réessayer.','Das Speichern ist nicht bestätigt. Prüfe die Veranstaltungsliste, bevor du es erneut versuchst.'],
 archiveRejected:['Het evenement kon niet worden gearchiveerd.','The event could not be archived.','L’événement n’a pas pu être archivé.','Die Veranstaltung konnte nicht archiviert werden.'],
 restoreRejected:['Het evenement kon niet worden hersteld.','The event could not be restored.','L’événement n’a pas pu être restauré.','Die Veranstaltung konnte nicht wiederhergestellt werden.'],
 tag:['Archief','Archive','Archives','Archiv'],
 title:['Evenementenarchief','Event archive','Archives des événements','Veranstaltungsarchiv'],
 intro:['Historische evenementen blijven leesbaar en kunnen door een admin worden hersteld.','Historical events are still available to view. An admin can restore them.','Les événements historiques restent consultables. Un administrateur peut les restaurer.','Historische Veranstaltungen bleiben einsehbar. Admins können sie wiederherstellen.'],
 archived:['Gearchiveerd','Archived','Archivé','Archiviert'],
 search:['Zoek op naam, locatie of datum…','Search by name, location or date…','Rechercher par nom, lieu ou date…','Nach Name, Ort oder Datum suchen…'],
 empty:['Geen gearchiveerde evenementen gevonden.','No archived events found.','Aucun événement archivé trouvé.','Keine archivierten Veranstaltungen gefunden.'],
 archivedAt:['Gearchiveerd op','Archived on','Archivé le','Archiviert am'],
 by:['Door','By','Par','Von'],
 previous:['Vorige status','Previous status','Statut précédent','Vorheriger Status'],
 reason:['Reden','Reason','Motif','Grund'],
 unknown:['Onbekend','Unknown','Inconnu','Unbekannt'],
 history:['Historische gegevens bekijken','View historical records','Consulter les données historiques','Historische Daten ansehen'],
} as const satisfies Record<string,Phrase>
export function eventArchiveCopy(locale:LifecycleLocale){
 return <K extends keyof typeof copy>(key:K)=>pickLifecycle(copy[key],locale)
}

const refusals=new Map<string,Phrase>([
 ['Alleen admin kan een evenement archiveren.',['Alleen een admin kan dit evenement archiveren.','Only an admin can archive this event.','Seul un administrateur peut archiver cet événement.','Nur Admins können diese Veranstaltung archivieren.']],
 ['Alleen admin kan een evenement geforceerd archiveren.',['Alleen een admin kan archivering forceren.','Only an admin can force archiving.','Seul un administrateur peut forcer l’archivage.','Nur Admins können die Archivierung erzwingen.']],
 ['Alleen admin kan een gearchiveerd evenement herstellen.',['Alleen een admin kan dit evenement herstellen.','Only an admin can restore this event.','Seul un administrateur peut restaurer cet événement.','Nur Admins können diese Veranstaltung wiederherstellen.']],
 ['Evenement niet gevonden.',['Evenement niet gevonden.','Event not found.','Événement introuvable.','Veranstaltung nicht gefunden.']],
 ['Sluit het evenement eerst af voordat je het archiveert.',['Sluit het evenement eerst af voordat je het archiveert.','Close the event before archiving it.','Clôturez l’événement avant de l’archiver.','Schließe die Veranstaltung vor der Archivierung ab.']],
 ['Sluit eerst alle actieve werkuren.',['Sluit eerst alle actieve werkuren.','End all active work sessions first.','Clôturez d’abord toutes les heures de travail en cours.','Beende zuerst alle laufenden Arbeitssitzungen.']],
 ['Geef een reden van minstens 5 tekens voor geforceerd archiveren.',['Geef een reden van minstens 5 tekens voor geforceerd archiveren.','Enter at least 5 characters as the reason for forced archiving.','Saisissez un motif d’au moins 5 caractères pour forcer l’archivage.','Gib für die erzwungene Archivierung einen Grund mit mindestens 5 Zeichen an.']],
 ['Dit evenement is niet gearchiveerd.',['Dit evenement is niet gearchiveerd.','This event is not archived.','Cet événement n’est pas archivé.','Diese Veranstaltung ist nicht archiviert.']],
])
export function eventArchiveError(locale:LifecycleLocale,operation:'archive'|'restore',error:string){
 const reason=refusals.get(error)
 return reason?pickLifecycle(reason,locale):eventArchiveCopy(locale)(operation==='archive'?'archiveRejected':'restoreRejected')
}

const statuses=new Map<string,Phrase>([
 ['draft',['Concept','Draft','Brouillon','Entwurf']],
 ['published',['Gepubliceerd','Published','Publié','Veröffentlicht']],
 ['scheduled',['Gepland','Scheduled','Planifié','Geplant']],
 ['confirmed',['Bevestigd','Confirmed','Confirmé','Bestätigt']],
 ['active',['Lopend','In progress','En cours','Laufend']],
 ['closed',['Afgesloten','Closed','Clôturé','Abgeschlossen']],
 ['completed',['Voltooid','Completed','Terminé','Beendet']],
 ['cancelled',['Geannuleerd','Cancelled','Annulé','Abgesagt']],
 ['archived',copy.archived],
])
export function eventArchiveStatus(locale:LifecycleLocale,status:string|null){
 const known=status===null?undefined:statuses.get(status)
 return known?pickLifecycle(known,locale):status||eventArchiveCopy(locale)('unknown')
}
