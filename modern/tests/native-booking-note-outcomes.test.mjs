import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
import {nativeBookingNotesGet,nativeBookingNotesPost} from '../src/api/native-booking-notes.ts'

const originalRoute=new URL('../../app/api/administration/assistant/booking-notes/route.ts',import.meta.url)
const libRoot=new URL('../../lib/',import.meta.url)
const hook=registerHooks({resolve(id,context,next){
 const parent=context.parentURL??''
 if(parent===originalRoute.href){
  // This CI suite intentionally hides the original node_modules tree.
  if(id==='zod')return next(import.meta.resolve('zod'),context)
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>globalThis.__bookingNotesRouteFixture',shortCircuit:true}
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,export const getCurrentUser=async()=>({approved:true,isAdmin:true,account_blocked:false})',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',libRoot).href,context)
 }
 if(parent.startsWith(libRoot.href)&&id.startsWith('.')&&!/\.[a-z]+$/i.test(id)){
  const candidate=new URL(id+'.ts',parent)
  if(existsSync(candidate))return next(candidate.href,context)
 }
 return next(id,context)
}})
const original=await import(originalRoute.href).finally(()=>hook.deregister())
const makeOriginal=method=>async(db,request)=>{
 globalThis.__bookingNotesRouteFixture=db
 try{return await original[method](request)}finally{delete globalThis.__bookingNotesRouteFixture}
}
const runtimes={Next:{GET:makeOriginal('GET'),POST:makeOriginal('POST')},
 Worker:{GET:nativeBookingNotesGet,POST:nativeBookingNotesPost}}

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,actor]=[key(1),key(2)]
const origin='https://fixture.invalid',path='/api/administration/assistant/booking-notes'
const preserved='[2035-07-12T13:00:00Z] [reply_received] ['+actor+'] Synthetic historical log'
const prior='Initial editable text\n'+preserved
const booking={id:bookingId,artist_name:'Synthetic attendee',status:'negotiating',internal_notes:prior}
const historyRow={id:key(4),booking_id:bookingId,actor_id:actor,changed_at:'2035-07-12T13:00:00Z',previous_length:11,new_length:20}
function fixture({row=booking,readError=null,auditError=null,auditData=[historyRow],writeError=null,updated=true,intercept,malformed}={}){
 const reads=[],changes=[]
 const db={from(table){
  let fields,patch,filters=[],ordered=[],readSignal
  const q={
   select(value){fields=value;return q},
   eq(k,v){filters.push([k,'eq',v]);return q},
   is(k,v){filters.push([k,'is',v]);return q},
   filter(k,op,v){filters.push([k,op,v]);return q},
   order(k,v){ordered.push([k,v]);return q},
   update(value){patch=value;return q},
   async maybeSingle(){
    assert.equal(table,'admin_artist_bookings')
    if(patch){
     changes.push({fields,patch,filters})
     const reply={data:updated?{id:bookingId}:null,...(malformed==='write'?{}:{error:writeError})}
     return intercept?intercept('write',readSignal,reply):reply
    }
    reads.push({table,fields,filters})
    const reply={data:row,...(malformed==='read'?{}:{error:readError})}
    return intercept?intercept('read',readSignal,reply):reply
   },
   retry(flag){assert.equal(flag,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);readSignal=signal;return q},
   limit(n){
    q.then=(ok,bad)=>{
     reads.push({table,fields,filters,ordered,n})
     const response={data:auditData,error:auditError}
     return Promise.resolve().then(()=>intercept?intercept('audit',readSignal,response):response).then(ok,bad)
    }
    return q
   },
  }
  return q
 }}
 return {db,reads,changes}
}
function post(f,body,read=nativeBookingNotesPost,signal){
 return read(f.db,new Request(origin+path,{
  signal,
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
  body:JSON.stringify({bookingId,expectedNotes:prior,notes:'Revised editable text',confirmed:true,...body}),
 }))
}
test('booking-note read keeps audit history scoped and never presents unavailable audit as empty',async()=>{
 for(const auditError of [null,{code:'503'}]){
  const f=fixture({auditError})
  const res=await nativeBookingNotesGet(f.db,new Request(origin+path+'?bookingId='+bookingId))
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{booking,audit:auditError?null:[historyRow]})
  assert.deepEqual(f.reads[1],{table:'admin_artist_booking_note_audit',fields:'id,booking_id,actor_id,changed_at,previous_length,new_length',filters:[['booking_id','eq',bookingId]],ordered:[['changed_at',{ascending:false}]],n:10})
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

for(const [runtime,handlers] of Object.entries(runtimes)){
 test(runtime+' refuses malformed reads or missing save receipts without confirming an edit',async()=>{
  for(const [changes,attempts] of [[{malformed:'read'},0],[{malformed:'write'},1],
   [{row:{...booking,status:'invalid status'}},0],[{row:{...booking,internal_notes:42}},0]]){
   const f=fixture(changes)
   const result=await post(f,{},handlers.POST)
   assert.equal(result.status,500)
   assert.equal((await result.json()).saved,undefined)
   assert.equal(f.changes.length,attempts)
  }
  for(const options of [{malformed:'read'},{row:{...booking,status:'invalid status'}},{row:{...booking,artist_name:42}}]){
   const f=fixture(options)
   const result=await handlers.GET(f.db,new Request(origin+path+'?bookingId='+bookingId))
   assert.equal(result.status,500)
   assert.equal((await result.json()).booking,undefined)
   assert.equal(f.reads.length,1,'no audit for unconfirmed booking')
  }
 })
 for(const mode of ['get','post','write']){
  test(runtime+' booking notes stops a stalled '+mode+' without applying a late or duplicate write',async t=>{
   t.mock.timers.enable({apis:['setTimeout']})
   let start,release,actual
   const ready=new Promise(resolve=>{start=resolve})
   const f=fixture({intercept(stage,signal,reply){
    if(stage!==(mode==='write'?'write':'read'))return reply
    actual=signal
    return new Promise(resolve=>{release=()=>resolve(reply);start()})
   }})
   const controller=new AbortController()
   const result=mode==='get'?handlers.GET(f.db,new Request(origin+path+'?bookingId='+bookingId,{signal:controller.signal})):
    post(f,{},handlers.POST,controller.signal)
   await ready
   assert.ok(actual instanceof AbortSignal)
   if(mode==='post')controller.abort()
   else t.mock.timers.tick(mode==='write'?6500:3500)
   const response=await result
   assert.equal(response.status,503)
   assert.equal((await response.json()).saved,undefined)
   assert.equal(actual.aborted,true)
   release()
   await new Promise(setImmediate)
   assert.equal(f.reads.length,1)
   assert.equal(f.changes.length,mode==='write'?1:0)
  })
 }
}

function choicesFixture(rows,{hold=false}={}){
 const calls=[]
 const query={
  select(value){calls.push(['select',value]);return query},
  neq(k,v){calls.push(['exclude',k,v]);return query},
  ilike(k,v){calls.push(['search',k,v]);return query},
  order(k){calls.push(['order',k]);return query},
  range(a,b){calls.push(['range',a,b]);return query},
  retry(value){calls.push(['retry',value]);return query},
  abortSignal(signal){
   calls.push(['signal',signal])
   if(!hold)return Promise.resolve({data:rows,error:null})
   return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  }
 }
 return {calls,db:{from(table){assert.equal(table,'admin_artist_bookings');return query}}}
}

test('booking-note choices verify the full private page before exposing records and preserve the sentinel',async()=>{
 const rows=Array.from({length:26},(_,i)=>({id:key(i+10),artist_name:'Artist '+i,status:'negotiating',internal_notes:'not requested'}))
 const f=choicesFixture(rows)
 const result=await nativeBookingNotesGet(f.db,new Request(origin+path+'?search=Artist&page=2'))
 assert.equal(result.status,200)
 assert.equal(result.headers.get('cache-control'),'private, no-store')
 const body=await result.json()
 assert.deepEqual(body,{page:2,hasMore:true,bookings:rows.slice(0,25).map(({id,artist_name,status})=>({id,artist_name,status}))})
 assert.deepEqual(f.calls.slice(0,-1),[['select','id,artist_name,status'],['exclude','status','cancelled'],['search','artist_name','%Artist%'],['order','artist_name'],['order','id'],['range',50,75],['retry',false]])
})
for(const [runtime,handlers] of Object.entries(runtimes)){
 test(runtime+' chooser rejects unreadable page values and allows correction without a stale search',async()=>{
  for(const query of ['page=','page=%20','page=-1','page=0.5','page=1e2','page=0x2',
   'page=1001','page=2&page=3','search=One&search=Two','search=%25%2A','search='+'x'.repeat(81)]){
   const f=choicesFixture([])
   const response=await handlers.GET(f.db,new Request(origin+path+'?'+query))
   assert.equal(response.status,400,query)
   assert.deepEqual(await response.json(),{error:'Invalid search'},query)
   assert.deepEqual(f.calls,[],query)
  }
  for(const [query,page] of [['',0],['page=0100',100],['page=1000&search=%20Dee%20',1000]]){
   const f=choicesFixture([])
   const response=await handlers.GET(f.db,new Request(origin+path+(query?'?'+query:'')))
   assert.equal(response.status,200)
   assert.deepEqual(await response.json(),{bookings:[],hasMore:false,page})
   assert.equal(f.calls.some(([op,start,end])=>op==='range'&&start===page*25&&end===(page+1)*25),true)
   assert.equal(f.calls.some(([op])=>op==='search'),page===1000)
  }
 })
}

test('booking-note choice read rejects malformed rows, duplicated IDs and an oversized page without false empty success',async()=>{
 const valid={id:bookingId,artist_name:'Artist',status:'negotiating'}
 const upper={id:'71000000-0000-4000-8000-00000000000A',artist_name:'Artist',status:'negotiating'}
 for(const rows of [[valid,null],[upper,{...upper,id:upper.id.toLowerCase()}],[{...valid,status:'cancelled'}],
  [{...valid,artist_name:''}],[{...valid,id:'bad'}],Array.from({length:27},(_,i)=>({...valid,id:key(30+i)}))]){
  const f=choicesFixture(rows)
  const result=await nativeBookingNotesGet(f.db,new Request(origin+path))
  assert.equal(result.status,503)
  assert.deepEqual(await result.json(),{error:'Read failed'})
 }
 const f=choicesFixture([])
 assert.deepEqual(await (await nativeBookingNotesGet(f.db,new Request(origin+path))).json(),{bookings:[],hasMore:false,page:0})
})
test('leaving a held booking-note choice read cancels the real query once and never returns an empty page',async()=>{
 const f=choicesFixture([],{hold:true}),controller=new AbortController()
 const result=nativeBookingNotesGet(f.db,new Request(origin+path,{signal:controller.signal}))
 await Promise.resolve()
 assert.equal(f.calls.filter(([op])=>op==='range').length,1)
 controller.abort()
 assert.equal((await result).status,503)
 assert.equal(f.calls.at(-1)[1].aborted,true)
 assert.equal(f.calls.filter(([op])=>op==='range').length,1)
})

test('booking-note selector only accepts a complete, explicitly paged response',async()=>{
 const {readBookingNoteChoices}=await import('../../lib/administration/booking-note-choices.ts')
 const row={id:bookingId,artist_name:'Local artist',status:'negotiating'}
 const accepted={bookings:[row],hasMore:false,page:3}
 assert.deepEqual(readBookingNoteChoices(accepted,3),{rows:[row],hasMore:false})
 assert.deepEqual(readBookingNoteChoices({bookings:[],hasMore:false,page:3},3),{rows:[],hasMore:false})
 for(const bad of [null,[],{...accepted,page:2},{...accepted,bookings:[null]},{...accepted,hasMore:'false'},{...accepted,hasMore:true}]){
  assert.equal(readBookingNoteChoices(bad,3),null)
 }
 const full=Array.from({length:25},(_,n)=>({...row,id:key(n+20)}))
 assert.deepEqual(readBookingNoteChoices({bookings:full,hasMore:true,page:3},3),{rows:full,hasMore:true})
})

test('booking-note IDs normalize hexadecimal case without accepting a malformed or absent ID',async()=>{
 const {normalizeBookingNoteId}=await import('../../lib/administration/booking-note-choices.ts')
 const id='632cff13-00a5-43af-9bcd-ea637aaf9020'
 assert.equal(normalizeBookingNoteId(id.toUpperCase()),id)
 assert.equal(normalizeBookingNoteId(id),id)
 assert.equal(normalizeBookingNoteId(id.replace('-','')),null)
 assert.equal(normalizeBookingNoteId(undefined),null)
})

for(const [runtime,handlers] of Object.entries(runtimes)){
 test(runtime+' does not offer a booking whose status makes the detail view unusable',async()=>{
  const base={id:bookingId,artist_name:'Local artist'}
  const unavailable=choicesFixture([{...base,status:'archived'}])
  const response=await handlers.GET(unavailable.db,new Request(origin+path))
  assert.equal(response.status,503)
  assert.equal((await response.json()).bookings,undefined)
  const rows=['enquiry','negotiating','confirmed'].map((status,i)=>({...base,status,id:key(30+i)}))
  const restored=choicesFixture(rows)
  const retry=await handlers.GET(restored.db,new Request(origin+path))
  assert.equal(retry.status,200)
  assert.deepEqual(await retry.json(),{bookings:rows,hasMore:false,page:0})
 })
}

for(const [runtime,handlers] of Object.entries(runtimes)){
 test(runtime+' rejects a search with no searchable text before querying the booking catalogue',async()=>{
  for(const search of ['%', '_,_', '\\', '% _ ,', '*']){
   const f=choicesFixture([])
   const response=await handlers.GET(f.db,new Request(origin+path+'?search='+encodeURIComponent(search)))
   assert.equal(response.status,400,search)
   assert.deepEqual(f.calls,[],search)
  }
  const ordinary=choicesFixture([])
  const res=await handlers.GET(ordinary.db,new Request(origin+path+'?search='+encodeURIComponent(' Artist label ')))
  assert.equal(res.status,200)
  assert.deepEqual(ordinary.calls.find(item=>item[0]==='search'),['search','artist_name','%Artist label%'])
 })
}

test('Worker keeps booking notes visible while distinguishing confirmed empty history from an incomplete snapshot',async()=>{
 const get=f=>nativeBookingNotesGet(f.db,new Request(origin+path+'?bookingId='+bookingId))
 const [valid,second]=[
  {...historyRow,actor_id:null,previous_length:0,new_length:0},
  {...historyRow,id:key(5),changed_at:'2035-07-12T12:05:03.019+01:00'},
 ]
 for(const [auditData,expected] of [
  [[],[]],
  [[valid,second],[valid,second]],
  [[valid,null],null],
  [[valid,{...second,id:valid.id}],null],
  [[valid,{...second,changed_at:'2035-02-29T13:00:00Z'}],null],
  [[valid,{...second,previous_length:-1}],null],
  [[valid,{...second,new_length:1.5}],null],
  [Array.from({length:11},(_,i)=>({...valid,id:key(21+i)})),null],
 ]){
  const f=fixture({auditData})
  const result=await get(f)
  assert.equal(result.status,200)
  assert.deepEqual(await result.json(),{booking,audit:expected})
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.equal(f.reads.length,2)
  assert.deepEqual(f.changes,[])
 }
})

test('Worker presents a truly empty booking note without confusing it with unavailable booking fields',async()=>{
 const url=origin+path+'?bookingId='+bookingId
 const empty={...booking,internal_notes:null}
 const loaded=fixture({row:empty,auditData:[]})
 const res=await nativeBookingNotesGet(loaded.db,new Request(url))
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{booking:empty,audit:[]})
 for(const row of [{...booking,internal_notes:undefined},{...booking,artist_name:'   '},
  {...booking,artist_name:null},{...booking,status:'obsolete'}]){
  const f=fixture({row})
  const result=await nativeBookingNotesGet(f.db,new Request(url))
  assert.equal(result.status,500)
  assert.deepEqual(await result.json(),{error:'Read failed'})
  assert.equal(f.reads.length,1)
  assert.deepEqual(f.changes,[])
 }
})

test('Worker saves the first booking note and preserves a genuinely empty note using the exact prior revision',async()=>{
 for(const [previous,typed,stored,comparison,status] of [
  [null,'  Confirm backstage arrival  ','Confirm backstage arrival','is',200],
  ['Prior editable note','  ',null,'eq',200],
 ]){
  const f=fixture({row:{...booking,internal_notes:previous}})
  const result=await post(f,{expectedNotes:previous,notes:typed})
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),{saved:true,bookingId})
  assert.equal(f.changes.length,1)
  assert.deepEqual(f.changes[0].filters,[['id','eq',bookingId],['status','eq','negotiating'],['internal_notes',comparison,previous]])
  assert.equal(f.changes[0].patch.internal_notes,stored)
 }
 const blank=fixture({row:{...booking,internal_notes:null}})
 assert.deepEqual(await (await post(blank,{expectedNotes:null,notes:'   '})).json(),{saved:false,unchanged:true,bookingId})
 assert.deepEqual(blank.changes,[])
})

