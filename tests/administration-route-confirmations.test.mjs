import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeBookingNotesGet,nativeBookingNotesPost} from '../modern/src/api/native-booking-notes.ts'
import {nativeProviderTransactionsImport} from '../modern/src/api/native-provider-mutations.ts'

const slot=Symbol.for('upt.administration.route.confirmations')
const bookingUrl=new URL('../app/api/administration/assistant/booking-notes/route.ts',import.meta.url).href
const providerUrl=new URL('../app/api/administration/provider-transactions/route.ts',import.meta.url).href
const bindings={
 '@/lib/actions/auth':'getCurrentUser',
 '@/lib/supabase/crew-server':'createClient',
 '@/lib/administration/access':'administrationAccess,sameOrigin',
 '@/lib/administration/provider-transaction-snapshot':'readProviderTransactionSnapshot',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===bookingUrl||ctx.parentURL===providerUrl){
  if(id==='next/server')return next('next/server.js',ctx)
  if(bindings[id])return {
   url:'data:text/javascript,'+encodeURIComponent(bindings[id].split(',').map(name=>
    'export const '+name+'=(...args)=>globalThis[Symbol.for("upt.administration.route.confirmations")].'+name+'(...args)').join(';')),
   shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const [nextBooking,nextProvider]=await Promise.all([import(bookingUrl),import(providerUrl)]).finally(()=>hook.deregister())

const id=n=>'a1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,otherId,mappingId,eventId,actorId]=[1,2,3,4,5].map(id)
const origin='https://office.fixture.invalid'
const bookingPath='/api/administration/assistant/booking-notes'
const providerPath='/api/administration/provider-transactions'
const auditLine='[2035-02-01T10:00:00Z] [email_sent] ['+actorId+'] Local communication fixture'
const booking={id:bookingId,artist_name:'Synthetic artist',status:'negotiating',internal_notes:'Earlier note\n'+auditLine}
const admin={id:actorId,approved:true,isAdmin:true}
const assignment={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const get=(path,search='')=>new Request(origin+path+search)
const post=(path,body,json=true,signal)=>new Request(origin+path,{
 method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',...(json?{'Content-Type':'application/json'}:{})},
 body:json?JSON.stringify(body):body,signal,
})
function noteRequest(params={}){
 return post(bookingPath,{bookingId,expectedNotes:booking.internal_notes,notes:'New note',confirmed:true,...params})
}
const csvHeader='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\n'
const csv=csvHeader+'TX-01,FIXTURE-EVENT,bar,SALE-01,paid,8.35,EUR,2035-02-01T10:00:00Z\n'
function csvRequest(contents=csv,mapping=mappingId,filename='report.csv',signal){
 const form=new FormData()
 form.set('mappingId',mapping);form.set('file',new File([contents],filename,{type:'text/csv'}))
 return post(providerPath,form,false,signal)
}
function fixture(t,opts={}){
 const log=[]
 const value=(k,fallback)=>Object.hasOwn(opts,k)?opts[k]:fallback
 const result=(key,fallback)=>({data:value(key,fallback),error:value(key+'Error',null)})
 const db={
  rpc(name,input){
   log.push({name,input})
   if(name==='upt_my_portal_assignments')return result('assignments',[assignment])
   assert.equal(name,'upt_import_admin_provider_transactions')
   if(opts.receiptRead){
    const read={retry:undefined,signal:undefined}
    const q={retry(enabled){read.retry=enabled;return q},abortSignal(signal){read.signal=signal;return q},
     then(resolve,reject){return Promise.resolve(opts.receiptRead(read,result('receipt',{inserted:1,skipped:0}))).then(resolve,reject)}}
    return q
   }
   return result('receipt',{inserted:1,skipped:0})
  },
  from(table){
   const info={table,steps:[]}
   const q={}
   for(const method of ['select','eq','neq','is','filter','order','ilike','update']){
    q[method]=(...args)=>{info.steps.push([method,...args]);return q}
   }
   function complete(method,args,data){
    log.push({...info,terminal:[method,...args]})
    return Promise.resolve(data)
   }
   q.range=(...args)=>{
    q.then=(ok,bad)=>complete('range',args,result('list',[])).then(ok,bad)
    return q
   }
   q.retry=flag=>{assert.equal(flag,false);return q}
   q.abortSignal=signal=>{info.signal=signal;return q}
   q.limit=(...args)=>{
    q.then=(ok,bad)=>(opts.auditStalled?(log.push(info),new Promise(()=>{})):
     opts.auditRejected?(log.push(info),Promise.reject(Error('Synthetic audit transport failure'))):
     complete('limit',args,result('audit',[{id:id(6),booking_id:bookingId}]))).then(ok,bad)
    return q
   }
   q.maybeSingle=()=>{
    if(table==='admin_provider_event_mappings'){
     const row=result('mapping',{id:mappingId,event_id:eventId,external_event_id:'FIXTURE-EVENT',provider:'eventpay',enabled:true})
     const reply=complete('maybeSingle',[],row)
     return opts.mappingRead?reply.then(value=>opts.mappingRead(info.signal,value)):reply
    }
    assert.equal(table,'admin_artist_bookings')
    const change=info.steps.some(([method])=>method==='update')
    const reply=complete('maybeSingle',[],change?result('updated',{id:bookingId}):result('booking',booking))
    return reply.then(out=>(change?opts.updateRead:opts.bookingRead)?.(info.signal,out)??out)
   }
   return q
  },
 }
 globalThis[slot]={
  getCurrentUser:async()=>value('user',admin),createClient:async()=>db,
  administrationAccess:async signal=>{opts.onProviderAccess?.(signal);return value('access',{ok:true,db})},
  sameOrigin:request=>request.headers.get('origin')===origin,
  readProviderTransactionSnapshot:async client=>{
   assert.equal(client,db);log.push({snapshot:true});return value('snapshot',[])
  },
 }
 t.after(()=>delete globalThis[slot])
 return {db,log}
}
const mutations=log=>log.filter(entry=>entry.name==='upt_import_admin_provider_transactions'||entry.steps?.some(([m])=>m==='update'))
const error=async(response,status,body)=>{
 assert.equal(response.status,status)
 assert.deepEqual(await response.json(),{error:body})
}

for(const [runtime,readNote,saveNote,importCsv] of [
 ['Next',(_f,r)=>nextBooking.GET(r),(_f,r)=>nextBooking.POST(r),(_f,r)=>nextProvider.POST(r)],
 ['Main Worker',(f,r)=>nativeBookingNotesGet(f.db,r),(f,r)=>nativeBookingNotesPost(f.db,r),(f,r)=>nativeProviderTransactionsImport(f.db,r)],
]){
 test(runtime+' confirms valid multilingual booking notes without a duplicate save',async t=>{
  const notes='€'.repeat(2800)+' Processus de montage.'
  const f=fixture(t)
  const response=await saveNote(f,noteRequest({notes}))
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{saved:true,bookingId})
  assert.equal(mutations(f.log).length,1)
  assert.equal(mutations(f.log)[0].steps[0][1].internal_notes,notes+'\n'+auditLine)
 })
 test(runtime+' releases an unfinished booking save without attempting a write',async t=>{
  const f=fixture(t), parent=new AbortController()
  let started,close,cancelled=false,timer
  const editing=new Promise(resolve=>{started=resolve})
  const body=new ReadableStream({start(controller){close=()=>controller.close()},
   pull(){started()},cancel(){cancelled=true}},{highWaterMark:0})
  const pending=saveNote(f,new Request(origin+bookingPath,{
   method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},signal:parent.signal,body,duplex:'half',
  }))
  await editing
  parent.abort()
  const res=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
  clearTimeout(timer)
  if(!res){close();await pending}
  assert.ok(res)
  await error(res,400,'Invalid request')
  assert.equal(cancelled,true)
  assert.deepEqual(f.log,[])
 })
 test(runtime+' paginates actual booking search and distinguishes a missing list from an empty result',async t=>{
  const list=Array.from({length:26},(_,n)=>({id:id(n+10),artist_name:'Mock artist '+n,status:'negotiating'}))
  const f=fixture(t,{list})
  const response=await readNote(f,get(bookingPath,'?page=2&search=%20Mock%20'))
  assert.deepEqual(await response.json(),{bookings:list.slice(0,25),hasMore:true,page:2})
  assert.deepEqual(f.log[0].terminal,['range',50,75])
  assert.deepEqual(f.log[0].steps.slice(1),[
   ['neq','status','cancelled'],['ilike','artist_name','%Mock%'],
   ['order','artist_name',{ascending:true}],['order','id',{ascending:true}],
  ])
  const empty=fixture(t)
  assert.deepEqual(await (await readNote(empty,get(bookingPath))).json(),{bookings:[],hasMore:false,page:0})
  for(const options of [{list:null},{list:[null]},{list:[list[0],list[0]]},{listError:{code:'503'}}]){
   const failed=fixture(t,options)
   await error(await readNote(failed,get(bookingPath)),503,'Read failed')
  }
  const invalid=fixture(t)
  await error(await readNote(invalid,get(bookingPath,'?page=-1')),400,'Invalid search')
  assert.deepEqual(invalid.log,[])
 })
 test(runtime+' keeps confirmed booking notes when the optional history transport fails or stalls',async t=>{
  const target=get(bookingPath,'?bookingId='+bookingId)
  const rejected=fixture(t,{auditRejected:true})
  const result=await readNote(rejected,target)
  assert.deepEqual(await result.json(),{booking,audit:null})
  assert.deepEqual(mutations(rejected.log),[])
  const nativeTimeout=globalThis.setTimeout
  globalThis.setTimeout=(fn,ms,...args)=>nativeTimeout(fn,ms===2500?10:ms,...args)
  try{
   const stalled=fixture(t,{auditStalled:true})
   const response=await readNote(stalled,target)
   assert.deepEqual(await response.json(),{booking,audit:null})
   assert.equal(stalled.log[1].signal.aborted,true)
   assert.deepEqual(mutations(stalled.log),[])
  }finally{globalThis.setTimeout=nativeTimeout}
 })
 test(runtime+' shows only confirmed change history for the selected booking',async t=>{
  const target=get(bookingPath,'?bookingId='+bookingId)
  const audit={id:id(6),booking_id:bookingId,actor_id:null,changed_at:'2035-02-01T10:00:00Z',previous_length:1,new_length:2}
  const good=fixture(t,{audit:[{...audit,unused_field:'not part of the history'}]})
  assert.deepEqual(await (await readNote(good,target)).json(),{booking,audit:[audit]})
  assert.deepEqual(good.log[1].terminal,['limit',10])
  const identified={...audit,actor_id:actorId,changed_at:'2035-02-01T10:00:00.123456+00:00'}
  const knownActor=fixture(t,{audit:[identified]})
  assert.deepEqual(await (await readNote(knownActor,target)).json(),{booking,audit:[identified]})
  for(const rows of [
   [{...audit,booking_id:otherId}],[{...audit,changed_at:'2035-02-29T10:00:00Z'}],
   [{...audit,previous_length:-1}],[{...audit,previous_length:'1'}],[{...audit,previous_length:1.5}],
   [{...audit,new_length:-1}],[{...audit,new_length:1.5}],[{...audit,new_length:'2'}],[{...audit,actor_id:''}],
   [{...audit,id:''}],[[]],
   [audit,audit],[null],Array.from({length:11},(_,n)=>({...audit,id:id(10+n)})),
  ]){
   const f=fixture(t,{audit:rows})
   assert.deepEqual(await (await readNote(f,target)).json(),{booking,audit:null})
   assert.deepEqual(mutations(f.log),[])
  }
  const empty=fixture(t,{audit:[]})
  assert.deepEqual(await (await readNote(empty,target)).json(),{booking,audit:[]})
 })
 test(runtime+' keeps booking reads and save confirmations attached to the selected booking',async t=>{
  const incomplete=fixture(t,{audit:null})
  const response=await readNote(incomplete,get(bookingPath,'?bookingId='+bookingId))
  assert.deepEqual(await response.json(),{booking,audit:null})
  assert.deepEqual(incomplete.log[1].steps[1],['filter','booking_id','eq',bookingId])
  const unrelated=fixture(t,{booking:{...booking,id:otherId}})
  await error(await readNote(unrelated,get(bookingPath,'?bookingId='+bookingId)),500,'Read failed')
  await error(await saveNote(unrelated,noteRequest()),500,'Read failed')
  assert.equal(unrelated.log.length,2)
  assert.deepEqual(mutations(unrelated.log),[])
  const confirmed=fixture(t)
  assert.deepEqual(await (await saveNote(confirmed,noteRequest({bookingId:bookingId.toUpperCase()}))).json(),
   {saved:true,bookingId:bookingId.toUpperCase()})
  assert.equal(mutations(confirmed.log)[0].steps[0][1].internal_notes,'New note\n'+auditLine)
  const wrong=fixture(t,{updated:{id:otherId}})
  await error(await saveNote(wrong,noteRequest()),500,'Write failed')
  assert.equal(mutations(wrong.log).length,1)
  const stale=fixture(t)
  await error(await saveNote(stale,noteRequest({expectedNotes:'Outdated note'})),409,'Notes changed; refresh before saving')
  assert.deepEqual(mutations(stale.log),[])
  const disappeared=fixture(t,{updated:null})
  await error(await saveNote(disappeared,noteRequest()),409,'Notes changed; refresh before saving')
  assert.equal(mutations(disappeared.log).length,1)
 })
 test(runtime+' CSV upload releases the reader when the request stops, before any mapping read or import',async t=>{
  const f=fixture(t), parent=new AbortController()
  let started,close,cancellations=0,guard
  const editing=new Promise(resolve=>{started=resolve})
  const body=new ReadableStream({
   start(controller){close=()=>controller.close()},
   pull(){started()},
   cancel(){cancellations++},
  },{highWaterMark:0})
  const pending=importCsv(f,new Request(origin+providerPath,{
   method:'POST',headers:{Origin:origin,'Content-Type':'multipart/form-data; boundary=local-fixture'},
   signal:parent.signal,body,duplex:'half',
  }))
  await editing
  parent.abort()
  const response=await Promise.race([pending,new Promise(resolve=>{guard=setTimeout(()=>resolve(null),300)})])
  clearTimeout(guard)
  if(!response){close();await pending}
  assert.ok(response,'an abandoned upload must finish without waiting for the sender')
  await error(response,408,'upload_interrupted')
  assert.equal(cancellations,1)
  assert.deepEqual(f.log,[])
 })
 test(runtime+' CSV upload has a deadline even while the sender remains connected',async t=>{
  const f=fixture(t)
  let started,close,cancellations=0,guard
  const editing=new Promise(resolve=>{started=resolve})
  const body=new ReadableStream({
   start(controller){close=()=>controller.close()},
   pull(){started()},
   cancel(){cancellations++},
  },{highWaterMark:0})
  const realTimer=globalThis.setTimeout
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>realTimer(fn,ms===12_000?20:ms,...args))
  const pending=importCsv(f,new Request(origin+providerPath,{
   method:'POST',headers:{Origin:origin,'Content-Type':'multipart/form-data; boundary=local-fixture'},body,duplex:'half',
  }))
  await editing
  const response=await Promise.race([pending,new Promise(resolve=>{guard=realTimer(()=>resolve(null),300)})])
  clearTimeout(guard)
  if(!response){close();await pending}
  assert.ok(response)
  await error(response,408,'upload_interrupted')
  assert.equal(cancellations,1)
  assert.deepEqual(f.log,[])
 })
 test(runtime+' CSV import accepts only nonnegative counts accounting for every row and never repeats import',async t=>{
  for(const [receipt,status] of [
   [{inserted:1,skipped:0},200],[{inserted:0,skipped:1},200],[{inserted:-1,skipped:2},503],
   [{inserted:2,skipped:-1},503],[{inserted:1,skipped:1},503],[{inserted:1.5,skipped:0},503],[null,503],
  ]){
   const f=fixture(t,{receipt})
   const response=await importCsv(f,csvRequest())
   if(status===503)await error(response,status,'unexpected_import_result')
   else {
    assert.equal(response.status,status)
    assert.deepEqual(await response.json(),{result:receipt,preview:{paidCents:835,refundedCents:0,pendingCount:0}})
   }
   assert.deepEqual(mutations(f.log),[{name:'upt_import_admin_provider_transactions',input:{
    p_mapping:mappingId,p_rows:[{transactionId:'TX-01',category:'bar',saleReference:'SALE-01',
     status:'paid',amountCents:835,occurredAt:'2035-02-01T10:00:00.000Z'}],
   }}])
  }
 })
 test(runtime+' CSV import does not write when the mapping or rows cannot be confirmed',async t=>{
  for(const [opts,make,status,code] of [
   [{},()=>csvRequest(csv,'invalid'),422,'invalid_import'],
   [{},()=>csvRequest(csv,mappingId,'wrong.txt'),422,'invalid_import'],
   [{mapping:null},csvRequest,409,'mapping_inactive'],
   [{mappingError:{code:'503'}},csvRequest,503,'mapping_unavailable'],
   [{},()=>csvRequest(csv.replace('FIXTURE-EVENT','ANOThER-EVENT')),422,'invalid_rows'],
  ]){
   const f=fixture(t,opts)
   const response=await importCsv(f,make())
   assert.equal(response.status,status)
   assert.equal((await response.json()).error,code)
   assert.deepEqual(mutations(f.log),[])
  }
 })
 test(runtime+' CSV import requires the exact selected active mapping before submitting any rows',async t=>{
  const confirmed={id:mappingId,event_id:eventId,external_event_id:'FIXTURE-EVENT',provider:'eventpay',enabled:true}
  for(const field of [{id:otherId},{enabled:false},{event_id:'unconfirmed'},{external_event_id:null}]){
   const f=fixture(t,{mapping:{...confirmed,...field}})
   await error(await importCsv(f,csvRequest()),503,'mapping_unavailable')
   assert.deepEqual(mutations(f.log),[])
  }
 })
 test(runtime+' CSV import refuses two mapping choices or two files before accessing the ledger',async t=>{
  for(const field of ['mappingId','file']){
   const f=fixture(t),form=new FormData()
   form.set('mappingId',mappingId)
   form.set('file',new File([csv],'report.csv',{type:'text/csv'}))
   form.append(field,field==='mappingId'?otherId:new File([csv],'another.csv',{type:'text/csv'}))
   await error(await importCsv(f,post(providerPath,form,false)),422,'invalid_import')
   assert.deepEqual(f.log,[])
  }
 })
 for(const [stage,statusCode] of [['mapping','mapping_unavailable'],['receipt','unexpected_import_result']])
  for(const stop of ['timeout','navigation'])
   test(runtime+' CSV import stops a '+stage+' on '+stop+' and never replays it',async t=>{
    const entered=Promise.withResolvers(),reply=Promise.withResolvers(),parent=new AbortController()
    const f=fixture(t,stage==='mapping'?{mappingRead(signal,value){entered.resolve({signal});return reply.promise.then(()=>value)}}:
     {receiptRead(read,value){entered.resolve(read);return reply.promise.then(()=>value)}})
    if(stop==='timeout')t.mock.timers.enable({apis:['setTimeout']})
    const p=importCsv(f,csvRequest(csv,mappingId,'report.csv',parent.signal))
    let result
    const observed=p.then(response=>{result=response})
    try{
     const read=await entered.promise
     if(stop==='timeout')t.mock.timers.tick(8_000)
     else parent.abort()
     await new Promise(resolve=>setImmediate(resolve))
     assert.ok(result,'request must complete before the transport settles')
     await error(result,503,statusCode)
     assert.equal(read.signal.aborted,true)
     if(stage==='receipt')assert.equal(read.retry,false)
    }finally{reply.resolve();await observed;t.mock.timers.reset()}
    assert.equal(mutations(f.log).length,stage==='receipt'?1:0)
   })

}
test('Next Administration routes exercise authenticated delegation and ordinary denied access',async t=>{
 const allowed=fixture(t,{user:{...admin,isAdmin:false}})
 assert.equal((await nextBooking.GET(get(bookingPath))).status,200)
 assert.equal(allowed.log[0].name,'upt_my_portal_assignments')
 const denied=fixture(t,{user:{...admin,isAdmin:false},assignments:[],access:{ok:false,status:403}})
 await error(await nextBooking.GET(get(bookingPath)),403,'Forbidden')
 await error(await nextBooking.POST(noteRequest()),403,'Forbidden')
 await error(await nextProvider.GET(get(providerPath)),403,'access_denied')
 assert.equal(denied.log.every(x=>x.name==='upt_my_portal_assignments'),true)
 fixture(t,{user:null})
 await error(await nextBooking.GET(get(bookingPath)),401,'Unauthorized')
})
test('Next provider reports distinguish valid empty snapshots, temporary failures, and two CSV exports',async t=>{
 const f=fixture(t)
 const summary=await nextProvider.GET(get(providerPath))
 assert.equal(summary.headers.get('cache-control'),'private, no-store')
 const parsed=await summary.json()
 assert.equal(parsed.transactionCount,0)
 assert.equal(parsed.report.acceptedCount,0)
 for(const [name,filename] of [['net','provider-sales-reconciliation.csv'],['exceptions','provider-sales-exceptions.csv']]){
  const res=await nextProvider.GET(get(providerPath,'?export='+name))
  assert.equal(res.headers.get('content-disposition'),'attachment; filename="'+filename+'"')
  assert.match(res.headers.get('content-type'),/^text\/csv/)
  assert.ok((await res.text()).length>0)
 }
 for(const query of ['?export=wrong','?export=net&export=exceptions','?export=exceptions&export=exceptions','?export=net&export=']){
  const refused=await nextProvider.GET(get(providerPath,query))
  assert.equal(refused.headers.get('content-disposition'),null)
  await error(refused,400,'invalid_export')
 }
 assert.deepEqual(f.log,[{snapshot:true},{snapshot:true},{snapshot:true}])
 fixture(t,{snapshot:null})
 await error(await nextProvider.GET(get(providerPath)),503,'reconciliation_unavailable_or_too_large')
 fixture(t,{snapshot:[{id:'unconfirmed'}]})
 await error(await nextProvider.GET(get(providerPath)),503,'invalid_reconciliation_data')
})

