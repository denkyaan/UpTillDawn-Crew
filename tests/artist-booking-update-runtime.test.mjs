import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const fixtureName='globalThis.__artistBookingUpdateFixture'
const imports={
 'server-only':'export {}',
 'next/cache':'export const revalidatePath=(...a)=>'+fixtureName+'.revalidate(...a)',
 'next/navigation':"export function redirect(location){throw Object.assign(Error('fixture redirect'),{location})} export function notFound(){throw Error('fixture not found')}",
 '@/lib/actions/auth':'export const getCurrentUser=()=>'+fixtureName+'.operator',
 '@/lib/administration/page-access':'export const administrationPageAccess=(...a)=>'+fixtureName+'.access(...a)',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {updateBooking,recordCommunication}=await import('../lib/migration/generated/app___app___portals__administration__modules__artists___id___page.ts').finally(()=>hook.deregister())

const id='40000000-0000-4000-8000-000000000001',other='40000000-0000-4000-8000-000000000002',event='40000000-0000-4000-8000-000000000003'
const base='/portals/administration/modules/artists'
const history='[2026-12-01T10:00:00Z] [email_sent] ['+other+'] Existing contact log'
const earlier={id,event_id:event,status:'enquiry',internal_notes:'Earlier note\n'+history,agency_contact_id:null,performance_at:null,fee_amount:null,updated_at:'2026-12-01T10:00:00Z',follow_up_at:null}
function fixture(t,{source=earlier,receipt={id},eventScoped=false,operator={realIsAdmin:true},status='negotiating',
 readError=false,agency=null,agencyError=null,accessStatus,values:changes={}}={}){
 const reads=[],writes=[],revalidations=[],agencyReads=[]
 const db={from(table){
  if(table==='admin_counterparties'){
   const q={select:()=>q,eq(key,value){assert.equal(key,'id');agencyReads.push(value);return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    maybeSingle:async()=>({data:agency,error:agencyError})}
   return q
  }
  assert.equal(table,'admin_artist_bookings')
  function query(payload){
   const filters=[]
   const q={
    eq(key,value){filters.push([key,value]);return q},
    is(key,value){assert.equal(value,null);return q.eq(key,null)},
    select(){return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    async single(){
     if(payload){writes.push({payload,filters});return {data:receipt,error:null}}
     reads.push(filters)
     return {data:source,error:readError?{code:'unavailable'}:null}
    },
    maybeSingle(){return q.single()},
   }
   return q
  }
  return {select:()=>query(undefined),update:payload=>query(payload)}
 }}
 globalThis.__artistBookingUpdateFixture={
  operator,access:async mode=>{assert.equal(mode,'effective');return accessStatus?{ok:false,status:accessStatus}:{ok:true,user:operator,db}},
  revalidate:path=>revalidations.push(path)
 }
 t.after(()=>delete globalThis.__artistBookingUpdateFixture)
 const values={id,status,internal_notes:'Updated note',rider_notes:'  Rider  '}
 if(eventScoped)values.admin_artist_event=event
 const fd=new FormData()
 for(const [k,v] of Object.entries({...values,...changes}))if(v!==undefined)fd.set(k,v)
 return {reads,writes,revalidations,agencyReads,fd,run:()=>updateBooking(fd)}
}
test('original booking save keeps event scope and existing communication history',async t=>{
 for(const eventScoped of [false,true])await t.test(String(eventScoped),async sub=>{
  const f=fixture(sub,{eventScoped})
  await assert.rejects(f.run(),{location:eventScoped?'/events/'+event+'/command?artists=booking&booking='+id:base})
  assert.deepEqual(f.reads,[[['id',id],...(eventScoped?[['event_id',event]]:[])]])
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.writes[0].filters,[['id',id],['status','enquiry'],...(eventScoped?[['event_id',event]]:[]),['internal_notes',earlier.internal_notes]])
  assert.equal(f.writes[0].payload.internal_notes,'Updated note\n'+history)
  assert.equal(f.writes[0].payload.rider_notes,'Rider')
  assert.deepEqual(f.revalidations,[base,base+'/'+id])
 })
})
test('original booking update never writes after a mismatched read or reports a missing receipt as success',async t=>{
 for(const mode of ['wrong-read','read-error','wrong-write','missing-write','staff-finalize','invalid-transition'])await t.test(mode,async sub=>{
  const f=fixture(sub,mode==='wrong-read'?{source:{...earlier,id:other}}:
   mode==='read-error'?{readError:true}:mode==='wrong-write'?{receipt:{id:other}}:
   mode==='missing-write'?{receipt:null}:mode==='staff-finalize'?{status:'cancelled',operator:{}}:{status:'confirmed'})
  await assert.rejects(f.run(),error=>!('location' in error))
  assert.equal(f.writes.length,['wrong-write','missing-write'].includes(mode)?1:0)
  assert.deepEqual(f.revalidations,[])
 })
})

test('original artist confirmation uses current agency classification and exact booking revision',async t=>{
 for(const kind of ['supplier','both','customer','missing-receipt'])await t.test(kind,async sub=>{
  const source={...earlier,status:'negotiating',agency_contact_id:other,performance_at:'2027-01-01T22:00:00Z',fee_amount:120}
  const f=fixture(sub,{source,eventScoped:true,status:'confirmed',
   agency:{id:other,email:'qa@example.invalid',kind:kind==='missing-receipt'?'supplier':kind},...(kind==='missing-receipt'?{receipt:null}:{})})
  const valid=['supplier','both'].includes(kind)
  if(valid)await assert.rejects(f.run(),{location:'/events/'+event+'/command?artists=booking&booking='+id})
  else await assert.rejects(f.run(),e=>!('location' in e))
  assert.deepEqual(f.agencyReads,[other])
  assert.equal(f.writes.length,kind==='customer'?0:1)
  if(f.writes.length)assert.ok(f.writes[0].filters.some(([key,value])=>key==='updated_at'&&value===source.updated_at))
 })
})

test('original follow-up logging confirms the note before conditionally clearing the previously seen reminder',async t=>{
 const scheduled='2027-01-02T13:00:00Z'
 for(const mode of ['office-follow-up','office-clear-interrupted','follow-up','normal','wrong-source','wrong-event','missing-receipt','wrong-receipt','newer-reminder','wrong-clear-row','uncleared-receipt','closed','unconfirmed-read','unconfirmed-reminder'])await t.test(mode,async sub=>{
  const reminder=mode==='closed'?null:scheduled
  const scoped=!mode.startsWith('office-')
  const calls=[]
  let inserted
  const restore=()=>delete globalThis.__artistBookingUpdateFixture
  sub.after(restore)
  globalThis.__artistBookingUpdateFixture={
   access:async()=>({ok:true,user:{realIsAdmin:true},db:{
    from(table){
     let action='read'
     const filters=[]
     const q={
      eq(key,value){filters.push([key,value]);return q},
      in(key,value){filters.push([key,value]);return q},
      select(){return q},
      retry(enabled){assert.equal(enabled,false);return q},
      abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
      insert(value){action='insert';inserted=value;return q},
      update(value){action='clear';assert.equal(value.follow_up_at,null);return q},
      async single(){
       calls.push([action,table,filters])
       if(action==='read')return {data:{id:mode==='wrong-source'?other:id,event_id:mode==='wrong-event'?other:event,
        status:mode==='closed'?'confirmed':'enquiry',follow_up_at:reminder},error:mode==='unconfirmed-read'?undefined:null}
       if(action==='insert')return {data:mode==='missing-receipt'?null:{id:mode==='wrong-receipt'?other:inserted.id},error:null}
       if(mode==='office-clear-interrupted')throw Error('Synthetic reminder-clear connection lost')
       return {data:mode==='newer-reminder'?null:{id:mode==='wrong-clear-row'?other:id,follow_up_at:mode==='uncleared-receipt'?scheduled:null},error:mode==='unconfirmed-reminder'?undefined:null}
      },
      maybeSingle(){return q.single()},
      then(onValue,onError){return q.single().then(onValue,onError)},
     }
     return q
    }
   }}),
   revalidate:()=>{},
  }
  const fd=new FormData()
  for(const [k,v] of Object.entries({id,...(scoped?{admin_artist_event:event}:{}),kind:mode==='normal'?'email_sent':'follow_up',details:'Fixture note only'}))fd.set(k,v)
  const success=['office-follow-up','office-clear-interrupted','follow-up','normal','newer-reminder','wrong-clear-row','uncleared-receipt','closed','unconfirmed-reminder'].includes(mode)
  if(success)await assert.rejects(recordCommunication(fd),error=>{
   const returnTo=scoped?'/events/'+event+'/command?artists=booking&booking='+id+'&':base+'/'+id+'?'
   assert.equal(error.location,returnTo+'communicationSaved='+inserted.id+(['office-clear-interrupted','newer-reminder','wrong-clear-row','uncleared-receipt','unconfirmed-reminder'].includes(mode)?'&reminderUnconfirmed=1':''))
   return true
  })
  else await assert.rejects(recordCommunication(fd),err=>!('location' in err))
  const beganInsert=!['wrong-source','wrong-event','unconfirmed-read'].includes(mode)
  if(beganInsert){
   assert.match(inserted.id,/^[a-f0-9-]{36}$/)
   assert.equal(inserted.booking_id,id)
  }
  const cleared=['office-follow-up','office-clear-interrupted','follow-up','newer-reminder','wrong-clear-row','uncleared-receipt','unconfirmed-reminder'].includes(mode)
  const eventFilter=scoped?[['event_id',event]]:[]
  assert.deepEqual(calls,[
   ['read','admin_artist_bookings',[['id',id],...eventFilter]],
   ...(beganInsert?[['insert','admin_artist_booking_communications',[]]]:[]),
   ...(cleared?[['clear','admin_artist_bookings',[['id',id],['follow_up_at',scheduled],['status',['enquiry','negotiating']],...eventFilter]]]:[])
  ])
 })
})

const eventBooking='/events/'+event+'/command?artists=booking&booking='+id
const approvedAgency={id:other,email:'agency@example.invalid',kind:'supplier'}
const performance='2037-01-02T18:45:00+01:00'
const draftDetails={agency_contact_id:other,performance_at:performance,fee_amount:'0.00',booking_revision:earlier.updated_at}

for(const [label,options,message]of [
 ['missing booking',{values:{id:undefined}},'Invalid booking update'],
 ['missing status',{values:{status:undefined}},'Invalid booking update'],
 ['unknown status',{status:'archived'},'Invalid booking update'],
 ['long rider notes',{values:{rider_notes:'r'.repeat(5001)}},'Invalid booking update'],
 ['long office notes',{values:{internal_notes:'n'.repeat(5001)}},'Invalid booking update'],
 ['an incomplete performance edit',{values:{performance_at:performance}},'Invalid booking details'],
 ['an impossible performance date',{values:{...draftDetails,performance_at:'2037-02-29T18:45:00+01:00'}},'Invalid booking details'],
 ['a fee that requires rounding',{values:{...draftDetails,fee_amount:'12.345'}},'Invalid booking details'],
])test('original booking does not fetch or update a record for '+label,async t=>{
 const f=fixture(t,options),entries=[...f.fd]
 await assert.rejects(f.run(),{message})
 assert.deepEqual([...f.fd],entries)
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.agencyReads,[])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.revalidations,[])
})

