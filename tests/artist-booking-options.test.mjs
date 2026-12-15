import test from 'node:test'
import assert from 'node:assert/strict'
import {readArtistBookingOptions} from '../lib/administration/artist-booking-options.ts'

const key=n=>'77000000-0000-4000-8000-'+String(n).padStart(12,'0')
function catalogue({target,rows,second,failed=false,stall=false}){
 const requests=[]
 return {requests,db:{from(table){
  assert.equal(table,target)
  const scope=[],order=[]
  let response,start
  const q={
   select(fields,opts){assert.equal(fields,'id,name');assert.deepEqual(opts,{count:'exact'});return q},
   in(field,values){scope.push([field,values]);return q},
   order(field,options){order.push([field,options]);return q},
   retry(enabled){assert.equal(enabled,false);return q},
   abortSignal(signal){
    if(stall&&start===500)return new Promise(resolve=>signal.addEventListener("abort",()=>resolve({data:null,error:signal.reason,count:null}),{once:true}))
    return Promise.resolve(response)
   },
   range(from,to){
    assert.deepEqual(scope,target==='events'?[]:[['kind',['supplier','both']]])
    assert.deepEqual(order,target==='events'?[['start_at',{ascending:false}],['id',undefined]]:[['name',undefined],['id',undefined]])
    requests.push([from,to])
    start=from
    response=failed?{data:null,count:null,error:{message:'unavailable'}}:{data:from>0&&second?second:rows.slice(from,to+1),count:rows.length,error:null}
    return q
   },
  }
  return q
 }}}
}

test('DJ booking event and agency lists include the second verified page',async()=>{
 const rows=Array.from({length:501},(_,i)=>({id:key(i+1),name:i===500?' ':('Fixture choice '+i)}))
 for(const [kind,target] of [['event','events'],['agency','admin_counterparties']]){
  const {db,requests}=catalogue({target,rows})
  const result=await readArtistBookingOptions(db,kind)
  assert.equal(result.error,false)
  assert.equal(result.data.length,501)
  assert.deepEqual(result.data.at(-1),{id:key(501),name:key(501)})
  assert.deepEqual(requests,[[0,499],[500,999]])
 }
})

test('incomplete or overlapping booking catalogues never look like an empty successful list',async()=>{
 const rows=Array.from({length:501},(_,i)=>({id:key(i+1),name:'Fixture choice '+i}))
 for(const options of [{second:[]},{second:[rows[0]]},{failed:true}]){
  const {db}=catalogue({target:'admin_counterparties',rows,...options})
  assert.deepEqual(await readArtistBookingOptions(db,'agency'),{data:null,error:true})
 }
 const {db}=catalogue({target:'admin_counterparties',rows:[]})
 assert.deepEqual(await readArtistBookingOptions(db,'agency'),{data:[],error:false})
})


test('a stalled second catalogue page is cancelled and partial choices are not exposed',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const rows=Array.from({length:501},(_,i)=>({id:key(i+1),name:'Fixture choice '+i}))
 const {db,requests}=catalogue({target:'admin_counterparties',rows,stall:true})
 const pending=readArtistBookingOptions(db,'agency')
 for(let i=0;i<6&&requests.length<2;i++)await Promise.resolve()
 assert.deepEqual(requests,[[0,499],[500,999]])
 t.mock.timers.tick(4200)
 assert.deepEqual(await pending,{data:null,error:true})
 assert.equal(requests.length,2)
})
