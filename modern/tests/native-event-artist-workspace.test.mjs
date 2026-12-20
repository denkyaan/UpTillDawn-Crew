import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {eventArtistFormEvent,eventArtistId,eventArtistWorkspacePath,eventArtistWorkspaceSelection} from '../../lib/events/event-artist-workspace.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const event='13cfba2c-e2b4-40a8-962a-0c8735f7c3d8', other='44eb1535-2563-4329-b311-2d18aa292edf'
const booking='4339414c-9d8e-40a8-949a-93c22adb9fec', actor='5d2d7ee4-2747-477b-9ff7-68c68bebc885'
const create='app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking'

test('artist navigation stays at the exact Admin event and denies invalid explicit routes',()=>{
 assert.equal(eventArtistId(event.toUpperCase()),event)
 assert.equal(eventArtistWorkspacePath(event,{view:'agreement',bookingId:booking}),'/events/'+event+'/command?artists=agreement&booking='+booking)
 assert.deepEqual(eventArtistWorkspaceSelection({artists:'agreement',booking}),{view:'agreement',bookingId:booking})
 assert.deepEqual(eventArtistWorkspaceSelection({artists:'signing',booking,version:other}),{view:'signing',bookingId:booking,versionId:other})
 assert.equal(eventArtistWorkspaceSelection(undefined),null)
 for(const params of [{artists:['list','list']},{artists:'agreement',booking:['same','different']},{artists:'agreement',booking:'https://example.invalid'},{artists:'list',booking},{artists:'new',version:other},{artists:'signing',booking}])
  assert.equal(eventArtistWorkspaceSelection(params),false)
 assert.throws(()=>eventArtistWorkspacePath('https://example.invalid',{view:'list'}))
 const form=new FormData()
 assert.equal(eventArtistFormEvent(form),null)
 form.append('admin_artist_event',event);form.append('admin_artist_event',event)
 assert.throws(()=>eventArtistFormEvent(form))
})

test('all artist subviews round-trip to the same event, booking and signing version',()=>{
 const choices=[
  {view:'list'},{view:'new'},
  ...['booking','agreement','notes','contacts'].map(view=>({view,bookingId:booking})),
  {view:'signing',bookingId:booking,versionId:other},
 ]
 for(const choice of choices){
  const upper={...choice}
  if(upper.bookingId)upper.bookingId=upper.bookingId.toUpperCase()
  if(upper.versionId)upper.versionId=upper.versionId.toUpperCase()
  const url=new URL(eventArtistWorkspacePath(event.toUpperCase(),upper),MAIN_ORIGIN)
  assert.equal(url.pathname,'/events/'+event+'/command')
  assert.deepEqual(eventArtistWorkspaceSelection(Object.fromEntries(url.searchParams)),choice)
 }
 assert.throws(()=>eventArtistWorkspacePath(event,{view:'contacts',bookingId:'unavailable'}),/Invalid artist workspace booking/)
 assert.throws(()=>eventArtistWorkspacePath(event,{view:'signing',bookingId:booking,versionId:'unavailable'}),/Invalid artist workspace version/)
})

