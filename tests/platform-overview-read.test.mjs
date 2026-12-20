import test from 'node:test'
import assert from 'node:assert/strict'
import {platformReleaseSnapshot,readPlatformRecovery,readPlatformRows} from '../lib/administration/platform-overview-read.ts'

const ok=data=>({data,error:null})

test('a blocked panel does not turn the other confirmed platform data into empty state',async t=>{
 const set=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>set(fn,ms===6500?12:ms,...args))
 let stop,calls=0
 const held=readPlatformRows(signal=>{stop=signal;calls++;return new Promise(()=>{})})
 const healthy=readPlatformRows(async()=>ok([{id:'independent-event'}]))
 assert.deepEqual(await Promise.all([held,healthy]),[{data:null,error:true},{data:[{id:'independent-event'}],error:false}])
 assert.equal(stop.aborted,true)
 assert.equal(calls,1)
 for(const invalid of [null,{},'unexpected',[null],[[]],{data:[],error:'read denied'}]){
  assert.deepEqual(await readPlatformRows(async()=>Object.hasOwn(invalid??{},'error')?invalid:ok(invalid)),{data:null,error:true})
 }
 assert.deepEqual(await readPlatformRows(async()=>({data:[]})),{data:null,error:true})
 assert.deepEqual(await readPlatformRows(async()=>ok([])),{data:[],error:false})
 for(const invalid of [null,'false',[],42,{}, {physicalRestoreProof:'pending',objectives:{}}]){
  assert.deepEqual(await readPlatformRecovery(async()=>ok(invalid)),{data:null,error:true})
 }
 const recovery={physicalRestoreProof:'pending',physicalRestoreProofRequired:true,objectives:{}}
 assert.deepEqual(await readPlatformRecovery(async()=>ok(recovery)),{data:recovery,error:false})
 assert.deepEqual(await readPlatformRecovery(async()=>{throw Error('fixture')}),{data:null,error:true})
})

test('release display requires all confirmed counter readings, not placeholder zeroes',()=>{
 const row={checked_at:'2026-12-19T03:00:00Z',latest_migration_version:'20260927124905',
  active_sessions:0,active_breaks:0,open_incidents:1,pending_checkins:0,pending_checkouts:0,
  offline_pending:1,offline_failed:0,offline_stale:0}
 for(const invalid of [null,[],[row,row],[{}],[{...row,checked_at:'invalid'}],[{...row,latest_migration_version:null}],
  [{...row,offline_failed:undefined}],[{...row,offline_failed:null}],[{...row,offline_failed:'0'}],
  [{...row,offline_failed:-1}],[{...row,offline_failed:0.1}],[{...row,offline_failed:2**53}]]){
  assert.equal(platformReleaseSnapshot(invalid),null)
 }
 assert.deepEqual(platformReleaseSnapshot([row]),row)
})
