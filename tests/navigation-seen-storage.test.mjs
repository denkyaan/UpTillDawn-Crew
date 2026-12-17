import test from 'node:test'
import assert from 'node:assert/strict'
import {navigationSeenStorage} from '../lib/navigation-seen-storage.ts'

test('navigation keeps unread timestamps usable when the storage getter is blocked',()=>{
 const seen=navigationSeenStorage(()=>{throw new Error('Storage disabled')})
 assert.equal(seen.read('incidents'),null)
 seen.write('incidents','first')
 assert.equal(seen.read('incidents'),'first')
 assert.equal(seen.read('tasks'),null)
 assert.equal(navigationSeenStorage(()=>{throw new Error('Storage disabled')}).read('incidents'),null)
})

test('temporary failed writes do not revert a newer timestamp and normal persistence resumes',()=>{
 let blocked=true
 const disk=new Map([['tasks','original']])
 const seen=navigationSeenStorage(()=>({
  getItem:key=>disk.get(key)??null,
  setItem:(key,value)=>{if(blocked)throw new Error('Disk blocked');disk.set(key,value)},
 }))
 assert.equal(seen.read('tasks'),'original')
 seen.write('tasks','new')
 assert.equal(seen.read('tasks'),'new')
 assert.equal(disk.get('tasks'),'original')
 blocked=false
 seen.write('tasks','latest')
 assert.equal(seen.read('tasks'),'latest')
 assert.equal(disk.get('tasks'),'latest')
 disk.set('tasks','updated by another tab')
 assert.equal(seen.read('tasks'),'updated by another tab')
})
