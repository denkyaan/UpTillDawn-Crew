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

test('dynamic password rules preserve the minimum and use natural word order in all four languages',()=>{
 const rows=[
  [
   'Wachtwoord moet minstens 14 tekens, een kleine letter, een hoofdletter bevatten.',
   'Le mot de passe doit contenir au moins 14 caractères, une lettre minuscule, une lettre majuscule.',
   'Password must contain at least 14 characters, a lowercase letter, an uppercase letter.',
   'Das Passwort muss mindestens 14 Zeichen, einen Kleinbuchstaben, einen Großbuchstaben enthalten.',
  ],
  [
   'Wachtwoord moet een hoofdletter bevatten.',
   'Le mot de passe doit contenir une lettre majuscule.',
   'Password must contain an uppercase letter.',
   'Das Passwort muss einen Großbuchstaben enthalten.',
  ],
 ]
 for(const variants of rows)for(const [i,locale] of locales.entries())assert.equal(runtime(variants[0],locale),variants[i])
})

test('localized review notifications preserve submitted fixture names and follow-up details',()=>{
 const rows=[
  ['Nieuw account wacht op goedkeuring: Fixture Élodie.','Un nouveau compte attend une approbation : Fixture Élodie.','A new account is awaiting approval: Fixture Élodie.','Ein neues Konto wartet auf Genehmigung: Fixture Élodie.'],
  ['Driver is aangekomen op het evenement met artiest - Fixture DJ. Stel een backstage werkplek in.','Le chauffeur est arrivé à l’événement avec l’artiste - Fixture DJ. Configurez un poste backstage.','The driver arrived at the event with artist - Fixture DJ. Configure a backstage workplace.','Der Fahrer ist mit dem Künstler - Fixture DJ - am Event angekommen. Richte einen Backstage-Arbeitsplatz ein.'],
  ['Driver is aangekomen op het evenement met artiest - Fixture DJ. Er is geen backstage manager toegewezen.','Le chauffeur est arrivé à l’événement avec l’artiste - Fixture DJ. Aucun responsable backstage n’est assigné.','The driver arrived at the event with artist - Fixture DJ. No backstage manager is assigned.','Der Fahrer ist mit dem Künstler - Fixture DJ - am Event angekommen. Es ist kein Backstage-Manager zugewiesen.'],
 ]
 for(const variants of rows)for(const [i,locale] of locales.entries())assert.equal(runtime(variants[0],locale),variants[i])
})

test('driver departure notices keep fixture details and distinguish pickup from drop-off',()=>{
 const actions=[
  ['Ophalen','Prise en charge','Pickup','Abholung'],
  ['Afzetten','Dépose','Drop-off','Absetzen'],
 ]
 const travel=['rit ±27 min · 15 min vertrekmarge.','trajet ±27 min · marge de départ 15 min.','drive ±27 min · 15 min departure margin.','Fahrt ±27 Min. · 15 Min. Abfahrtsreserve.']
 for(const names of actions)for(const [i,locale] of locales.entries()){
  const body=(action,tail)=>'Fixture Event · '+action+': Fixture DJ · 000-00-00 · Fixture Venue · '+tail
  assert.equal(runtime(body(names[0],travel[0]),locale),body(names[i],travel[i]))
 }
})

test('personalized birthday and compound Error AI notices stay localized without modifying fixture names',()=>{
 const rows=[
  [
   'Van harte gefeliciteerd met je verjaardag, Fixture Élodie!🥳 Laat het een fantastische dag zijn en maak er het beste van! 🎉🎉',
   'Joyeux anniversaire, Fixture Élodie ! 🥳 Passe une journée fantastique et profite-en au maximum ! 🎉🎉',
   'Happy birthday, Fixture Élodie! 🥳 Have a fantastic day and make the most of it! 🎉🎉',
   'Herzlichen Glückwunsch zum Geburtstag, Fixture Élodie! 🥳 Hab einen fantastischen Tag und mach das Beste daraus! 🎉🎉',
  ],
  [
   'Fixture · AI-foutanalyse klaar · Probeer het opnieuw.',
   'Fixture · Analyse d’erreur IA terminée · Réessayez.',
   'Fixture · AI error analysis complete · Please try again.',
   'Fixture · KI-Fehleranalyse abgeschlossen · Bitte versuche es erneut.',
  ],
 ]
 for(const variants of rows)for(const [i,locale] of locales.entries())assert.equal(runtime(variants[0],locale),variants[i])
})