for(const variant of ['admin','owner','ordinary-office','unsigned-admin','wrong-event','hidden-event','wrong-event-response','duplicate','legacy-office','admin-register','admin-contract-register','office-claims-register','staff-mode-register']){
 test('signed creation in Admin artist workspace: '+variant,async()=>{
  const scope=variant==='wrong-event'?other:event
  const role=['ordinary-office','legacy-office','owner','office-claims-register'].includes(variant)?'staff':'admin'
  const is_owner=variant==='owner'
  const checks=[]
  let savedId
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async(name)=>{
    if(name==='upt_current_session_context')return {data:[{
     id:actor,approved:true,account_blocked:false,is_owner,role,effective_role:variant==="staff-mode-register"?"staff":role
    }],error:null}
    if(name==='upt_is_admin')return {data:variant!=='unsigned-admin',error:null}
    assert.equal(name,'upt_my_portal_assignments')
    return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
   },
   from(table){
    checks.push(table)
    if(table==='events')return {select:()=>({eq:(name,id)=>({maybeSingle:async()=>{
     assert.equal(name,'id');assert.equal(id,event)
     return {data:variant==='hidden-event'?null:{id:variant==='wrong-event-response'?other:event},error:null}
    }})})}
    if(table==='admin_artist_bookings'){
     const q={
      insert(row){savedId=row.id;assert.match(savedId,/^[a-f0-9-]{36}$/);assert.equal(row.event_id,event);assert.equal(row.status,'enquiry');return q},
      select(field){assert.equal(field,'id');return q},
      retry(enabled){assert.equal(enabled,false);return q},
      abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
      async maybeSingle(){return {data:{id:savedId},error:null}},
     }
     return q
    }
    throw Error('unexpected relation '+table)
   }
  }
  const fd=new FormData()
  for(const [k,v] of Object.entries({artist_name:'Synthetic',event_id:event.toUpperCase(),contract_context:'1'}))fd.set(k,v)
  if(variant.endsWith('-register'))fd.set('admin_artist_register','admin')
  else if(variant!=='legacy-office')fd.set('admin_artist_event',scope)
  if(variant==='admin-register')fd.delete('contract_context')
  if(variant==='duplicate')fd.append('admin_artist_event',scope)
  const body=new FormData();body.set('_id',create);body.set('_args',JSON.stringify(encode([fd],body)))
  const reply=await finalAdminDetailsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),db,create)
  const valid=['admin','owner','legacy-office','admin-register','admin-contract-register'].includes(variant)
  assert.equal(reply.status,valid?200:422)
  assert.deepEqual(checks,valid?['events','admin_artist_bookings']:['hidden-event','wrong-event-response'].includes(variant)?['events']:[])
  if(valid)assert.deepEqual(await reply.json(),{redirect:variant==='admin-register'?'/admin/management/artists':variant==='legacy-office'?'/portals/administration/modules/artists/'+savedId+'/agreement':'/events/'+event+'/command?artists=agreement&booking='+savedId})
 })
}

const {finalAgreementsResponse,finalAgreementsActionIds}=await import('../src/api/native-final-agreements-actions.ts')
for(const action of finalAgreementsActionIds)test('foreign event never reaches the contract operation: '+action.split('#')[1],async()=>{
 const reads=[]
 let checkedScope=false
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async name=>name==='upt_current_session_context'?{data:[{id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}],error:null}:{data:true,error:null},
  from(table){
   reads.push(table)
   const predicates=[]
   const query={select:()=>query,eq:(key,value)=>{predicates.push([key,value]);return query},
    retry(flag){assert.equal(flag,false);return query},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},
    maybeSingle:async()=>{assert.deepEqual(predicates,[['id',booking],['event_id',other]]);checkedScope=true;return {data:{id:booking,event_id:event},error:null}}}
   return query
  }
 }
 const fd=new FormData()
 for(const [k,v] of Object.entries({id:booking,booking_id:booking,version_id:event,request_id:event,version:'1',recipient_email:'fixture@example.invalid',admin_artist_event:other}))fd.set(k,v)
 if(action.endsWith('#saveTerms')){
  fd.set('terms_revision','2030-01-01T10:00:00Z')
  for(const field of ['payment_terms','cancellation_terms','liability_terms','governing_law'])fd.set('agreement_'+field,'')
 }
 const body=new FormData();body.set('_id',action);body.set('_args',JSON.stringify(encode([fd],body)))
 const result=await finalAgreementsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),db,action)
 assert.equal(result.status,422)
 assert.deepEqual(reads,['admin_artist_bookings'])
 assert.equal(checkedScope,true)
})

