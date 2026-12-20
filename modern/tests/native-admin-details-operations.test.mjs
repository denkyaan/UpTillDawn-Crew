import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {eventArtistContextField,eventArtistWorkspacePath} from '../../lib/events/event-artist-workspace.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,id,event,booking]=[1,2,3,4].map(key)
const origin='https://fixture.invalid'
const contacts='app/(app)/portals/administration/counterparties/page.tsx#'
const office='/portals/administration/counterparties'
const saveCase='components/administration/operational-work-queue.tsx#saveCase'
const contact={id,name:'  Fixture Supplier  ',kind:'supplier'}
function fixture({related=true,existing=true}={}){
 const writes=[],reads=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async name=>{
   assert.ok(['upt_current_session_context','upt_is_admin'].includes(name))
   return {data:name==='upt_current_session_context'?[{id:actor,approved:true,role:'admin',effective_role:'admin',
    is_owner:false,account_blocked:false}]:true,error:null}
  },
  from(table){
   let value,method
   const where=[]
   const q={select:()=>q,eq:(...pair)=>{where.push(pair);return q},
    insert:v=>{method='insert';value=v;return q},
    update:v=>{method='update';value=v;return q},
    retry:enabled=>{assert.equal(enabled,false);return q},
    abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return q},
    async maybeSingle(){
     if(value){writes.push([table,method,value,where]);return {data:{id:value.id??id},error:null}}
     reads.push([table,where])
     if(table==='admin_artist_bookings')return {data:related?{id:booking,event_id:event}:null,error:null}
     assert.equal(table,'admin_operational_obligations')
     return {data:existing?{created_by:key(5)}:null,error:null}
    }}
   return q
  },
 }
 return {db,writes,reads}
}
function post(action,fields){
 const form=new FormData()
 for(const [k,v] of Object.entries(fields))form.set(k,v)
 const wire=new FormData()
 wire.set('_id',action)
 wire.set('_args',JSON.stringify(encode([form],wire)))
 return new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:wire})
}
const submit=(f,action,fields)=>finalAdminDetailsResponse(post(action,fields),f.db,action)

test('contact edits keep search, kind and bounded page in the current contact workspace',async()=>{
 for(const [scope,filters,path] of [
  [{},{return_page:'next',return_kind:'unknown'},office],
  [{},{return_page:'-2',return_q:'  Fixtures  '},office+'?q=Fixtures'],
  [{admin_counterparty_workspace:'admin'},{return_page:'100001',return_kind:'supplier'},'/admin/management/counterparties?kind=supplier&page=100000'],
  [{[eventArtistContextField]:event,admin_artist_booking:booking},{return_page:'2',return_q:'Fixture supplier',return_kind:'both'},
   eventArtistWorkspacePath(event,{view:'contacts',bookingId:booking})+'&q=Fixture+supplier&kind=both&page=2'],
 ]){
  const f=fixture()
  const response=await submit(f,contacts+'updateCounterparty',{...contact,...scope,...filters})
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{redirect:path})
  assert.deepEqual(f.writes,[['admin_counterparties','update',{
   name:'Fixture Supplier',kind:'supplier',vat_number:null,enterprise_number:null,email:null,street_address:null,
   postal_code:null,city:null,country_code:null,
  },[['id',id]]]])
  assert.deepEqual(f.reads,scope.admin_artist_booking?[['admin_artist_bookings',[['id',booking],['event_id',event]]]]:[])
 }
})

test('contact address corrections retain normalized fields and never replace them with invalid input',async()=>{
 for(const patch of [{name:''},{name:'z'.repeat(201)},{email:'office@wrong'},{country_code:'BEL'},
  {street_address:'First street\nSecond line'},{city:'z'.repeat(121)},{postal_code:'z'.repeat(33)},
 ]){
  const f=fixture()
  const response=await submit(f,contacts+'updateCounterparty',{...contact,...patch})
  assert.equal(response.status,422)
  assert.deepEqual(f.writes,[])
 }
 const f=fixture()
 const result=await submit(f,contacts+'updateCounterparty',{...contact,counterparty_save_mode:'inline',
  email:'  office@example.invalid ',street_address:'  Fixture street 12 ',country_code:' be ',city:' Gent ',postal_code:'9000'})
 assert.equal(result.status,200)
 assert.equal((await result.json()).refresh,true)
 assert.deepEqual(f.writes[0][2],{name:'Fixture Supplier',kind:'supplier',vat_number:null,enterprise_number:null,
  email:'office@example.invalid',street_address:'Fixture street 12',country_code:'BE',city:'Gent',postal_code:'9000'})
})

test('operational case decisions use the exact submitted revision and preserve a separate rejection reason',async()=>{
 const base={id,kind:'permits',status:'submitted',updated_at:'2026-02-01T10:00:00Z'}
 for(const [action,note,existing,success] of [
  ['rejected','  ',true,false],['rejected','  Missing venue diagram  ',true,true],
  ['approved','',false,false],['approved','',true,true],['completed','',true,true],
 ]){
  const f=fixture({existing})
  const response=await submit(f,saveCase,{...base,action,note})
  assert.equal(response.status,success?200:422,action)
  if(success){
   assert.equal((await response.json()).refresh,true)
   assert.deepEqual(f.writes,[['admin_operational_obligations','update',
    action==='rejected'?{status:action,review_note:'Missing venue diagram'}:{status:action},
    [['id',id],['kind','permits'],['status','submitted'],['updated_at',base.updated_at]]]])
  }else assert.deepEqual(f.writes,[])
  assert.equal(f.reads.length,action==='completed'?0:1)
 }
})
