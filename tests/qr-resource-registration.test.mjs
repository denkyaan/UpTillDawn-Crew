import test from 'node:test'
import assert from 'node:assert/strict'
import {qrRegistrationFailure,qrResourceRoute,QrRegistrationFailure,registerOperationalQr} from '../lib/qr-resource-registration.ts'

const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [event,workplace,other]=[1,2,3].map(key)
function form(values={}){
 const fd=new FormData()
 for(const [field,value] of Object.entries({title:' Inventory shortcut ',resource_type:'inventory',route:'/inventory?view=stock',...values}))
  fd.set(field,value)
 return fd
}
const ok=data=>({data,error:null})
test('QR resources only resolve to a usable internal route, never loop or switch portals',()=>{
 for(const route of ['/inventory','/inventory?view=stock#active','/notifications','/qr'])assert.equal(qrResourceRoute(route),route)
 for(const route of [null,'','https://fixture.invalid/inventory','/q/another-code','/portals/switch/administration','/q','/x/../workplaces'])
  assert.equal(qrResourceRoute(route),null)
})
test('QR registration locks a selected workplace to its signed event and validates the minted code',async()=>{
 const reads=[],writes=[]
 const value=await registerOperationalQr(form({workplace_id:workplace}),async(id,signal)=>{
  reads.push(id);assert.equal(signal.aborted,false)
  return ok({id:workplace,event_id:event})
 },async args=>{writes.push(args);return ok('a'.repeat(20))})
 assert.equal(value,'a'.repeat(20))
 assert.deepEqual(reads,[workplace])
 assert.deepEqual(writes,[{p_event:event,p_workplace:workplace,p_resource_type:'inventory',p_resource_id:null,p_title:'Inventory shortcut',p_route:'/inventory?view=stock'}])
})
test('QR registration rejects a different event or a failed workload read without writing',async()=>{
 let writes=0
 for(const [reply,kind] of [[ok({id:workplace,event_id:other}),'rejected'],[{error:{code:'offline'}},'read'],[ok(null),'rejected']]){
  await assert.rejects(registerOperationalQr(form({event_id:event,workplace_id:workplace}),async()=>reply,async()=>{writes++;return ok('bad')}),
   error=>error instanceof QrRegistrationFailure&&error.kind===kind)
 }
 assert.equal(writes,0)
})
test('malformed workplace replies report the workplace read failure and never write',async()=>{
 for(const reply of [null,undefined,{error:null},ok([]),ok({id:other,event_id:event}),ok({id:workplace}),ok({id:workplace,event_id:'invalid'})]){
  await assert.rejects(registerOperationalQr(form({event_id:event,workplace_id:workplace}),async()=>reply,async()=>assert.fail('never write with unconfirmed scope')),
   error=>error instanceof QrRegistrationFailure&&error.kind==='read')
 }
})
test('QR registration makes only one write and never confirms a malformed or absent code',async()=>{
 for(const [result,kind] of [[ok('unexpected'),'unknown'],[ok(null),'unknown'],[{error:{code:'P0001'}},'rejected'],[Error('fixture connection lost'),'unknown']]){
  let writes=0
  await assert.rejects(registerOperationalQr(form(),async()=>assert.fail('no workplace read needed'),async()=>{
   writes++
   if(result instanceof Error)throw result
   return result
  }),error=>error instanceof QrRegistrationFailure&&error.kind===kind)
  assert.equal(writes,1)
 }
})

test('QR registration never starts its write after the workplace request is disconnected',async()=>{
 const controller=new AbortController()
 let finishRead,readStarted
 const ready=new Promise(resolve=>{readStarted=resolve})
 let writes=0
 const pending=registerOperationalQr(form({workplace_id:workplace}),(_,signal)=>new Promise(resolve=>{
  finishRead=resolve
  readStarted(signal)
 }),async()=>{writes++;return ok('e'.repeat(20))},controller.signal)
 const signal=await ready
 controller.abort()
 finishRead(ok({id:workplace,event_id:event}))
 await assert.rejects(pending,error=>error instanceof QrRegistrationFailure&&error.kind==='read')
 assert.equal(signal.aborted,true)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(writes,0)
})