for(const [action,formValues,fromExpected,success] of [
 ['recordCommunication',{id:booking,kind:'email_sent',details:'QA communication noted'},['admin_artist_bookings','admin_artist_booking_communications'],'booking'],
 ['updateBooking',{id:booking,status:'negotiating',rider_notes:'QA rider'},['admin_artist_bookings','admin_artist_bookings'],'booking'],
 ['addCounterparty',{name:'QA contact',kind:'supplier',admin_artist_booking:booking},['admin_artist_bookings','admin_counterparties'],'contacts'],
 ['updateCounterparty',{id:other,name:'QA contact',kind:'supplier',admin_artist_booking:booking,return_q:'QA contact',return_kind:'supplier',return_page:'2'},['admin_artist_bookings','admin_counterparties'],'contacts'],
])for(const valid of [true,false]){
 test('Admin event scope for '+action+' ('+(valid?'allowed':'denied')+')',async()=>{
  const uid=valid?event:other
  const tables=[]
  let confirmedNote
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async name=>name==='upt_current_session_context'?{data:[{id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}],error:null}:{data:true,error:null},
   from(table){
    tables.push(table)
    const conditions={}
    let insertedId
    const checked=async()=>{
     if(table==='admin_artist_bookings'){
      assert.equal(conditions.id,booking);assert.equal(conditions.event_id,uid)
      if(!valid)return {data:null,error:null}
      return {data:{id:booking,event_id:event,status:'enquiry',internal_notes:null,follow_up_at:null},error:null}
     }
     if(table==='admin_artist_booking_communications'){
      assert.match(insertedId,/^[a-f0-9-]{36}$/)
      confirmedNote=insertedId
      return {data:{id:insertedId},error:null}
     }
     assert.equal(table,'admin_counterparties')
     if(action==='addCounterparty')assert.match(insertedId,/^[a-f0-9-]{36}$/)
     else assert.equal(conditions.id,other)
     return {data:{id:insertedId??other},error:null}
    }
    const query={select:()=>query,eq:(key,value)=>{conditions[key]=value;return query},
     is:()=>query,maybeSingle:checked,single:checked,update:()=>query,
     insert:fields=>{insertedId=fields.id;return query},
     retry:enabled=>{assert.equal(enabled,false);return query},
     abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return query}}
    return query
   }
  }
  const route=success==='contacts'?'counterparties':'modules/artists/[id]'
  const endpoint='app/(app)/portals/administration/'+route+'/page.tsx#'+action
  const fd=new FormData()
  for(const [k,v] of Object.entries({...formValues,admin_artist_event:uid}))fd.set(k,v)
  const body=new FormData();body.set('_id',endpoint);body.set('_args',JSON.stringify(encode([fd],body)))
  const result=await finalAdminDetailsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),db,endpoint)
  assert.equal(result.status,valid?200:422)
  assert.deepEqual(tables,valid?fromExpected:['admin_artist_bookings'])
  if(valid)assert.deepEqual(await result.json(),{redirect:'/events/'+event+'/command?artists='+success+'&booking='+booking+
   (action==='updateCounterparty'?'&q=QA+contact&kind=supplier&page=2':action==='recordCommunication'?'&communicationSaved='+confirmedNote:'')})
 })
}

for(const action of ['addCounterparty','updateCounterparty'])for(const variant of ['admin','office','office-claims-admin','admin-in-staff-mode']){
 test('Counterparty '+action+' keeps the authenticated workspace: '+variant,async()=>{
  const isAdmin=variant==='admin'||variant==='admin-in-staff-mode'
  const role=isAdmin?'admin':'staff'
  const user={id:actor,approved:true,account_blocked:false,is_owner:false,role,effective_role:variant==='admin'?'admin':'staff'}
  const tables=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async name=>({data:name==='upt_current_session_context'?[user]:name==='upt_is_admin'?isAdmin:
    [{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}),
   from(table){
    tables.push(table)
    let insertedId
    const q={update:()=>q,select:()=>q,eq:(key,id)=>{assert.equal(key,'id');assert.equal(id,other);return q},
     maybeSingle:async()=>({data:{id:insertedId??other},error:null}),
     insert:fields=>{assert.match(fields.id,/^[a-f0-9-]{36}$/);insertedId=fields.id;return q},
     retry:enabled=>{assert.equal(enabled,false);return q},
     abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return q}}
    return q
   }
  }
  const endpoint='app/(app)/portals/administration/counterparties/page.tsx#'+action
  const fd=new FormData()
  for(const [k,v] of Object.entries({id:other,name:'QA contact',kind:'supplier',return_kind:'supplier',return_q:'QA contact',return_page:'2'}))fd.set(k,v)
  if(variant!=='office')fd.set('admin_counterparty_workspace','admin')
  const body=new FormData();body.set('_id',endpoint);body.set('_args',JSON.stringify(encode([fd],body)))
  const result=await finalAdminDetailsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),db,endpoint)
  const allowed=variant==='admin'||variant==='office'
  assert.equal(result.status,allowed?200:422)
  assert.deepEqual(tables,allowed?['admin_counterparties']:[])
  if(allowed)assert.deepEqual(await result.json(),{redirect:(variant==='admin'?'/admin/management/counterparties':'/portals/administration/counterparties')+
   (action==='updateCounterparty'?'?q=QA+contact&kind=supplier&page=2':'')})
 })
}

