import test from 'node:test'
import assert from 'node:assert/strict'
import {eventArchiveCopy,eventArchiveError,eventArchiveStatus} from '../lib/events/event-archive-copy.ts'

test('archive and restore copy uses the requested language and preserves known rejection reasons',()=>{
 const expected={
  nl:['Archiveren','Herstellen','Status vernieuwen','Sluit eerst alle actieve werkuren.','Afgesloten','Onbekend'],
  fr:['Archiver','Restaurer','Actualiser le statut','Clôturez d’abord toutes les heures de travail en cours.','Clôturé','Inconnu'],
  en:['Archive','Restore','Refresh status','End all active work sessions first.','Closed','Unknown'],
  de:['Archivieren','Wiederherstellen','Status aktualisieren','Beende zuerst alle laufenden Arbeitssitzungen.','Abgeschlossen','Unbekannt'],
 }
 for(const [locale,labels] of Object.entries(expected)){
  const copy=eventArchiveCopy(locale)
  assert.deepEqual([copy('archive'),copy('restore'),copy('refresh'),eventArchiveError(locale,'archive','Sluit eerst alle actieve werkuren.'),eventArchiveStatus(locale,'closed'),eventArchiveStatus(locale,null)],labels)
  assert.equal(eventArchiveStatus(locale,'archived'),copy('archived'))
  assert.equal(eventArchiveStatus(locale,'historic_status'),'historic_status')
  assert.equal(eventArchiveError(locale,'archive','Hidden provider diagnostic'),copy('archiveRejected'))
  assert.equal(eventArchiveError(locale,'restore','Hidden provider diagnostic'),copy('restoreRejected'))
 }
})

test('forced archive explains the mandatory reason and active-work prerequisite in every language',()=>{
 const hints={
  nl:'Geforceerd archiveren vereist een reden. Actieve werkuren moeten eerst gestopt zijn.',
  fr:'Indiquez un motif pour forcer l’archivage. Clôturez d’abord les heures de travail en cours.',
  en:'Forced archiving requires a reason. End active work sessions first.',
  de:'Für die erzwungene Archivierung ist ein Grund nötig. Beende zuerst laufende Arbeitssitzungen.',
 }
 for(const [locale,hint] of Object.entries(hints)){
  const copy=eventArchiveCopy(locale)
  assert.equal(copy('forceHint'),hint)
  assert.ok(copy('forceReason').trim())
 }
})
