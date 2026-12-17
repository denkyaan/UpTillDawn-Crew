import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeBookingNotesGet,nativeBookingNotesPost} from '../src/api/native-booking-notes.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,actor]=[key(1),key(2)]
const origin='https://fixture.invalid',path='/api/administration/assistant/booking-notes'
const preserved='[2035-07-12T13:00:00Z] [reply_received] ['+actor+'] Synthetic historical log'
const prior='Initial editable text\n'+preserved
const booking={id:bookingId,artist_name:'Synthetic attendee',status:'negotiating',internal_notes:prior}
function fixture({row=booking,readError=null,auditError=null,writeError=null,updated=true}={}){
 const reads=[],changes=[]
 const db={from(table){
  let fields,patch,filters=[],ordered=[]
  const q={
   select(value){fields=value;return q},
   eq(k,v){filters.push([k,'eq',v]);return q},
   is(k,v){filters.push([k,'is',v]);return q},
   filter(k,op,v){filters.push([k,op,v]);return q},
   order(k,v){ordered.push([k,v]);return q},
   update(value){patch=value;return q},
   async maybeSingle(){
    assert.equal(table,'admin_artist_bookings')
    if(patch){changes.push({fields,patch,filters});return {data:updated?{id:bookingId}:null,error:writeError}}
    reads.push({table,fields,filters})
    return {data:row,error:readError}
   },
   retry(flag){assert.equal(flag,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   limit(n){
    q.then=(ok,bad)=>{
     reads.push({table,fields,filters,ordered,n})
     return Promise.resolve({data:[{id:key(4),booking_id:bookingId}],error:auditError}).then(ok,bad)
    }
    return q
   },
  }
  return q
 }}
 return {db,reads,changes}
}
function post(f,body){
 return nativeBookingNotesPost(f.db,new Request(origin+path,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
  body:JSON.stringify({bookingId,expectedNotes:prior,notes:'Revised editable text',confirmed:true,...body}),
 }))
}
test('booking-note read keeps audit history scoped and never presents unavailable audit as empty',async()=>{
 for(const auditError of [null,{code:'503'}]){
  const f=fixture({auditError})
  const res=await nativeBookingNotesGet(f.db,new Request(origin+path+'?bookingId='+bookingId))
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{booking,audit:auditError?null:[{id:key(4),booking_id:bookingId}]})
  assert.deepEqual(f.reads[1],{table:'admin_artist_booking_note_audit',fields:'*',filters:[['booking_id','eq',bookingId]],ordered:[['changed_at',{ascending:false}]],n:10})
  assert.deepEqual(f.changes,[])
 }
 for(const [options,status] of [[{row:null},404],[{readError:{code:'503'}},500]]){
  const f=fixture(options)
  assert.equal((await nativeBookingNotesGet(f.db,new Request(origin+path+'?bookingId='+bookingId))).status,status)
  assert.equal(f.reads.length,1)
  assert.deepEqual(f.changes,[])
 }
})
test('booking notes preserve immutable communication and reject stale edits before writing',async()=>{
 const selected=fixture()
 const result=await post(selected)
 assert.deepEqual(await result.json(),{saved:true,bookingId})
 assert.equal(selected.changes[0].patch.internal_notes,'Revised editable text\n'+preserved)
 assert.deepEqual(selected.changes[0].filters,[['id','eq',bookingId],['status','eq','negotiating'],['internal_notes','eq',prior]])
 for(const [options,body,status] of [
  [{readError:new Error('Synthetic read failure')},{},500],
  [{row:null},{},404],
  [{row:{...booking,status:'cancelled'}},{},409],
  [{},{expectedNotes:'Outdated note'},409],
  [{},{notes:preserved},400],
  [{},{notes:'a'.repeat(5000)},400],
 ]){
  const f=fixture(options)
  assert.equal((await post(f,body)).status,status)
  assert.deepEqual(f.changes,[])
 }
 const noChange=fixture()
 assert.deepEqual(await (await post(noChange,{notes:'Initial editable text'})).json(),{saved:false,unchanged:true,bookingId})
 assert.deepEqual(noChange.changes,[])
})
test('an error or concurrent booking change does not replay the one attempted notes write',async()=>{
 for(const [options,status] of [[{writeError:{code:'503'}},500],[{updated:false},409]]){
  const f=fixture(options)
  assert.equal((await post(f)).status,status)
  assert.equal(f.changes.length,1)
 }
})
