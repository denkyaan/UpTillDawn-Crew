import test from 'node:test'
import assert from 'node:assert/strict'
import {boundedQueries} from '../lib/administration/bounded-queries.ts'
import {dashboardOverviewRead,dashboardId,dashboardPeriod} from '../lib/dashboard-overview-reads.ts'

const key='11111111-1111-4111-8111-111111111111'
const confirmed={data:[{id:key}],error:null}
const unavailable={data:null,error:{code:'dashboard_overview_unavailable'}}
const get=(start)=>dashboardOverviewRead(start,row=>dashboardId(row.id),row=>row.id)
test('a late dashboard list cannot delay independent confirmed lists or convert to an empty list',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,late;const starters=[]
 const pending=get(active=>{starters.push('first');signal=active;return new Promise(resolve=>{late=resolve})})
 const following=get(async()=>{starters.push('second');return confirmed})
 const after=get(async()=>{starters.push('third');return {data:[],error:null}})
 assert.deepEqual(starters,[])
 const chain=boundedQueries([pending,following,after],2)
 await new Promise(setImmediate)
 assert.deepEqual(starters,['first','second','third'])
 t.mock.timers.tick(3500)
 assert.deepEqual(await chain,[unavailable,confirmed,{data:[],error:null}])
 assert.equal(signal.aborted,true)
 late(confirmed)
 assert.deepEqual(starters,['first','second','third'])
})
test('dashboard reads reject damaged or duplicate identities without inventing a count',async()=>{
 for(const data of [null,[null],[{}],[{id:'bad'}],[{id:key},{id:key.toUpperCase()}]])
  assert.deepEqual(await get(async()=>({data,error:null})),unavailable)
 assert.deepEqual(await get(async()=>{throw Error('fixture connection interruption')}),unavailable)
 assert.deepEqual(await get(async()=>confirmed),confirmed)
 assert.equal(dashboardPeriod('2030-01-01T10:00:00Z','2030-01-01T11:00:00Z'),true)
 assert.equal(dashboardPeriod('2030-01-01T11:00:00Z','2030-01-01T10:00:00Z'),false)
 assert.equal(dashboardPeriod('not a date','2030-01-01T10:00:00Z'),false)
 assert.equal(dashboardPeriod(null,'2030-01-01T10:00:00Z'),false)
})
