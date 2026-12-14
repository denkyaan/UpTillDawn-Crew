import test from 'node:test'
import assert from 'node:assert/strict'
import {guestlistFieldCopy,guestlistScopeCopy} from '../lib/events/guestlist-scope-copy.ts'

test('guestlist form and recovery support the same four locales with distinct field names',()=>{
 const locales=['nl','fr','en','de']
 const keys=['event','name','kind','spots','notes','backstage','file']
 assert.deepEqual(Object.keys(guestlistFieldCopy),locales)
 assert.deepEqual(Object.keys(guestlistScopeCopy),locales)
 for(const locale of locales){
  const copy=guestlistFieldCopy[locale]
  const labels=keys.map(key=>copy[key])
  assert.ok(labels.every(label=>label.trim()&&label.length>=4))
  assert.equal(new Set(labels).size,keys.length)
  for(const field of ['spotsHelp','notesHelp','fileHelp'])assert.ok(copy[field].length>=20)
 }
 for(const key of [...keys,'spotsHelp','notesHelp','fileHelp']){
  assert.equal(new Set(locales.map(locale=>guestlistFieldCopy[locale][key])).size,locales.length,key)
 }
})