test('original provider report and import forward their exact request lifetime before reading or writing',async t=>{
 const checks=[]
 const f=fixture(t,{access:{ok:false,status:503},onProviderAccess:signal=>checks.push(signal)})
 const incoming=[
  get(providerPath,'?export=net'),
  csvRequest(csv,mappingId,'report.csv',new AbortController().signal),
 ]
 await error(await nextProvider.GET(incoming[0]),503,'access_denied')
 await error(await nextProvider.POST(incoming[1]),503,'access_denied')
 assert.deepEqual(checks,incoming.map(request=>request.signal))
 assert.deepEqual(f.log,[])
})

test('original provider report never serializes a malformed transaction status with or without CSV',async t=>{
 const row={id:otherId,event_id:eventId,provider:'eventpay',transaction_id:'FIXTURE-01',
  category:'bar',sale_reference:null,status:['paid'],amount_cents:500,currency:'EUR',occurred_at:'2035-02-01T10:00:00Z'}
 fixture(t,{snapshot:[row]})
 for(const search of ['', '?export=net', '?export=exceptions']){
  const response=await nextProvider.GET(get(providerPath,search))
  assert.equal(response.headers.get('content-disposition'),null)
  await error(response,503,'invalid_reconciliation_data')
 }
})

test('Main booking notes distinguish an unavailable selected record from an absent or closed booking',async t=>{
 const target=get(bookingPath,'?bookingId='+bookingId)
 for(const [options,status,message] of [
  [{booking:null},404,'Not found'],
  [{bookingError:{code:'57014'}},500,'Read failed'],
  [{bookingRead:()=>Promise.reject(Error('Fixture connection lost'))},503,'Read unavailable'],
 ]){
  const f=fixture(t,options)
  await error(await nativeBookingNotesGet(f.db,target),status,message)
  await error(await nativeBookingNotesPost(f.db,noteRequest()),status,message)
  assert.deepEqual(f.log.map(entry=>entry.table),['admin_artist_bookings','admin_artist_bookings'])
  assert.deepEqual(mutations(f.log),[])
 }
 const invalid=fixture(t)
 await error(await nativeBookingNotesGet(invalid.db,get(bookingPath,'?bookingId=undefined')),400,'Invalid booking')
 assert.deepEqual(invalid.log,[])
})

