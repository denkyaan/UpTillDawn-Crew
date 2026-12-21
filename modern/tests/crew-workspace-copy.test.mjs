import test from 'node:test'
import assert from 'node:assert/strict'
import {crewWorkStatus,crewWorkspaceCopy} from '../src/shared/crew-workspace-copy.ts'
const copies={
 nl:['Mijn planning en uren','Mijn diensten','Gewerkte uren','Materiaal','In afwachting','Goedgekeurd','Geweigerd'],
 fr:['Mon planning et mes heures','Mes services','Heures travaillées','Matériel','En attente','Approuvé','Refusé'],
 en:['My schedule and work hours','My shifts','Hours worked','Equipment','Pending','Approved','Declined'],
 de:['Mein Dienstplan und meine Arbeitszeit','Meine Schichten','Geleistete Arbeitszeit','Ausrüstung','Ausstehend','Genehmigt','Abgelehnt'],
}
for(const [locale,expected] of Object.entries(copies))test('Crew navigation and decision status are available in '+locale,()=>{
 const text=crewWorkspaceCopy(locale)
 const {title,shifts,hours,equipment}=text
 assert.deepEqual([title,shifts,hours,equipment,...['pending','approved','declined'].map(status=>crewWorkStatus(status,locale))],expected)
 assert.deepEqual(Object.keys(text),Object.keys(crewWorkspaceCopy('nl')))
 assert.ok(Object.values(text).every(label=>label.trim()))
 assert.equal(crewWorkStatus('legacy_state',locale),'legacy_state')
})
