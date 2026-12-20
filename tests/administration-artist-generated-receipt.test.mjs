import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'

const url=new URL('../lib/migration/generated/app___app___portals__administration__modules__artists__new__page.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>globalThis.artistReceipt.refresh.push(path)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/administration/page-access':"export const administrationPageAccess=async role=>{if(role!=='effective')throw Error('Expected effective-scoped role');return globalThis.artistReceipt.access}",
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===url&&Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {createBooking}=await import(url).finally(()=>hook.deregister())
const event='635fed14-00f9-4add-ae55-000000000201',agency='635fed14-00f9-4add-ae55-000000000202'
const office='/portals/administration/modules/artists',admin='/admin/management/artists'
const one=(id,extra={})=>({data:{id,...extra},error:null})
function fixture(form,opts={}){
 const calls=[],refresh=[],signals=[]
 const db={from(table){
  let id
  const q={
   select(){return q},
   eq(key,value){assert.equal(key,'id');id=value;return q},
   insert(row){assert.equal(table,'admin_artist_bookings');calls.push([table,row]);id=row.id;return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(signal){signals.push(signal);return q},
   async maybeSingle(){
    if(table==='events'){assert.equal(id,event);calls.push(table);return opts.event===false?one(agency):one(event)}
    if(table==='admin_counterparties'){assert.equal(id,agency);calls.push(table);return one(agency,{kind:opts.kind??'supplier'})}
    return opts.reply?opts.reply(id):one(id)
   }
  }
  return q
 }}
 const role=opts.admin?'admin':'staff'
 const user={role,approved:true,account_blocked:false,isOwner:false,realIsAdmin:opts.admin===true,...opts.user}
 const state={access:opts.access??{ok:true,user,db},calls,refresh,signals}
 const data=new FormData()
 for(const [k,v] of Object.entries({artist_name:' Fictieve dj ',event_id:event,...form}))data.set(k,v)
 return {...state,run:async()=>{globalThis.artistReceipt=state;try{return await createBooking(data)}finally{delete globalThis.artistReceipt}}}
}
test('generated original confirms exact create before routing within Admin, Administration or event context',async()=>{
 for(const [fields,opts,target] of [
  [{},{},()=>office],
  [{contract_context:'1',agency_contact_id:agency,performance_at:'2030-12-05T20:30:00+01:00',fee_amount:'125.50'},{},id=>office+'/'+id+'/agreement'],
  [{admin_artist_register:'admin'},{admin:true},()=>admin],
  [{admin_artist_register:'admin',contract_context:'1'},{admin:true},id=>'/events/'+event+'/command?artists=agreement&booking='+id],
  [{admin_artist_event:event},{admin:true},id=>'/events/'+event+'/command?artists=agreement&booking='+id],
 ]){
  const f=fixture(fields,opts)
  await assert.rejects(f.run(),error=>{
   const [table,saved]=f.calls.at(-1)
   assert.equal(table,'admin_artist_bookings')
   assert.match(saved.id,/^[a-f0-9-]{36}$/)
   assert.equal(saved.artist_name,'Fictieve dj')
   assert.equal(saved.agency_contact_id,fields.agency_contact_id??null)
   if(fields.performance_at)assert.deepEqual([saved.performance_at,saved.fee_amount],['2030-12-05T19:30:00.000Z',125.5])
   return error.message==='REDIRECT:'+target(saved.id)
  })
  assert.equal(f.signals.length,fields.agency_contact_id?3:2)
  assert.ok(f.signals.every(signal=>signal instanceof AbortSignal))
  assert.equal(new Set(f.signals).size,f.signals.length,'each bounded attempt has its own signal')
  assert.equal(f.refresh.length,4)
 }
})
test('generated original never creates a booking when role, event or agency is not confirmed',async()=>{
 for(const [fields,opts,problem] of [
  [{},{access:{ok:false,status:503}},'Administration access temporarily unavailable'],
  [{},{access:{ok:false,status:401}},'REDIRECT:/login/administration'],
  [{admin_artist_register:'admin'},{access:{ok:false,status:401}},'REDIRECT:/login'],
  [{admin_artist_register:'admin'},{},'REDIRECT:/unauthorized'],
  [{admin_artist_event:event},{},'Admin event workspace required'],
  [{admin_artist_event:agency},{admin:true},'Event unavailable'],
  [{},{event:false},'Event unavailable'],
  [{agency_contact_id:agency},{kind:'customer'},'Agency unavailable'],
  [{fee_amount:'-1'},{},'Invalid booking details'],
 ]){
  const f=fixture(fields,opts)
  await assert.rejects(f.run(),{message:problem})
  assert.ok(f.calls.every(row=>!Array.isArray(row)))
  assert.deepEqual(f.refresh,[])
 }
})
test('generated original keeps ambiguous create separate from an explicit SQL rejection',async()=>{
 for(const [reply,matcher] of [
  [()=>one(agency),{cause:'platform_operation_unknown'}],
  [()=>({data:null,error:null}),{cause:'platform_operation_unknown'}],
  [()=>({data:null,error:{code:'42501'}}),{message:'Booking could not be saved'}],
 ]){
  const f=fixture({}, {reply})
  await assert.rejects(f.run(),matcher)
  assert.equal(f.calls.filter(Array.isArray).length,1)
  assert.deepEqual(f.refresh,[])
 }
})