test('native artist follow-up acknowledges exactly one note and protects a reminder another user rescheduled',async t=>{
 const scheduled='2027-01-02T13:00:00Z'
 const endpoint='app/(app)/portals/administration/modules/artists/[id]/page.tsx#recordCommunication'
 for(const mode of ['follow-up','wrong-event','wrong-note','missing-note','rescheduled','wrong-clear-row','uncleared-receipt','clear-error','unconfirmed-read','unconfirmed-reminder'])await t.test(mode,async()=>{
  const calls=[]
  let note
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async name=>name==='upt_current_session_context'?{data:[{id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}],error:null}:{data:true,error:null},
   from(table){
    let action='read'
    const filters=[]
    const reply=async()=>{
     calls.push([action,table,filters])
     if(action==='read')return {data:{id:booking,event_id:mode==='wrong-event'?other:event,status:'negotiating',follow_up_at:scheduled},error:mode==='unconfirmed-read'?undefined:null}
     if(action==='insert')return {data:mode==='missing-note'?null:{id:mode==='wrong-note'?other:note.id},error:null}
     return {data:mode==='rescheduled'?null:{id:mode==='wrong-clear-row'?other:booking,follow_up_at:mode==='uncleared-receipt'?scheduled:null},error:mode==='clear-error'?{code:'unavailable'}:mode==='unconfirmed-reminder'?undefined:null}
    }
    const query={
     select:()=>query,eq:(key,value)=>{filters.push([key,value]);return query},
     in:(key,value)=>{filters.push([key,value]);return query},
     insert:value=>{action='insert';note=value;return query},
     update:value=>{action='clear';assert.equal(value.follow_up_at,null);return query},
     retry:enabled=>{assert.equal(enabled,false);return query},
     abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return query},
     maybeSingle:reply,then:(resolve,reject)=>reply().then(resolve,reject),
    }
    return query
   }
  }
  const fd=new FormData()
  for(const [k,v] of Object.entries({id:booking,admin_artist_event:event,kind:'follow_up',details:'Fixture note only'}))fd.set(k,v)
  const body=new FormData();body.set('_id',endpoint);body.set('_args',JSON.stringify(encode([fd],body)))
  const result=await finalAdminDetailsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
   headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),db,endpoint)
  const reminderUnavailable=['rescheduled','wrong-clear-row','uncleared-receipt','clear-error','unconfirmed-reminder'].includes(mode)
  const success=reminderUnavailable||['follow-up','rescheduled'].includes(mode)
  const rejected=['wrong-event','unconfirmed-read'].includes(mode)
  assert.equal(result.status,success?200:rejected?422:409)
  if(success)assert.deepEqual(await result.json(),{redirect:'/events/'+event+'/command?artists=booking&booking='+booking+'&communicationSaved='+note.id+(reminderUnavailable?'&reminderUnconfirmed=1':'')})
  else if(!rejected)assert.equal((await result.json()).code,'platform_operation_unknown')
  if(!rejected){
   assert.match(note.id,/^[a-f0-9-]{36}$/)
   assert.equal(note.booking_id,booking)
  }
  assert.deepEqual(calls,[
   ['read','admin_artist_bookings',[['id',booking],['event_id',event]]],
   ...(rejected?[]:[['insert','admin_artist_booking_communications',[]]]),
   ...(['follow-up','rescheduled','wrong-clear-row','uncleared-receipt','clear-error','unconfirmed-reminder'].includes(mode)?[['clear','admin_artist_bookings',[['id',booking],['follow_up_at',scheduled],['status',['enquiry','negotiating']],['event_id',event]]]]:[])
  ])
 })
})