test('Main booking-note edit preserves the recorded communication and respects closed or rejected work',async t=>{
 for(const [options,patch,status,message,writes] of [
  [{booking:{...booking,status:'cancelled'}},{},409,'Cancelled booking is locked',0],
  [{},{notes:'a'.repeat(5000)},400,'Notes too long',0],
  [{updatedError:{code:'23514'}},{},500,'Write failed',1],
  [{updateRead:()=>Promise.reject(Error('Fixture lost acknowledgement'))},{},503,'Write not confirmed',1],
 ]){
  const f=fixture(t,options)
  await error(await nativeBookingNotesPost(f.db,noteRequest(patch)),status,message)
  assert.equal(mutations(f.log).length,writes)
  if(writes)assert.equal(mutations(f.log)[0].steps[0][1].internal_notes,'New note\n'+auditLine)
 }
})

test('Main booking-note draft creation, clearing and unchanged saves require the original null or text revision',async t=>{
 for(const [previous,notes,expected,writes] of [
  [null,'',null,0],
  [null,' First note ','First note',1],
  ['Prior note','',null,1],
  ['Same note',' Same note ','Same note',0],
 ]){
  const f=fixture(t,{booking:{...booking,internal_notes:previous}})
  const response=await nativeBookingNotesPost(f.db,noteRequest({expectedNotes:previous,notes}))
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),writes?{saved:true,bookingId}:{saved:false,unchanged:true,bookingId})
  const pending=mutations(f.log)
  assert.equal(pending.length,writes)
  if(writes){
   assert.equal(pending[0].steps[0][1].internal_notes,expected)
   assert.ok(pending[0].steps.some(([method,key,value])=>method===(previous===null?'is':'eq')&&key==='internal_notes'&&value===previous))
  }
 }
})

