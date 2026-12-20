import test from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode} from '../../lib/migration/wire.ts'
import {eventArtistContextField,eventArtistWorkspacePath} from '../../lib/events/event-artist-workspace.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,id,event,booking]=[1,2,3,4].map(key)
const origin='https://fixture.invalid'
const contacts='app/(app)/portals/administration/counterparties/page.tsx#'
const office='/portals/administration/counterparties'
const saveCase='components/administration/operational-work-queue.tsx#saveCase'
const contact={id,name:'  Fixture Supplier  ',kind:'supplier'}
function fixture({related=true,existing=true,receipt}={}){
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
     if(value){writes.push([table,method,value,where]);return receipt??{data:{id:value.id??id},error:null}}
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
  const needsReview=action!=='completed'&&(action!=='rejected'||note.trim().length>=3)
  assert.equal(f.reads.length,needsReview?1:0)
 }
})

test('administration creates complete cases with Belgian end-of-day deadlines on both sides of daylight-saving changes',async()=>{
 for(const [kind,due,iso,linked] of [
  ['logistics','2026-03-28','2026-03-28T22:59:59.000Z',false],
  ['permits','2026-03-29','2026-03-29T21:59:59.000Z',true],
  ['tasks','2026-10-24','2026-10-24T21:59:59.000Z',true],
  ['logistics','2026-10-25','2026-10-25T22:59:59.000Z',false],
 ]){
  const f=fixture()
  const res=await submit(f,saveCase,{kind,title:'  Fixture case  ',details:'  Check entrance  ',deadline:due,...(linked?{event}:{})})
  assert.equal(res.status,200)
  assert.equal((await res.json()).refresh,true)
  assert.deepEqual(f.reads,[])
  const [write]=f.writes
  assert.match(write[2].id,/^[a-f0-9-]{36}$/)
  assert.deepEqual(f.writes,[['admin_operational_obligations','insert',{
   id:write[2].id,kind,title:'Fixture case',details:'Check entrance',event_id:linked?event:null,due_at:iso,created_by:actor,
  },[]]])
 }
})

test('incomplete cases and noneditable revisions do not write; corrected edits and resubmissions retain the same case',async()=>{
 const base={id,kind:'permits',title:'Fixture permit',details:'Bring copy',deadline:'2026-03-29',updated_at:'2026-02-01T10:00:00Z'}
 for(const invalid of [{kind:'obsolete'},{title:'x'},{title:'x'.repeat(181)},{details:'x'.repeat(4001)},
  {deadline:'2026-02-29'},{deadline:''},{action:'edit',status:'completed'},{action:'reopen'}]){
  const f=fixture()
  const response=await submit(f,saveCase,{...base,...invalid})
  assert.equal(response.status,422,Object.keys(invalid).join(','))
  assert.deepEqual(f.writes,[])
 }
 for(const [action,status,payload] of [
  ['edit','open',{title:'Fixture permit',details:'Bring copy',due_at:'2026-03-29T21:59:59.000Z'}],
  ['edit','rejected',{title:'Fixture permit',details:'Bring copy',due_at:'2026-03-29T21:59:59.000Z'}],
  ['submitted','rejected',{status:'submitted'}],
 ]){
  for(const [receipt,reply,code] of [
   [{data:{id},error:null},200,null],
   [{data:{id:booking},error:null},409,'platform_operation_unknown'],
   [{data:null,error:{code:'23514'}},422,'action_failed'],
  ]){
   const f=fixture({receipt})
   const response=await submit(f,saveCase,{...base,action,status})
   const body=await response.json()
   assert.equal(response.status,reply)
   assert.equal(body.refresh,code===null?true:undefined)
   if(code)assert.equal(body.code,code)
   assert.deepEqual(f.writes,[['admin_operational_obligations','update',payload,[
    ['id',id],['kind','permits'],['status',status],['updated_at',base.updated_at],
   ]]])
  }
 }
})

test('new counterparties confirm only their own row and return to the same contact surface',async()=>{
 const action=contacts+'addCounterparty'
 for(const [context,redirect] of [
  [{},office],
  [{admin_counterparty_workspace:'admin'},'/admin/management/counterparties'],
  [{[eventArtistContextField]:event,admin_artist_booking:booking},eventArtistWorkspacePath(event,{view:'contacts',bookingId:booking})],
  [{counterparty_save_mode:'inline'},null],
 ]){
  const fields={name:'  Fixture Logistics  ',kind:'both',email:'  logistics@example.invalid  ',country_code:'be',...context}
  const f=fixture()
  const success=await submit(f,action,fields)
  assert.equal(success.status,200)
  const result=await success.json()
  if(redirect)assert.deepEqual(result,{redirect})
  else assert.deepEqual(decode(result.value,new FormData()),{saved:true})
  const [write]=f.writes
  assert.match(write[2].id,/^[a-f0-9-]{36}$/)
  assert.deepEqual(f.writes,[['admin_counterparties','insert',{id:write[2].id,name:'Fixture Logistics',kind:'both',
   vat_number:null,enterprise_number:null,email:'logistics@example.invalid',street_address:null,postal_code:null,city:null,country_code:'BE'},[]]])
  const unconfirmed=fixture({receipt:{data:{id},error:null}})
  const lost=await submit(unconfirmed,action,fields)
  assert.equal(lost.status,409)
  const response=await lost.json()
  assert.equal(response.code,'platform_operation_unknown')
  assert.equal(response.redirect,undefined)
  assert.equal(unconfirmed.writes.length,1)
 }
})

for(const kind of ['logistics','permits','tasks']){
 for(const [action,status,note,reviewed] of [
  ['submitted','open','',false],
  ['approved','submitted','',true],
  ['rejected','submitted','Provide site plan',true],
  ['completed','approved','',false],
 ]){
  test(`administration ${kind} ${action} waits for a complete status-write receipt`,async()=>{
   const updated_at='2026-03-22T11:00:00Z'
   for(const [receipt,reply,code] of [
    [{data:{id},error:null},200,null],
    [{data:{id}},409,'platform_operation_unknown'],
    [{data:null,error:null},409,'platform_operation_unknown'],
    [{data:null,error:{code:'23514'}},422,'action_failed'],
   ]){
    const f=fixture({receipt})
    const response=await submit(f,saveCase,{id,kind,action,status,note,updated_at})
    assert.equal(response.status,reply)
    const result=await response.json()
    assert.equal(result.refresh,reply===200?true:undefined)
    assert.equal(result.code,code??undefined)
    const where=[['id',id],['kind',kind],['status',status]]
    assert.deepEqual(f.reads,reviewed?[['admin_operational_obligations',where]]:[])
    assert.deepEqual(f.writes,[['admin_operational_obligations','update',
     action==='rejected'?{status:action,review_note:note}:{status:action},[...where,['updated_at',updated_at]]]])
   }
  })
 }
}
