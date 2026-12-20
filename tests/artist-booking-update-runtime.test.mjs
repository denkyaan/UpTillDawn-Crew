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
function fixture(t,{source=earlier,receipt={id},eventScoped=false,operator={realIsAdmin:true},status='negotiating',readError=false,agency=null}={}){
 const reads=[],writes=[],revalidations=[],agencyReads=[]
 const db={from(table){
  if(table==='admin_counterparties'){
   const q={select:()=>q,eq(key,value){assert.equal(key,'id');agencyReads.push(value);return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    maybeSingle:async()=>({data:agency,error:null})}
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
  operator,access:async mode=>{assert.equal(mode,'effective');return {ok:true,user:operator,db}},
  revalidate:path=>revalidations.push(path)
 }
 t.after(()=>delete globalThis.__artistBookingUpdateFixture)
 const values={id,status,internal_notes:'Updated note',rider_notes:'  Rider  '}
 if(eventScoped)values.admin_artist_event=event
 const fd=new FormData()
 for(const [k,v] of Object.entries(values))fd.set(k,v)
 return {reads,writes,revalidations,agencyReads,run:()=>updateBooking(fd)}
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
 for(const mode of ['follow-up','normal','wrong-source','wrong-event','missing-receipt','wrong-receipt','newer-reminder','wrong-clear-row','uncleared-receipt','closed','unconfirmed-read','unconfirmed-reminder'])await t.test(mode,async sub=>{
  const reminder=mode==='closed'?null:scheduled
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
  for(const [k,v] of Object.entries({id,admin_artist_event:event,kind:mode==='normal'?'email_sent':'follow_up',details:'Fixture note only'}))fd.set(k,v)
  const success=['follow-up','normal','newer-reminder','wrong-clear-row','uncleared-receipt','closed','unconfirmed-reminder'].includes(mode)
  if(success)await assert.rejects(recordCommunication(fd),error=>{
   assert.equal(error.location,'/events/'+event+'/command?artists=booking&booking='+id+'&communicationSaved='+inserted.id+(['newer-reminder','wrong-clear-row','uncleared-receipt','unconfirmed-reminder'].includes(mode)?'&reminderUnconfirmed=1':''))
   return true
  })
  else await assert.rejects(recordCommunication(fd),err=>!('location' in err))
  const beganInsert=!['wrong-source','wrong-event','unconfirmed-read'].includes(mode)
  if(beganInsert){
   assert.match(inserted.id,/^[a-f0-9-]{36}$/)
   assert.equal(inserted.booking_id,id)
  }
  const cleared=['follow-up','newer-reminder','wrong-clear-row','uncleared-receipt','unconfirmed-reminder'].includes(mode)
  assert.deepEqual(calls,[
   ['read','admin_artist_bookings',[['id',id],['event_id',event]]],
   ...(beganInsert?[['insert','admin_artist_booking_communications',[]]]:[]),
   ...(cleared?[['clear','admin_artist_bookings',[['id',id],['follow_up_at',scheduled],['status',['enquiry','negotiating']],['event_id',event]]]]:[])
  ])
 })
})
