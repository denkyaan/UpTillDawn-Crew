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

test('incident timetable never displays an invented time from impossible or ambiguous persisted dates',()=>{
 for(const locale of ['nl','fr','en','de']){
  const format=incidentTimeFormatter(locale)
  assert.equal(format('2024-02-29T18:35:12.000004Z'),format('2024-02-29T19:35:12.000004+01:00'))
  for(const time of ['2025-02-29T18:35:00Z','2026-02-30T12:45:00Z','2026-03-29T24:00:00+02:00','2026-01-02T18:35:00','0000-01-02T18:35:00Z']){
   assert.equal(format(time),'—',locale+' '+time)
  }
 }
})
