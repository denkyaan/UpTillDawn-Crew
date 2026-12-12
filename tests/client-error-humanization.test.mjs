import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8')

test('client mutation surfaces humanize backend errors instead of rendering raw messages',async()=>{
 const files=[
  'components/crew/qr-shift-request.tsx',
  'components/crew/guestlist-entrance-client.tsx',
  'components/crew/sales-register-client.tsx',
 ]
 for(const file of files){
  const source=await read(file)
  assert.match(source,/humanizeAppError/)
  assert.doesNotMatch(source,/set(?:Error|Message)\(\s*(?:response\.)?error\.message\s*\)/)
 }
})

test('error humanizer blocks technical HTTP database and RPC details',async()=>{
 const source=await read('lib/client-error-message.ts')
 assert.match(source,/HTTP\\s\*\\d\{3\}/)
 assert.match(source,/PGRST/)
 assert.match(source,/SQLSTATE/)
 assert.match(source,/rest\\\/v1/)
 assert.match(source,/rpc\\\//)
 assert.match(source,/Deze actie is pas beschikbaar vanaf de start van het evenement\./)
 assert.match(source,/Er ging iets mis\. Probeer opnieuw\./)
})

test('human-facing error fallbacks are covered by the four-language runtime translator',async()=>{
 const source=await read('lib/client-error-message.ts')
 for(const message of [
  'Deze actie is pas beschikbaar vanaf de start van het evenement.',
  'Deze actie is niet meer beschikbaar omdat het evenement is afgelopen.',
  'Je hebt geen toegang tot deze actie.',
  'Je sessie is verlopen. Meld je opnieuw aan.',
  'Je bent momenteel offline. Controleer je internetverbinding en probeer opnieuw.',
  'De server reageert momenteel niet. Probeer over enkele ogenblikken opnieuw.',
  'Er ging iets mis. Probeer opnieuw. Blijft dit gebeuren, meld de fout via de app.',
 ])assert.ok(source.includes(message))
 assert.match(source,/translateRuntimeUi\(message,locale\)/)
})

test('actual client error routing classifies failures and preserves safe guidance in every language',async()=>{
 const {registerHooks}=await import('node:module')
 const hook=registerHooks({resolve(specifier,context,nextResolve){
  if(/^@\/lib\/[a-z0-9/-]+$/.test(specifier))
   return nextResolve(new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href,context)
  return nextResolve(specifier,context)
 }})
 let humanizeAppError,isTechnicalErrorText
 try{({humanizeAppError,isTechnicalErrorText}=await import('../lib/client-error-message.ts'))}
 finally{hook.deregister()}
 const cases=[
  [new TypeError('Failed to fetch'),[
   'Je bent momenteel offline. Controleer je internetverbinding en probeer opnieuw.',
   'Tu es hors ligne. Vérifie ta connexion Internet et réessaie.',
   'You are offline. Check your internet connection and try again.',
   'Du bist offline. Prüfe deine Internetverbindung und versuche es erneut.',
  ]],
  ['HTTP 503: service unavailable',[
   'De server reageert momenteel niet. Probeer over enkele ogenblikken opnieuw.',
   'Le serveur ne répond pas. Réessaie dans quelques instants.',
   'The server is not responding. Try again in a moment.',
   'Der Server antwortet nicht. Versuche es gleich noch einmal.',
  ]],
  ['version mismatch',[
   'De gegevens zijn intussen gewijzigd. Vernieuw de pagina en probeer opnieuw.',
   'Les données ont changé. Actualise la page et réessaie.',
   'The data has changed. Refresh the page and try again.',
   'Die Daten wurden geändert. Lade die Seite neu und versuche es erneut.',
  ]],
 ]
 for(const [input,texts] of cases){
  for(const [i,language] of ['nl','fr','en','de'].entries())
   assert.equal(humanizeAppError(input,language),texts[i],String(input)+' '+language)
 }
 const nl=input=>humanizeAppError(input,'nl')
 const additional=[
  ['event not started','Deze actie is pas beschikbaar vanaf de start van het evenement.'],
  ['event closed','Deze actie is niet meer beschikbaar omdat het evenement is afgelopen.'],
  ['permission denied','Je hebt geen toegang tot deze actie.'],
  ['Aanmelden vereist.','Aanmelden vereist.'],
  ['Geen toegang.','Geen toegang.'],
  [{message:'JWT session expired'},'Je sessie is verlopen. Meld je opnieuw aan.'],
  ['duplicate row','Deze actie is al uitgevoerd. Vernieuw de pagina om de actuele status te bekijken.'],
  ['22023 invalid input','De ingevoerde gegevens zijn niet geldig. Controleer de gemarkeerde velden en probeer opnieuw.'],
  ['workplace inactive','Deze actie kan nu niet worden uitgevoerd. Controleer of je evenement, werkplek of shift actief is.'],
  ['SQLSTATE P0001 (private fixture)','Er ging iets mis. Probeer opnieuw. Blijft dit gebeuren, meld de fout via de app.'],
 ]
 for(const [input,native] of additional){
  assert.equal(nl(input),native)
  const translated=['fr','en','de'].map(locale=>humanizeAppError(input,locale))
  assert.equal(new Set([native,...translated]).size,4)
  assert.ok(translated.every(text=>!text.includes('private fixture')))
 }
 assert.equal(nl(undefined),nl('SQLSTATE P0001 (private fixture)'))
 assert.equal(nl('Kies eerst een bestaand evenement.'),'Kies eerst een bestaand evenement.')
 assert.equal(nl({message:42}),nl(undefined))
 assert.equal(isTechnicalErrorText('HTTP 503'),true)
 assert.equal(isTechnicalErrorText('PGRST116'),true)
 assert.equal(isTechnicalErrorText('Kies eerst een bestaand evenement.'),false)
})