test('Worker keeps booking notes unconfirmed when the save receipt identifies a different revision row',async()=>{
 const requested={expectedNotes:null,notes:'Local draft for the artist'}
 const uncertain=fixture({row:{...booking,internal_notes:null},intercept(stage,signal,receipt){
  assert.equal(signal.aborted,false)
  return stage==='write'?{data:{id:key(8)},error:null}:receipt
 }})
 const lost=await post(uncertain,requested)
 assert.equal(lost.status,500)
 assert.deepEqual(await lost.json(),{error:'Write failed'})
 assert.equal(uncertain.changes.length,1)
 const refreshed=fixture({row:{...booking,internal_notes:requested.notes}})
 const checked=await post(refreshed,requested)
 assert.equal(checked.status,409)
 assert.deepEqual(await checked.json(),{error:'Notes changed; refresh before saving'})
 assert.deepEqual(refreshed.changes,[])
})

test('Worker booking note form rejects an unfinished JSON transmission without consulting artist data',async()=>{
 const f=fixture()
 const changed=await nativeBookingNotesPost(f.db,new Request(origin+path,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
  body:'{"bookingId":"'+bookingId+'","notes":',
 }))
 assert.equal(changed.status,400)
 assert.deepEqual(await changed.json(),{error:'Invalid request'})
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.changes,[])
})