test('admin access notices translate unavailable device details and preserve the fixture account and block length',()=>{
 const rows=[
  '3 mislukte admin-loginpogingen. Account: fixture@example.invalid. IP: 192.0.2.10. Locatie (benadering): onbekend. Apparaat/browser: onbekend. Login gedurende 15 minuten geblokkeerd.',
  '3 tentatives de connexion administrateur ont échoué. Compte : fixture@example.invalid. IP : 192.0.2.10. Localisation (approximative) : inconnu. Appareil/navigateur : inconnu. Connexion bloquée pendant 15 minutes.',
  '3 admin login attempts failed. Account: fixture@example.invalid. IP: 192.0.2.10. Location (approximate): unknown. Device/browser: unknown. Login blocked for 15 minutes.',
  '3 Admin-Anmeldeversuche sind fehlgeschlagen. Konto: fixture@example.invalid. IP: 192.0.2.10. Standort (ungefähr): unbekannt. Gerät/Browser: unbekannt. Anmeldung für 15 Minuten gesperrt.',
 ]
 for(const [i,locale] of locales.entries())assert.equal(runtime(rows[0],locale),rows[i])
})

test('counted localized notices keep the prefix unchanged and do not translate an unknown label',()=>{
 for(const [i,locale] of locales.entries()){
  assert.equal(runtime('7 Meldingen',locale),'7 '+['Meldingen','Notifications','Notifications','Benachrichtigungen'][i])
  assert.equal(runtime('7 Zeta fixture marker',locale),'7 Zeta fixture marker')
 }
})

test('compound French and English controls preserve separators, padding and a custom event label',()=>{
 assert.equal(runtime('  Oui · No → Fixture Élodie  ','fr'),'  Oui · Non → Fixture Élodie  ')
 assert.equal(runtime('  Oui · No → Fixture Élodie  ','en'),'  Yes · No → Fixture Élodie  ')
 assert.equal(runtime('Nee — Fixture Élodie: Ja','en'),'No — Fixture Élodie: Yes')
 assert.equal(runtime('Fixture Élodie — Fixture DJ: Fixture Stage','fr'),'Fixture Élodie — Fixture DJ: Fixture Stage')
})

test('a compound shift action translates the label without altering the attached name',()=>{
 const labels=['SHIFT BEVESTIGEN','CONFIRMER LE SERVICE','CONFIRM SHIFT','SCHICHT BESTÄTIGEN']
 for(const [index,locale] of locales.entries())
  assert.equal(runtime(labels[0]+' · Fixture Élodie',locale),labels[index]+' · Fixture Élodie')
})

test('switching languages preserves singular and plural start-time labels',()=>{
 const labels=[
  ['Startuur','Heure de début','Start time','Startzeit'],
  ['starturen','heures de début','start times','Startzeiten'],
 ]
 for(const row of labels)for(const source of row)for(const [i,locale] of locales.entries()){
  const translated=runtime(source,locale)
  // German capitalizes nouns, so its plural label cannot retain source casing.
  const expected=source==='Startzeiten'&&locale!=='de'
   ?row[i][0].toUpperCase()+row[i].slice(1) : row[i]
  assert.equal(translated,expected,source+' → '+locale)
 }
})

test('unrecognised labels retain their text, including inside composite UI copy',()=>{
 for(const literal of ['constructor','toString','__proto__','hasOwnProperty','Fixture custom label']){
  for(const locale of locales){
   assert.equal(runtime(literal,locale),literal)
   assert.equal(runtime('Fixture label · '+literal,locale),'Fixture label · '+literal)
  }
 }
})
