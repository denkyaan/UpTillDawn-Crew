import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(/^@\/lib\/ui-translat[a-z-]+$/.test(specifier))
  return nextResolve(new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href,context)
 return nextResolve(specifier,context)
}})
let runtime,system
try{
 const translations=await import('../lib/ui-translation-runtime.ts')
 runtime=translations.translateRuntimeUi
 system=translations.translateSystemMessage
}finally{hook.deregister()}

const locales=['nl','fr','en','de']
test('operational sale labels preserve cash versus card independently of capitalisation',()=>{
 const translated={
  fr:['2 × Cola vendu · espèces · € 5,00','2 × Cola vendu · carte · € 5,00'],
  en:['2 × Cola sold · cash · € 5,00','2 × Cola sold · card · € 5,00'],
  de:['2 × Cola verkauft · bar · € 5,00','2 × Cola verkauft · Karte · € 5,00'],
 }
 for(const locale of locales)for(const [kind,index] of [['cash',0],['kaart',1]]){
  for(const payment of [kind,kind.toUpperCase()]){
   const input='2 × Cola verkocht · '+payment+' · € 5,00'
   assert.equal(runtime(input,locale),locale==='nl'?input:translated[locale][index])
  }
 }
})
test('system birthday messages substitute the exact display name literally in all locales',()=>{
 for(const locale of locales){
  const concrete=system('plain fallback','upt-birthday:v2:1:A$&B',locale)
  assert.ok(concrete.includes('A$&B'),concrete)
  assert.ok(!concrete.includes('{name}'))
  assert.equal(system('plain fallback','upt-birthday:v2:99:Not used',locale),'plain fallback')
  assert.equal(system('plain fallback',undefined,locale),'plain fallback')
 }
})

test('dynamic registration, attendance and stock labels translate without altering the fixture values',()=>{
 const rows=[
  ['Artiest - Fixture DJ, is aangekomen.','Artiste - Fixture DJ, est arrivé.','Artist - Fixture DJ, has arrived.','Künstler - Fixture DJ, ist angekommen.'],
  ['2 van 7 spots binnen · 5 resterend','2 sur 7 places entrées · 5 restantes','2 of 7 spots inside · 5 remaining','2 von 7 Plätzen drin · 5 verbleibend'],
  ['Import klaar · 1 nieuw · 2 bestaand · 3 aangevuld','Import terminé · 1 nouveau(x) · 2 existant(s) · 3 complété(s)','Import complete · 1 new · 2 existing · 3 supplemented','Import abgeschlossen · 1 neu · 2 vorhanden · 3 ergänzt'],
  ['1 inklokverzoek · 2 uitklokverzoeken','1 demande(s) d’entrée · 2 demande(s) de sortie','1 clock-in request(s) · 2 clock-out request(s)','1 Einstempel-Anfrage(n) · 2 Ausstempel-Anfrage(n)'],
  ['Fixture voorraad · 9 stuk(s) · Fixture note','Fixture voorraad · 9 pièce(s) · Fixture note','Fixture voorraad · 9 item(s) · Fixture note','Fixture voorraad · 9 Stück · Fixture note'],
  ['Actieve bezetting op Fixture: 2/5.','Effectif actif à Fixture : 2/5.','Active staffing at Fixture: 2/5.','Aktive Besetzung bei Fixture: 2/5.'],
  ['Fixture is afgerond. Het automatische eventrapport staat klaar.','Fixture est terminé. Le rapport automatique de l’événement est prêt.','Fixture is complete. The automatic event report is ready.','Fixture ist abgeschlossen. Der automatische Eventbericht ist fertig.'],
 ]
 for(const [input,...tail] of rows){
  for(const [index,locale] of locales.entries())assert.equal(runtime(input,locale),index?tail[index-1]:input)
 }
})

test('approvals and assistance alerts keep names and translate recognised request states',()=>{
 const titles=[
  ['ACCOUNT GOEDKEUREN','APPROUVER LE COMPTE','APPROVE ACCOUNT','KONTO GENEHMIGEN'],
  ['INKLOKKEN','POINTAGE D’ENTRÉE','CLOCK IN','EINSTEMPELN'],
  ['UITKLOKKEN','POINTAGE DE SORTIE','CLOCK OUT','AUSSTEMPELN'],
  ['INKLOKKEN ONTBREEKT','POINTAGE D’ENTRÉE MANQUANT','CLOCK-IN MISSING','EINSTEMPELN FEHLT'],
  ['HELP','AIDE','HELP','HILFE'],
 ]
 for(const words of titles)for(const [i,locale] of locales.entries()){
  assert.equal(runtime(words[0]+' · Fixture Name',locale),words[i]+' · Fixture Name')
 }
 const states=[
  ['pending','Aanvraag: in afwachting','Demande: en attente','Request: pending','Anfrage: offen'],
  ['APPROVED','Aanvraag: goedgekeurd','Demande: approuvée','Request: approved','Anfrage: genehmigt'],
  ['rejected','Aanvraag: afgewezen','Demande: refusée','Request: rejected','Anfrage: abgelehnt'],
  ['canceled','Aanvraag: geannuleerd','Demande: annulée','Request: cancelled','Anfrage: storniert'],
 ]
 for(const [input,...answers] of states)for(const [i,locale] of locales.entries())assert.equal(runtime('Aanvraag: '+input,locale),answers[i])
})

test('chat notification templates translate known channels and preserve custom channel names',()=>{
 const rows=[
  ['Fixture Name heeft je vermeld in Algemene chat','Fixture Name vous a mentionné dans Chat général','Fixture Name mentioned you in General chat','Fixture Name hat dich in Allgemeiner Chat erwähnt'],
  ['Fixture Name heeft op je bericht geantwoord','Fixture Name a répondu à votre message','Fixture Name replied to your message','Fixture Name hat auf deine Nachricht geantwortet'],
  ['Nieuw privébericht van Fixture Name','Nouveau message privé de Fixture Name','New private message from Fixture Name','Neue private Nachricht von Fixture Name'],
  ['Nieuw bericht in Fixture Channel','Nouveau message dans Fixture Channel','New message in Fixture Channel','Neue Nachricht in Fixture Channel'],
 ]
 for(const [input,...tail] of rows){
  for(const [i,locale] of locales.entries())assert.equal(runtime(input,locale),i?tail[i-1]:input)
 }
})

test('shift reminders localize time windows while keeping the venue and QR follow-up',()=>{
 const windows=[
  ['24 uur','24 heures','24 hours','24 Stunden'],
  ['2 uur','2 heures','2 hours','2 Stunden'],
  ['15 minuten','15 minutes','15 minutes','15 Minuten'],
 ]
 for(const words of windows)for(const [i,locale] of locales.entries())for(const qr of [false,true]){
  const original='Fixture Event · Fixture Post start binnen '+words[0]+(qr?'. Gebruik de QR-flow bij aankomst.':'')
  const result=runtime(original,locale)
  assert.ok(result.includes('Fixture Event · Fixture Post'),result)
  assert.ok(result.includes(words[i]),result)
  assert.equal(result.includes('QR'),qr)
  if(!i)assert.equal(result,original)
 }
})