for(const [label,options,message]of [
 ['stale booking revision',{values:{...draftDetails,booking_revision:'2026-11-30T22:00:00Z'}},'Booking was already finalized or edited'],
 ['already confirmed booking',{source:{...earlier,status:'confirmed'},status:'confirmed',values:draftDetails},'Booking was already finalized or edited'],
 ['already set follow-up with malformed replacement',{values:{follow_up_at:'2037-02-29T18:45'}},'Invalid follow-up date'],
 ['confirmation without initial details',{source:{...earlier,status:'negotiating'},status:'confirmed'},'Complete the agency, performance date and agreed fee before confirming'],
 ['external agency contact is temporarily unreadable',{values:draftDetails,agencyError:{code:'57014'},agency:approvedAgency},'A valid agency is required'],
 ['external agency is the wrong contact',{values:draftDetails,agency:{...approvedAgency,id:event}},'A valid agency is required'],
 ['confirmed supplier has no email',{values:draftDetails,source:{...earlier,status:'negotiating'},status:'confirmed',agency:{...approvedAgency,email:null}},'A valid agency is required'],
 ['confirmed supplier has non-email contact text',{values:draftDetails,source:{...earlier,status:'negotiating'},status:'confirmed',agency:{...approvedAgency,email:'Agency reception'}},'A valid agency is required'],
])test('original booking preserves the operator form on '+label,async t=>{
 const f=fixture(t,options),entries=[...f.fd]
 await assert.rejects(f.run(),{message})
 assert.deepEqual([...f.fd],entries)
 assert.deepEqual(f.reads,[[['id',id]]])
 assert.deepEqual(f.agencyReads,message==='A valid agency is required'?[other]:[])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.revalidations,[])
})

