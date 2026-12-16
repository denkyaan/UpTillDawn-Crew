import test from 'node:test'
import assert from 'node:assert/strict'
import {qrResourceRoute,QrRegistrationFailure,registerOperationalQr} from '../lib/qr-resource-registration.ts'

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
 for(const [reply,kind] of [[ok({id:workplace,event_id:other}),'rejected'],[{error:{code:'offline'}},'unknown'],[ok(null),'rejected']]){
  await assert.rejects(registerOperationalQr(form({event_id:event,workplace_id:workplace}),async()=>reply,async()=>{writes++;return ok('bad')}),
   error=>error instanceof QrRegistrationFailure&&error.kind===kind)
 }
 assert.equal(writes,0)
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