for(const action of ['addCounterparty','updateCounterparty'])for(const cancel of [false,true]){
 test('Worker '+action+' does not write after a '+(cancel?'cancelled':'timed-out')+' booking read',async t=>{
  const started=Promise.withResolvers(),late=Promise.withResolvers(),parent=new AbortController()
  const endpoint='app/(app)/portals/administration/counterparties/page.tsx#'+action
  const tables=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async name=>({data:name==='upt_current_session_context'?[{id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}]:true,error:null}),
   from(table){
    tables.push(table)
    assert.equal(table,'admin_artist_bookings')
    const filters={}
    let signal
    const q={select:()=>q,eq:(key,value)=>{filters[key]=value;return q},
     retry:enabled=>{assert.equal(enabled,false);return q},
     abortSignal:value=>{signal=value;return q},
     maybeSingle:()=>{
      assert.deepEqual(filters,{id:booking,event_id:event})
      started.resolve(signal)
      return late.promise
     }}
    return q
   },
  }
  const fd=new FormData()
  for(const [key,value] of Object.entries({id:other,name:'QA contact',kind:'supplier',admin_artist_event:event,admin_artist_booking:booking}))fd.set(key,value)
  const body=new FormData();body.set('_id',endpoint);body.set('_args',JSON.stringify(encode([fd],body)))
  const req=new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body,signal:parent.signal})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const result=finalAdminDetailsResponse(req,db,endpoint)
   const transport=await started.promise
   if(cancel)parent.abort();else t.mock.timers.tick(3500)
   assert.equal((await result).status,422)
   assert.equal(transport.aborted,true)
   late.resolve({data:{id:booking,event_id:event},error:null})
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(tables,['admin_artist_bookings'])
  }finally{late.resolve();t.mock.timers.reset()}
 })
}

test('Worker artist communication writes one local history entry and only clears a due reminder when the booking still needs follow-up',async()=>{
 const endpoint='app/(app)/portals/administration/modules/artists/[id]/page.tsx#recordCommunication'
 const reminder='2028-07-14T13:00:00Z'
 for(const kind of ['email_sent','reply_received','follow_up']){
  for(const status of ['enquiry','negotiating','confirmed','cancelled']){
   for(const scheduled of [null,reminder]){
    const writes=[],reads=[]
    const row={id:booking,event_id:event,status,follow_up_at:scheduled}
    const db={
     auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
     rpc:async name=>{
      if(name==='upt_current_session_context')return {data:[{
       id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin',
      }],error:null}
      assert.equal(name,'upt_is_admin')
      return {data:true,error:null}
     },
     from(table){
      let payload,operation='read'
      const filters=[]
      const q={
       select(){return q},
       eq(key,value){filters.push([key,value]);return q},
       in(key,values){filters.push([key,values]);return q},
       insert(value){operation='insert';payload=value;return q},
       update(value){operation='clear';payload=value;return q},
       retry(value){assert.equal(value,false);return q},
       abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
       async maybeSingle(){
        if(operation==='read'){
         reads.push([table,filters])
         return {data:row,error:null}
        }
        writes.push([operation,table,payload,filters])
        return {data:operation==='insert'?{id:payload.id}:{id:booking,follow_up_at:null},error:null}
       },
      }
      return q
     },
    }
    const form=new FormData()
    for(const [key,value] of Object.entries({id:booking,admin_artist_event:event,kind,details:'  Fictional contact note  '}))form.set(key,value)
    const body=new FormData()
    body.set('_id',endpoint)
    body.set('_args',JSON.stringify(encode([form],body)))
    const request=new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
     headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
    const response=await finalAdminDetailsResponse(request,db,endpoint)
    assert.equal(response.status,200,JSON.stringify([kind,status,scheduled]))
    const shouldClear=kind==='follow_up'&&scheduled!==null&&['enquiry','negotiating'].includes(status)
    assert.deepEqual(reads,[['admin_artist_bookings',[['id',booking],['event_id',event]]]])
    assert.equal(writes.length,shouldClear?2:1)
    const [note]=writes
    const saved=note[2].id
    assert.match(saved,/^[a-f0-9-]{36}$/)
    assert.deepEqual(note,['insert','admin_artist_booking_communications',{id:saved,booking_id:booking,kind,details:'Fictional contact note'},[]])
    assert.deepEqual(await response.json(),{redirect:eventArtistWorkspacePath(event,{view:'booking',bookingId:booking})+'&communicationSaved='+saved})
    if(shouldClear){
     const [operation,table,payload,filters]=writes[1]
     assert.equal(operation,'clear')
     assert.equal(table,'admin_artist_bookings')
     assert.equal(payload.follow_up_at,null)
     assert.deepEqual(filters,[['id',booking],['follow_up_at',scheduled],['status',['enquiry','negotiating']],['event_id',event]])
    }
   }
  }
 }
})

