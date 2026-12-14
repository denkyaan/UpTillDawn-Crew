import test from 'node:test'
import assert from 'node:assert/strict'
import {materialFieldCopy} from '../lib/workplace-material-field-copy.ts'

test('workplace inventory labels explain required and optional material information in four languages',()=>{
 const locales=['nl','en','fr','de']
 const quantity=['Aantal','Quantity','Quantité','Menge']
 const optional=['optioneel','optional','facultat(?:if|ive)','optional']
 const keys=['assetCode','barcode','category','condition','kind','name','note','quantity','recovery','serial']
 for(const [i,lang] of locales.entries()){
  const copy=materialFieldCopy[lang]
  assert.deepEqual(Object.keys(copy).sort(),keys)
  for(const entry of Object.values(copy))assert.equal(entry.length===2&&entry.every(s=>s.trim().length>0),true)
  assert.equal(copy.quantity[0],quantity[i])
  for(const key of ['assetCode','barcode','category','note','recovery','serial'])assert.match(copy[key][0],new RegExp('\\('+optional[i]+'\\)$','i'))
  for(const key of ['name','quantity','condition','kind'])assert.doesNotMatch(copy[key][0],/\(/)
 }
})
