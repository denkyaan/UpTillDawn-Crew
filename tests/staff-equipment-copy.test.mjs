import assert from 'node:assert/strict'
import test from 'node:test'
import {staffEquipmentLabel} from '../lib/staff-equipment-copy.ts'

test('equipment movements and report states have understandable Dutch, French, English and German labels',()=>{
 const keys=['created','restocked','issued','returned','damaged','missing','restored-damaged','restored-missing','sold','sale-refund','pending','approved','rejected','cancelled']
 for(const value of keys){
  const copy=['nl','fr','en','de'].map(locale=>staffEquipmentLabel(locale,value))
  assert.ok(copy.every(text=>text.trim().length>=4),value)
  assert.equal(new Set(copy).size,4,value)
 }
 assert.deepEqual(['nl','fr','en','de'].map(locale=>staffEquipmentLabel(locale,'issued')),['Uitgegeven','Distribué','Issued','Ausgegeben'])
 assert.deepEqual(['nl','fr','en','de'].map(locale=>staffEquipmentLabel(locale,'new-untranslated-state')),
  ['Status niet beschikbaar','État indisponible','Status unavailable','Status nicht verfügbar'])
})
