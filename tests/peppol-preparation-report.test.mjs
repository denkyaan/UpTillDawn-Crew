import test from 'node:test'
import assert from 'node:assert/strict'
import {readPeppolPreparationReport} from '../lib/administration/peppol-preparation-report.ts'
import {peppolCopy,peppolFieldLabels,localeIndex} from '../lib/administration/peppol-copy.ts'

test('only an explicit and consistent report confirms that XML can be prepared',()=>{
 const missing={path:'buyer.name',code:'required'}
 assert.deepEqual(readPeppolPreparationReport({ready:true,issues:[]}),{ready:true,issues:[]})
 assert.deepEqual(readPeppolPreparationReport({ready:false,issues:[missing]}),{ready:false,issues:[missing]})
 for(const value of [null,{}, {ready:1,issues:[]},{ready:true,issues:[missing]},
  {ready:false,issues:null},{ready:false,issues:[null]}, {ready:false,issues:[{code:'required'}]},
  {ready:false,issues:[{path:'buyer.name',code:'unknown'}]}]) assert.throws(()=>readPeppolPreparationReport(value),/Unavailable/)
})

test('all four locales describe the data check, missing fields and download separately',()=>{
 assert.deepEqual(Object.keys(peppolCopy).sort(),['de','en','fr','nl'])
 for(const [locale,copy] of Object.entries(peppolCopy)){
  assert.equal(new Set([copy.check,copy.download,copy.ready,copy.missing,copy.error,copy.pending]).size,6)
  assert.ok(Object.values(copy).every(x=>x.trim()))
  const index=localeIndex[locale]
  for(const field of Object.values(peppolFieldLabels))assert.ok(field[index]?.trim())
 }
})