test('original draft edit preserves a zero fee and normalized performance time and confirms only the seen revision',async t=>{
 for(const eventScoped of [false,true]){
  const f=fixture(t,{eventScoped,source:{...earlier,internal_notes:null},
   values:{...draftDetails,rider_notes:undefined,internal_notes:undefined},agency:approvedAgency})
  await assert.rejects(f.run(),{location:eventScoped?eventBooking:base+'/'+id})
  assert.deepEqual(f.agencyReads,[other])
  const [{payload,filters}]=f.writes
  assert.deepEqual(payload,{
   agency_contact_id:other,performance_at:'2037-01-02T17:45:00.000Z',fee_amount:0,status:'negotiating',
   updated_at:payload.updated_at,
  })
  assert.ok(Number.isFinite(Date.parse(payload.updated_at)))
  assert.deepEqual(filters,[['id',id],['status','enquiry'],...(eventScoped?[['event_id',event]]:[]),
   ['updated_at',earlier.updated_at],['internal_notes',null]])
  assert.deepEqual(f.revalidations,[base,base+'/'+id])
 }
})

test('original follow-up edit conditions any new or cleared reminder on the previously seen schedule',async t=>{
 const existing='2099-01-01T22:10:30.000Z'
 for(const [previous,entered,next,changed]of [
  [null,'2099-01-01T22:15','2099-01-01T22:15:00.000Z',true],
  [existing,'2099-01-01T22:15','2099-01-01T22:15:00.000Z',true],
  [existing,'',null,true],
  [existing,'2099-01-01T22:10',undefined,false],
 ]){
  const f=fixture(t,{source:{...earlier,follow_up_at:previous},values:{follow_up_at:entered}})
  await assert.rejects(f.run(),{location:base})
  const [{filters,payload}]=f.writes
  assert.equal(payload.follow_up_at,next)
  assert.deepEqual(filters,[['id',id],['status','enquiry'],...(changed?[['follow_up_at',previous]]:[]),['internal_notes',earlier.internal_notes]])
  assert.deepEqual(f.revalidations,[base,base+'/'+id])
 }
})