test('Main booking-note timeout leaves an unconfirmed draft without applying a late receipt or replay',async t=>{
 const submitted=Promise.withResolvers(),release=Promise.withResolvers()
 const f=fixture(t,{updateRead(signal,value){submitted.resolve(signal);return release.promise.then(()=>value)}})
 t.mock.timers.enable({apis:['setTimeout']})
 const pending=nativeBookingNotesPost(f.db,noteRequest())
 try{
  const signal=await submitted.promise
  assert.equal(signal.aborted,false)
  t.mock.timers.tick(6500)
  await error(await pending,503,'Write not confirmed')
  assert.equal(signal.aborted,true)
 }finally{release.resolve();await pending;t.mock.timers.reset()}
 assert.equal(mutations(f.log).length,1)
 const refreshed=fixture(t,{booking:{...booking,internal_notes:'New note\n'+auditLine}})
 const response=await nativeBookingNotesPost(refreshed.db,noteRequest({expectedNotes:'New note\n'+auditLine,notes:'New note'}))
 assert.deepEqual(await response.json(),{saved:false,unchanged:true,bookingId})
 assert.deepEqual(mutations(refreshed.log),[])
})

for(const [method,run] of [
 ['read',()=>nextBooking.GET(get(bookingPath,'?bookingId='+bookingId))],
 ['save',()=>nextBooking.POST(noteRequest())],
]){
 for(const [label,options,status,message] of [
  ['not found',{booking:null},404,'Not found'],
  ['lookup rejected',{bookingError:{code:'57014'}},500,'Read failed'],
  ['lookup unavailable',{bookingRead:()=>Promise.reject(Error('Synthetic transport failure'))},503,'Read unavailable'],
  ['account awaiting approval',{user:{...admin,approved:false}},403,'Forbidden'],
  ['blocked account',{user:{...admin,account_blocked:true}},403,'Forbidden'],
  ['no Administration assignment',{user:{...admin,isAdmin:false},assignments:[]},403,'Forbidden'],
 ])test('original booking-note '+method+' distinguishes '+label+' without subsequent operations',async t=>{
  const f=fixture(t,options)
  await error(await run(),status,message)
  assert.deepEqual(mutations(f.log),[])
  if(status===403)assert.equal(f.log.some(x=>x.table==='admin_artist_bookings'),false)
  else assert.equal(f.log.filter(x=>x.table==='admin_artist_bookings').length,1)
  assert.equal(f.log.some(x=>x.table==='admin_artist_booking_note_audit'),false)
 })
}

