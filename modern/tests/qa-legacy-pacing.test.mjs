import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import {pacedLegacyRead,waitForLegacyNavigation} from './qa-legacy-pacing.mjs'

test('signed lanes serialize legacy navigation and hold a longer cooldown after 503',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'upt-legacy-pace-'))
 const fixture={directory,minGap:15,afterRead:5,onFailure:115}
 let active=0,peak=0,firstEnded=0,secondStarted=0
 try{
  let started
  const startedFirst=new Promise(resolve=>{started=resolve})
  const first=pacedLegacyRead(async()=>{
   active++;peak=Math.max(peak,active);started()
   await delay(20);firstEnded=Date.now();active--
   return {status:()=>503}
  },fixture)
  await startedFirst
  const second=pacedLegacyRead(async()=>{
   active++;peak=Math.max(peak,active);secondStarted=Date.now();active--
   return {status:()=>200}
  },fixture)
  const replies=await Promise.all([first,second])
  assert.deepEqual(replies.map(r=>r.status()),[503,200])
  assert.equal(peak,1)
  assert.ok(secondStarted-firstEnded>=fixture.onFailure)
 }finally{await rm(directory,{recursive:true,force:true})}
})

test('legacy errors propagate and release the permit for pending work',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'upt-legacy-pace-'))
 const fixture={directory,minGap:5,afterRead:5,onFailure:5}
 try{
  await assert.rejects(pacedLegacyRead(()=>{throw Error('legacy unavailable')},fixture),/legacy unavailable/)
  assert.equal((await pacedLegacyRead(async()=>({status:()=>200}),fixture)).status(),200)
 }finally{await rm(directory,{recursive:true,force:true})}
})

test('an early timer wake cannot start the next request before the ledger deadline',async()=>{
 let current=10
 const gaps=[]
 await waitForLegacyNavigation(15,{now:()=>current,pause:async gap=>{
  gaps.push(gap);current+=gap===5?4:gap
 }})
 assert.deepEqual(gaps,[5,1])
 assert.equal(current,15)
})
