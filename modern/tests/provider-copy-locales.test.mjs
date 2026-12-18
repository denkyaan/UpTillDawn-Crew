import {test} from 'node:test'
import assert from 'node:assert/strict'
import {providerCopy,connectionStatusCopy} from '../src/shared/oauth-i18n.ts'

const anchors={
 nl:['Externe diensten','Aanmelden bij aanbieder','inkom','verkoopbetalingen','facturatie','bankkoppeling','contractondertekening'],
 fr:['Services externes','Se connecter chez le fournisseur','entrée','paiements des ventes','facturation','connexion bancaire','signature des contrats'],
 en:['External services','Sign in with provider','entry','sales payments','invoicing','bank connection','contract signing'],
 de:['Externe Dienste','Beim Anbieter anmelden','Einlass','Verkaufszahlungen','Rechnungsstellung','Bankverbindung','Vertragsunterzeichnung']
}
for(const [locale,[title,login,...labels]] of Object.entries(anchors))test(locale+' keeps provider labels bound to the correct task and distinguishes unconfirmed connections',()=>{
 const status=connectionStatusCopy(locale)
 const action=providerCopy(locale)
 assert.equal(status.heading,title)
 assert.equal(action.connect,login)
 for(const [i,name] of ['weeztix','sumup','peppol','banking','documenso'].entries()){
  assert.ok(status.description(name).endsWith(labels[i])||status.description(name).includes(' · '+labels[i]+' '))
 }
 assert.notEqual(action.connect,action.connecting)
 assert.notEqual(action.callbackSuccess,action.callbackDenied)
 assert.notEqual(action.callbackSuccess,action.callbackFailed)
 assert.notEqual(status.unavailable,action.disconnected)
})