test('original booking-note list rejects an invalid selected ID and an empty normalized search',async t=>{
 for(const [query,message] of [['?bookingId=undefined','Invalid booking'],['?search=%20%25%20','Invalid search']]){
  const f=fixture(t)
  await error(await nextBooking.GET(get(bookingPath,query)),400,message)
  assert.deepEqual(f.log,[])
 }
})

for(const [label,options,body,status,message]of [
 ['cancelled dossier',{booking:{...booking,status:'cancelled'}},{},409,'Cancelled booking is locked'],
 ['audit retained beyond note limit',{}, {notes:'a'.repeat(5000)},400,'Notes too long'],
 ['attempted audit rewrite',{}, {notes:auditLine+' revised'},400,'Communication history is immutable'],
 ['lost write acknowledgement',{updateRead:()=>Promise.reject(Error('Synthetic transport failure'))},{},503,'Write not confirmed'],
 ['rejected write acknowledgement',{updatedError:{code:'23514'}},{},500,'Write failed'],
])test('original booking-note editing handles '+label+' without replay',async t=>{
 const f=fixture(t,options)
 await error(await nextBooking.POST(noteRequest(body)),status,message)
 assert.equal(mutations(f.log).length,label.includes('acknowledgement')?1:0)
})

test('original unchanged booking notes do not write, whereas clearing a saved note stores null',async t=>{
 const empty={...booking,internal_notes:null}
 const a=fixture(t,{booking:empty})
 assert.deepEqual(await (await nextBooking.POST(noteRequest({expectedNotes:null,notes:''}))).json(),
  {saved:false,unchanged:true,bookingId})
 assert.deepEqual(mutations(a.log),[])
 const b=fixture(t,{booking:{...booking,internal_notes:'Earlier note'}})
 assert.deepEqual(await (await nextBooking.POST(noteRequest({expectedNotes:'Earlier note',notes:''}))).json(),
  {saved:true,bookingId})
 const [write]=mutations(b.log)
 assert.equal(write.steps[0][1].internal_notes,null)
 assert.ok(write.steps.some(x=>x[0]==='eq'&&x[1]==='internal_notes'&&x[2]==='Earlier note'))
 const c=fixture(t,{booking:empty})
 assert.deepEqual(await (await nextBooking.POST(noteRequest({expectedNotes:null,notes:'New note'}))).json(),
  {saved:true,bookingId})
 const [created]=mutations(c.log)
 assert.ok(created.steps.some(x=>x[0]==='is'&&x[1]==='internal_notes'&&x[2]===null))
})

test('original booking-note writes require an active session and the office form origin',async t=>{
 const expired=fixture(t,{user:null})
 await error(await nextBooking.POST(noteRequest()),401,'Unauthorized')
 assert.deepEqual(expired.log,[])
 const f=fixture(t)
 const valid=noteRequest()
 const headers=new Headers(valid.headers)
 headers.set('Origin','https://unrelated.fixture.invalid')
 const unrelated=new Request(valid,{headers})
 await error(await nextBooking.POST(unrelated),403,'Forbidden')
 assert.deepEqual(f.log,[])
})

test('original booking-note access denies an unavailable Administration grant rather than assuming it',async t=>{
 const user={...admin,isAdmin:false}
 for(const run of [
  ()=>nextBooking.GET(get(bookingPath,'?bookingId='+bookingId)),
  ()=>nextBooking.POST(noteRequest()),
 ]){
  const f=fixture(t,{user,assignmentsError:{code:'57014'}})
  await error(await run(),403,'Forbidden')
  assert.deepEqual(f.log,[{name:'upt_my_portal_assignments',input:undefined}])
 }
})