test('interrupted QR write is stopped once and a late code is never shown as saved',async()=>{
 const controller=new AbortController()
 let complete,start
 const ready=new Promise(resolve=>{start=resolve})
 let writes=0
 const pending=registerOperationalQr(form(),async()=>assert.fail('no workplace read needed'),(_,signal)=>new Promise(resolve=>{
  writes++
  complete=resolve
  start(signal)
 }),controller.signal)
 const signal=await ready
 assert.equal(signal.aborted,false)
 controller.abort()
 await assert.rejects(pending,error=>error instanceof QrRegistrationFailure&&error.kind==='unknown')
 assert.equal(signal.aborted,true)
 complete(ok('f'.repeat(20)))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(writes,1)
})

test('QR errors keep the chosen UI language and distinguish recheck from correction',async()=>{
 const samples=[
  ['nl','en-US','QR-lijst','werkplek'],
  ['fr','de-DE','liste des codes QR','poste'],
  ['unsupported','en-GB','QR list','workplace'],
  [null,'de-DE','QR-Liste','Arbeitsplatz'],
  [null,null,'QR-lijst','werkplek'],
 ]
 for(const [cookie,accept,unknown,rejected] of samples){
  const headers=new Headers()
  if(cookie)headers.set('cookie','a=b; uptilldawn-language='+cookie)
  if(accept)headers.set('accept-language',accept)
  const request=new Request('https://crew.example/qr',{headers})
  for(const [kind,status,fragment] of [['unknown',409,unknown],['rejected',422,rejected]]){
   const response=qrRegistrationFailure(request,new QrRegistrationFailure(kind))
   assert.equal(response.status,status)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   const body=await response.json()
   assert.equal(body.code,'qr_registration_'+kind)
   assert.ok(body.error.includes(fragment),body.error)
  }
 }
})

test('QR registration reconciles equivalent UUID casing without widening the selected workplace scope',async()=>{
 const selectedEvent='abc00000-abcd-4000-8000-000000000001'
 const selectedWorkplace='abc00000-abcd-4000-8000-000000000002'
 const selectedResource='abc00000-abcd-4000-8000-000000000003'
 const reads=[],writes=[]
 const fields=form({
  event_id:selectedEvent.toUpperCase(),workplace_id:selectedWorkplace.toUpperCase(),
  resource_id:selectedResource.toUpperCase(),
 })
 const lookup=async id=>{reads.push(id);return ok({id:selectedWorkplace,event_id:selectedEvent})}
 const write=async args=>{writes.push(args);return ok('e'.repeat(20))}
 assert.equal(await registerOperationalQr(fields,lookup,write),'e'.repeat(20))
 assert.deepEqual(reads,[selectedWorkplace])
 assert.deepEqual(writes.map(item=>[item.p_event,item.p_workplace,item.p_resource_id]),[[selectedEvent,selectedWorkplace,selectedResource]])
 fields.set('event_id',other.toUpperCase())
 await assert.rejects(registerOperationalQr(fields,lookup,write),{kind:'rejected'})
 assert.equal(writes.length,1)
})

test('QR registration rejects files and duplicate form values before looking up or writing anything',async()=>{
 for(const field of ['title','resource_type','route','event_id','workplace_id','resource_id']){
  const upload=form({workplace_id:workplace})
  upload.set(field,new Blob(['accidental upload'],{type:'text/plain'}),'description.txt')
  const duplicate=form({event_id:event,workplace_id:workplace,resource_id:other})
  duplicate.append(field,duplicate.get(field))
  for(const payload of [upload,duplicate])await assert.rejects(registerOperationalQr(
   payload,async()=>assert.fail('malformed form cannot start a lookup'),async()=>assert.fail('malformed form cannot create a code'),
  ),{kind:'rejected'})
 }
})
