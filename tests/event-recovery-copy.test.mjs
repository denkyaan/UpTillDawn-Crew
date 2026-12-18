import test from 'node:test'
import assert from 'node:assert/strict'
import {SUPPORTED_UI_LOCALES} from '../lib/locale-preferences.ts'
import {briefingAttachmentListCopy,briefingScopeCopy} from '../lib/events/briefing-scope-copy.ts'
import {incidentDossierCopy} from '../lib/events/incident-dossier-copy.ts'
import {unavailableDocumentEvent} from '../lib/administration/document-event-scope-copy.ts'
import {workQueueAvailability} from '../lib/administration/operational-work-queue-availability.ts'
import {promotionRestrictionRecovery} from '../lib/promotion-recovery-copy.ts'
import {staffCashReturn} from '../components/crew/staff-cash-return-copy.ts'

const anchors={
 nl:{retry:'Opnieuw proberen',scope:/geen ander evenement/i,same:/dezelfde pagina/i,files:/blijven beschikbaar/i,other:/ander evenement/i,chosen:/gekozen oudere melding/i,refund:/boekt geen terugbetaling/i,verification:/voordat je een taak start/i,unavailable:/tijdelijk niet beschikbaar/i,denied:/geen toegang/i},
 fr:{retry:'Réessayer',scope:/aucun autre événement/i,same:/la même page/i,files:/restent disponibles/i,other:/un autre événement/i,chosen:/plus ancien sélectionné/i,refund:/aucun remboursement/i,verification:/avant de démarrer une tâche/i,unavailable:/temporairement indisponibles/i,denied:/n’avez pas accès/i},
 en:{retry:'Try again',scope:/no other event/i,same:/the same page/i,files:/still available/i,other:/other events/i,chosen:/selected older report/i,refund:/does not book a refund/i,verification:/before starting a task/i,unavailable:/temporarily unavailable/i,denied:/do not have access/i},
 de:{retry:'Erneut versuchen',scope:/keine andere Veranstaltung/i,same:/derselben Seite/i,files:/bleiben verfügbar/i,other:/anderer Veranstaltungen/i,chosen:/ältere Meldung/i,refund:/bucht keine Erstattung/i,verification:/bevor du eine Aufgabe startest/i,unavailable:/vorübergehend nicht verfügbar/i,denied:/keinen Zugriff/i},
}

for(const locale of SUPPORTED_UI_LOCALES)test('event recovery instructions preserve action and scope: '+locale,()=>{
 const a=anchors[locale]
 const briefing=briefingScopeCopy[locale]
 assert.match(briefing.notAvailable,a.scope)
 assert.match(briefing.notVerified,a.same)
 assert.equal(briefing.retry,a.retry)
 assert.match(briefingAttachmentListCopy[locale],a.files)
 const incident=incidentDossierCopy[locale]
 assert.match(incident.unavailable,a.other)
 assert.equal(incident.retry,a.retry)
 assert.match(incident.capped,/\b100\b/)
 assert.match(incident.cappedWithSelection,a.chosen)
 assert.match(unavailableDocumentEvent[locale],/ander|autre|another/i)
 const queue=workQueueAvailability[locale]
 assert.match(queue.temporary,a.unavailable)
 assert.match(queue.denied,a.denied)
 assert.equal(queue.retry,a.retry)
 assert.match(promotionRestrictionRecovery[locale].verification,a.verification)
 assert.equal(promotionRestrictionRecovery[locale].retry,a.retry)
 assert.match(staffCashReturn[locale][1],a.refund)
})
