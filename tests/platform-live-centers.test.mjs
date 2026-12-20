import test from 'node:test'
import assert from 'node:assert/strict'
import {platformLiveCenters} from '../lib/events/platform-live-centers.ts'

const receipt=id=>({event:{id,name:'Fixture event',status:'published'},workplaces:[
 {id:'post-a',name:'Bar',minimumStaff:0,targetStaff:2,activeStaff:1,openIncidents:0,lowInventory:0,responsibles:[{}]},
]})
const ok=data=>({data,error:null})

test('one stalled live center cannot hold up or erase another event and is never retried automatically',async()=>{
 const ids=[]
 let stalled
 const result=await platformLiveCenters(['a','a','b','c','d','e'],(id,signal)=>{
  ids.push(id)
  if(id==='a'){stalled=signal;return new Promise(()=>{})}
  if(id==='c')return Promise.reject(Error('fixture transport'))
  return Promise.resolve(ok(receipt(id)))
 },20)
 assert.deepEqual(ids,['a','b','c','d'])
 assert.equal(stalled.aborted,true)
 assert.deepEqual(result.centers.map(x=>x.event.id),['b','d'])
 assert.equal(result.centers[0].workplaces[0].responsibleCount,1)
 assert.equal(result.unavailable,true)
})

test('unknown, contradictory or incomplete live event receipts are not empty workplaces or false zeroes',async()=>{
 const expected=receipt('a'), row=expected.workplaces[0]
 for(const data of [null,[],{...expected,event:null},receipt('b'),{...expected,event:{...expected.event,name:' '}},
  {...expected,workplaces:null},{...expected,workplaces:[row,row]},
  ...[{id:null},{name:''},{minimumStaff:-1},{targetStaff:'2'},{activeStaff:1.5},
   {openIncidents:false},{lowInventory:2**53},{responsibles:null}].map(mutation=>({...expected,workplaces:[{...row,...mutation}]}))]){
  assert.deepEqual(await platformLiveCenters(['a'],async()=>ok(data)),{centers:[],unavailable:true})
 }
 assert.deepEqual(await platformLiveCenters(['a'],async()=>({data:expected,error:{message:'fixture'}})),{centers:[],unavailable:true})
 assert.deepEqual(await platformLiveCenters([],async()=>{throw Error('must not fetch')}),{centers:[],unavailable:false})
 const empty={...expected,workplaces:[]}
 assert.deepEqual(await platformLiveCenters(['a'],async()=>ok(empty)),{centers:[empty],unavailable:false})
})
