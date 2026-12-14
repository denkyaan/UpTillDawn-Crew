import test from 'node:test'
import assert from 'node:assert/strict'
import {eventSteps,phases} from '../lib/events/event-lifecycle-checklist.ts'
import {phaseTitles,pickLifecycle,stepLabels} from '../lib/events/event-lifecycle-copy.ts'
import {qrAttendanceCopy} from '../lib/qr-attendance-copy.ts'

const locales=['nl','en','fr','de']
const prepareArtist=['artistShortlist','artistAvailability','artistOffer','artistContract','artistRider','artistTransport','artistBackstage','artistRunningOrder']
const expectedBooking=['Boeking bevestigen en artiestencontract controleren','Confirm the booking and review the artist contract','Confirmer la réservation et vérifier le contrat','Buchung bestätigen und Künstlervertrag prüfen']
const expectedRemote=['Aanvraag op afstand','Remote request','Demande à distance','Anfrage aus der Ferne']
const expectedReason=['Reden','Reason','Motif','Grund']

test('all event lifecycle phases and steps have scoped, nonempty copy in every locale',()=>{
 assert.deepEqual(Object.keys(phaseTitles).sort(),[...phases].sort())
 assert.deepEqual(Object.keys(stepLabels).sort(),Object.keys(eventSteps).sort())
 assert.deepEqual(Object.keys(eventSteps).filter(step=>eventSteps[step].phase==='artists'),prepareArtist)
 for(const words of [...Object.values(phaseTitles),...Object.values(stepLabels)]){
  assert.equal(words.length,locales.length)
  for(const locale of locales)assert.ok(pickLifecycle(words,locale).trim())
 }
 for(const [index,locale] of locales.entries()){
  assert.equal(pickLifecycle(stepLabels.artistContract,locale),expectedBooking[index])
  assert.notEqual(pickLifecycle(stepLabels.artistContract,locale),pickLifecycle(stepLabels.artistSettlement,locale))
 }
})

test('QR copy identifies remote and early requests and preserves four distinct recovery messages',()=>{
 assert.deepEqual(Object.keys(qrAttendanceCopy).sort(),[...locales].sort())
 for(const [index,locale] of locales.entries()){
  const copy=qrAttendanceCopy[locale]
  assert.deepEqual(Object.keys(copy).sort(),Object.keys(qrAttendanceCopy.nl).sort())
  assert.ok(Object.values(copy).every(x=>x.trim()))
  assert.equal(copy.remote,expectedRemote[index])
  assert.equal(copy.reason,expectedReason[index])
  assert.match(copy.early,/\b10\b/)
  assert.match(copy.nextOutside,/\b60\b/)
  assert.equal(new Set([copy.retry,copy.unavailable,copy.uncertain,copy.unresolved]).size,4)
  assert.notEqual(copy.pendingStart,copy.pendingStop)
 }
})