test('office booking notes cannot save an attachment name or the first of conflicting form values',async()=>{
 const endpoint='app/(app)/portals/administration/modules/artists/[id]/page.tsx#recordCommunication'
 for(const destination of ['administration','event']){
  const reads=[],writes=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async name=>name==='upt_current_session_context'?{data:[{id:actor,approved:true,
    account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}],error:null}:{data:true,error:null},
   from(table){
    let payload
    const filters=[]
    const q={select:()=>q,eq:(key,value)=>{filters.push([key,value]);return q},
     retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     insert(value){payload=value;return q},
     async maybeSingle(){
      if(payload){writes.push([table,payload]);return {data:{id:payload.id},error:null}}
      reads.push([table,filters])
      return {data:{id:booking,event_id:event,status:'negotiating',follow_up_at:null},error:null}
     },
    }
    return q
   },
  }
  const submit=(mutate=()=>{})=>{
   const form=new FormData()
   for(const [key,value] of Object.entries({id:booking,kind:'reply_received',details:'  Agreed to arrival time  ',
    ...(destination==='event'?{admin_artist_event:event}:{})}))form.set(key,value)
   mutate(form)
   const body=new FormData();body.set('_id',endpoint);body.set('_args',JSON.stringify(encode([form],body)))
   return finalAdminDetailsResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
    headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body}),db,endpoint)
  }
  for(const [field,proper] of [['id',other],['kind','follow_up'],['details','A contradictory note']]){
   const mixed=await submit(form=>form.append(field,proper))
   assert.equal(mixed.status,422,field)
   const file=await submit(form=>form.set(field,new File(['exported office notes'],'notes.txt')))
   assert.equal(file.status,422,field)
  }
  assert.deepEqual(reads,[])
  assert.deepEqual(writes,[])
  const accepted=await submit()
  assert.equal(accepted.status,200)
  assert.deepEqual(reads,[['admin_artist_bookings',[['id',booking],...(destination==='event'?[['event_id',event]]:[])]]])
  assert.equal(writes.length,1)
  const saved=writes[0][1].id
  assert.deepEqual(writes,[['admin_artist_booking_communications',{id:saved,booking_id:booking,
   kind:'reply_received',details:'Agreed to arrival time'}]])
  const landing=destination==='event'?eventArtistWorkspacePath(event,{view:'booking',bookingId:booking})+'&':
   '/portals/administration/modules/artists/'+booking+'?'
  assert.deepEqual(await accepted.json(),{redirect:landing+'communicationSaved='+saved})
 }
})
