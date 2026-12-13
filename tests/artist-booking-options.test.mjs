import test from 'node:test'
import assert from 'node:assert/strict'
import {readArtistBookingOptions} from '../lib/administration/artist-booking-options.ts'

const key=n=>'77000000-0000-4000-8000-'+String(n).padStart(12,'0')
function catalogue({target,rows,second,failed=false}){
 const requests=[]
 return {requests,db:{from(table){
  assert.equal(table,target)
  const scope=[],order=[]
  const q={
   select(fields,opts){assert.equal(fields,'id,name');assert.deepEqual(opts,{count:'exact'});return q},
   in(field,values){scope.push([field,values]);return q},
   order(field,options){order.push([field,options]);return q},
   range(from,to){
    assert.deepEqual(scope,target==='events'?[]:[['kind',['supplier','both']]])
    assert.deepEqual(order,target==='events'?[['start_at',{ascending:false}],['id',undefined]]:[['name',undefined],['id',undefined]])
    requests.push([from,to])
    if(failed)return {data:null,count:null,error:{message:'unavailable'}}
    return {data:from>0&&second?second:rows.slice(from,to+1),count:rows.length,error:null}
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