for(const [runtime,handlers] of Object.entries(runtimes)){
 test(runtime+' rejects an incomplete booking selection rather than opening the list or first dossier',async()=>{
  for(const query of [
   'bookingId=', 'bookingId=unknown', 'bookingId='+bookingId+'&bookingId='+key(8),
   'bookingId='+bookingId+'&bookingId='+bookingId,
  ]){
   const calls=[]
   const db={from(table){calls.push(table);throw Error('An ambiguous selection must not open a dossier')}}
   const result=await handlers.GET(db,new Request(origin+path+'?'+query))
   assert.equal(result.status,400,query)
   assert.deepEqual(await result.json(),{error:'Invalid booking'})
   assert.equal(result.headers.get('location'),null)
   assert.deepEqual(calls,[],query)
  }
  const f=fixture()
  const valid=await handlers.GET(f.db,new Request(origin+path+'?bookingId='+bookingId))
  assert.equal(valid.status,200)
  assert.deepEqual(await valid.json(),{booking,audit:[historyRow]})
 })
}


for(const [runtime,handlers] of Object.entries(runtimes)){
 test(runtime+' keeps artist notes usable during a history timeout and restores confirmed history on a later read',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const request=()=>new Request(origin+path+'?bookingId='+bookingId)
  let started,release,auditSignal
  const ready=new Promise(resolve=>{started=resolve})
  const pending=fixture({intercept(stage,signal,reply){
   if(stage!=='audit')return reply
   auditSignal=signal
   return new Promise(resolve=>{release=()=>resolve(reply);started()})
  }})
  const response=handlers.GET(pending.db,request())
  await ready
  assert.ok(auditSignal instanceof AbortSignal)
  t.mock.timers.tick(2500)
  const timedOut=await response
  assert.equal(timedOut.status,200)
  assert.equal(timedOut.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await timedOut.json(),{booking,audit:null})
  assert.equal(auditSignal.aborted,true)
  release()
  await new Promise(setImmediate)
  assert.equal(pending.reads.length,2,'no retry was queued in the background')
  assert.deepEqual(pending.changes,[])
  const restored=fixture()
  const retry=await handlers.GET(restored.db,request())
  assert.equal(retry.status,200)
  assert.deepEqual(await retry.json(),{booking,audit:[historyRow]})
  assert.equal(restored.reads.length,2)
  assert.deepEqual(restored.changes,[])
 })
}
