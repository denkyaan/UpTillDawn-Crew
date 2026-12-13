import test from 'node:test'
import assert from 'node:assert/strict'
import {incidentMetadataLabel,incidentTimeFormatter} from '../lib/events/incident-presentation.ts'
test('incident category and urgency labels remain readable in all supported languages',()=>{
 for(const [locale,category,urgency] of [
  ['nl','Technisch','Hoog'],['fr','Technique','Élevée'],['en','Technical','High'],['de','Technisch','Hoch'],
 ]){
  assert.equal(incidentMetadataLabel('technical',locale),category)
  assert.equal(incidentMetadataLabel('high',locale),urgency)
  assert.notEqual(incidentMetadataLabel('arbitrary_code',locale),'arbitrary_code')
  assert.equal(incidentMetadataLabel(null,locale),incidentMetadataLabel('toString',locale))
 }
})
test('incident times use Brussels time through both winter and summer',()=>{
 for(const locale of ['nl','fr','en','de']){
  const format=incidentTimeFormatter(locale)
  assert.match(format('2034-01-02T18:35:00Z'),/19:35/)
  assert.match(format('2034-08-02T18:35:00Z'),/20:35/)
  assert.equal(format('not-a-time'),'—')
 }
})