for(const [label,patch,expected]of [
 ['expired Administration identity',{accessStatus:401},{location:'/login/administration'}],
 ['unassigned Administration access',{accessStatus:403},{location:'/portals'}],
 ['temporarily unavailable Administration identity',{accessStatus:503},{message:'Administration access temporarily unavailable'}],
 ['Administration role without Admin event permission',{eventScoped:true,operator:{}},{message:'Admin event workspace required'}],
])test('original booking work does not start with '+label,async t=>{
 const f=fixture(t,patch)
 await assert.rejects(f.run(),expected)
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.revalidations,[])
})

test('original communication form needs a selected booking and a meaningful valid note',async t=>{
 for(const values of [{id:undefined},{kind:undefined},{kind:'draft_email'},{details:undefined},{details:'  x '},{details:'n'.repeat(1501)}]){
  const f=fixture(t,{values:{...values}})
  const fd=f.fd
  for(const [name,value]of Object.entries({kind:'reply_received',details:'Fixture note only',...values})){
   if(value===undefined)fd.delete(name)
   else fd.set(name,value)
  }
  await assert.rejects(recordCommunication(fd),{message:'Invalid communication record'})
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.revalidations,[])
 }
})

test('original booking leaves omitted notes unchanged, clears explicit text and rejects non-text fields',async t=>{
 await t.test('omitted',async sub=>{
  const f=fixture(sub,{values:{rider_notes:undefined,internal_notes:undefined}})
  await assert.rejects(f.run(),{location:base})
  assert.equal(Object.hasOwn(f.writes[0].payload,'rider_notes'),false)
  assert.equal(Object.hasOwn(f.writes[0].payload,'internal_notes'),false)
 })
 await t.test('cleared',async sub=>{
  const f=fixture(sub,{values:{rider_notes:' ',internal_notes:''}})
  await assert.rejects(f.run(),{location:base})
  assert.equal(f.writes[0].payload.rider_notes,null)
  assert.equal(f.writes[0].payload.internal_notes,history)
 })
 await t.test('attachment',async sub=>{
  const f=fixture(sub,{values:{internal_notes:new File(['draft'],'notes.txt')}})
  await assert.rejects(f.run(),{message:'Invalid booking update'})
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.writes,[])
 })
})
