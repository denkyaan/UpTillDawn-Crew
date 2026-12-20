import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {finalAdminDetailsResponse} from '../modern/src/api/native-final-admin-details.ts'
import {encode} from '../lib/migration/wire.ts'

const url=new URL('../lib/migration/generated/components__administration__operational-work-queue.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>globalThis.queueReceipt.refresh.push(path)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/administration/access':'export const administrationAccess=async()=>globalThis.queueReceipt.access',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===url&&Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {saveCase}=await import(url).finally(()=>hook.deregister())
const actor='635fed14-00f9-4add-ae55-000000000201',selected='635fed14-00f9-4add-ae55-000000000202'
const revision='2030-06-01T12:34:56.123456+00:00'
const origin='https://fixture.invalid',operation='components/administration/operational-work-queue.tsx#saveCase'
function fixture({admin=false,receipt=id=>({data:{id},error:null}),accessStatus,
 lookup={data:{created_by:actor},error:null}}={}){
 const calls=[],refresh=[],transport=[],reads=[]
 const user={id:actor,role:admin?'admin':'staff',approved:true,account_blocked:false,is_owner:false,realIsAdmin:admin}
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  async rpc(name){
   if(name==='upt_current_session_context')return {data:[user],error:null}
   if(name==='upt_is_admin')return {data:admin,error:null}
   assert.equal(name,'upt_my_portal_assignments')
   return {data:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
  },
  from(table){
   assert.equal(table,'admin_operational_obligations')
   const conditions={}
   let payload,requestedFields
   return {
    eq(k,v){conditions[k]=v;return this},
    insert(row){payload=row;return this},
    update(row){payload=row;return this},
    select(fields){requestedFields=fields;return this},
    retry(enabled){transport.push(enabled);return this},
    abortSignal(signal){transport.push(signal);return this},
    async maybeSingle(){
     if(requestedFields==='created_by'){
      assert.equal(conditions.id,selected)
      assert.equal(conditions.status,'submitted')
      assert.ok(['logistics','permits','tasks'].includes(conditions.kind))
      reads.push(conditions)
      return typeof lookup==='function'?lookup():lookup
     }
     assert.equal(requestedFields,'id')
     calls.push({payload,conditions})
     return receipt(payload.id??conditions.id)
    },
   }
  },
 }
 return {db,access:accessStatus?{ok:false,status:accessStatus}:{ok:true,user,db},calls,refresh,transport,reads}
}
async function run(runtime,f,fields,status,{signal}={}){
 const form=new FormData()
 for(const [key,value] of Object.entries({kind:'permits',title:' Example permit ',deadline:'2030-06-12',updated_at:revision,...fields}))form.set(key,value)
 if(runtime==='Next'){
  globalThis.queueReceipt=f
  try{
   if(status===200)await saveCase(form)
   else await assert.rejects(saveCase(form),status===409?{cause:'platform_operation_unknown'}:{message:'Admin required'})
  }finally{delete globalThis.queueReceipt}
  return
 }
 const body=new FormData()
 body.set('_id',operation);body.set('_args',JSON.stringify(encode([form],body)))
 const response=await finalAdminDetailsResponse(new Request(origin+'/api/migration/actions',{
  method:'POST',headers:{origin,'accept-language':'en'},body,signal,
 }),f.db,operation)
 assert.equal(response.status,status)
 const json=await response.json()
 assert.equal(json.refresh,status===200?true:undefined)
 if(status===409)assert.equal(json.code,'platform_operation_unknown')
 if(status===503)assert.equal(json.code,'action_unavailable')
}
for(const runtime of ['Next','Main']){
 test(runtime+' distinguishes confirmed creates, edits and reviews from an unrelated or absent receipt',async()=>{
  for(const [fields,admin] of [
   [{},false],[{action:'edit',id:selected,status:'open'},false],
   [{action:'submitted',id:selected,status:'rejected'},false],
   [{action:'rejected',id:selected,status:'submitted',note:'Fixture reason'},true],
  ])for(const evidence of ['correct','wrong','absent']){
   const f=fixture({admin,receipt:id=>({data:evidence==='absent'?null:{id:evidence==='wrong'?actor:id},error:null})})
   const confirmed=evidence==='correct'
   await run(runtime,f,fields,confirmed?200:409)
   assert.equal(f.calls.length,1)
   const {payload,conditions}=f.calls[0]
   if(fields.action){
    assert.deepEqual(conditions,{id:selected,kind:'permits',status:fields.status,updated_at:revision})
    if(fields.action==='rejected')assert.deepEqual(payload,{status:'rejected',review_note:'Fixture reason'})
   }else{
    assert.match(payload.id,/^[a-f0-9-]{36}$/)
    assert.deepEqual([payload.created_by,payload.kind,payload.due_at],[actor,'permits','2030-06-12T21:59:59.000Z'])
   }
   assert.equal(f.transport[0],false)
   assert.ok(f.transport[1] instanceof AbortSignal)
   assert.deepEqual(f.refresh,runtime==='Next'&&confirmed?['/portals/administration/modules/permits','/admin/management/permits']:[])
  }
 })
 test(runtime+' does not write or refresh when a non-admin requests approval',async()=>{
  const f=fixture()
  await run(runtime,f,{action:'approved',id:selected,status:'submitted'},422)
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.refresh,[])
 })
}

const event='635fed14-00f9-4add-ae55-000000000209'
const site=kind=>'/portals/administration/modules/'+kind
const adminSite=kind=>'/admin/management/'+kind
const formatCase=(fields={})=>{
 const fd=new FormData()
 for(const [key,value]of Object.entries({
  kind:'permits',title:' Fixture permit ',deadline:'2030-01-03',updated_at:revision,...fields,
 }))if(value!==undefined)fd.set(key,value)
 return fd
}
async function original(f,fields,expected){
 const fd=formatCase(fields),entries=[...fd]
 globalThis.queueReceipt=f
 try{
  if(expected)await assert.rejects(saveCase(fd),expected)
  else await saveCase(fd)
  assert.deepEqual([...fd],entries,'The input can remain in the same form after a failed action')
 }finally{delete globalThis.queueReceipt}
}
const noEffects=f=>{
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.refresh,[])
}
for(const [status,expected]of [
 [401,'REDIRECT:/portals'],[403,'REDIRECT:/portals'],[503,'Administration access temporarily unavailable'],
])test('original operations queue does not select or mutate case records on access status '+status,async()=>{
 const f=fixture({accessStatus:status})
 await original(f,{}, {message:expected})
 assert.deepEqual(f.reads,[])
 noEffects(f)
})
for(const [label,fields,expected]of [
 ['unknown work item type',{kind:'archived'},'Invalid case type'],
 ['empty title',{title:undefined},'Invalid case'],
 ['short title',{title:' ! '},'Invalid case'],
 ['long title',{title:'T'.repeat(181)},'Invalid case'],
 ['overlong description',{details:'D'.repeat(4001)},'Invalid case'],
 ['invalid selected event',{event:'Not a valid selected event'},'Invalid case'],
 ['missing due date',{deadline:undefined},'Invalid deadline'],
 ['impossible deadline',{deadline:'2030-02-29'},'Invalid deadline'],
 ['issued case cannot be edited',{id:selected,action:'edit',status:'approved'},'Invalid case edit'],
 ['missing edit title',{id:selected,action:'edit',status:'open',title:undefined},'Invalid case edit'],
 ['missing edit status',{id:selected,action:'edit',status:undefined},'Invalid case edit'],
 ['missing edit deadline',{id:selected,action:'edit',status:'open',deadline:undefined},'Invalid deadline'],
 ['missing transition record',{action:'completed',status:'approved'},'Invalid case transition'],
 ['unsupported transition',{id:selected,action:'archived',status:'approved'},'Invalid case transition'],
 ['completion note above the limit',{id:selected,action:'completed',status:'approved',note:'N'.repeat(2001)},'Rejection reason required'],
])test('original operations queue rejects '+label+' before any write',async()=>{
 const f=fixture()
 await original(f,fields,{message:expected})
 assert.deepEqual(f.reads,[])
 noEffects(f)
})
for(const [label,opt,fields,expected]of [
 ['approval of a missing submitted case',{admin:true,lookup:{data:null,error:null}},{action:'approved'},'Submitted case not found'],
 ['approval while the case lookup fails',{admin:true,lookup:{data:{created_by:actor},error:{code:'57014'}}},{action:'approved'},'Submitted case not found'],
 ['rejection without a stated reason',{admin:true},{action:'rejected',note:' '},'Rejection reason required'],
 ['rejection by a non-Admin',{}, {action:'rejected',note:'Fixture reason'},'Admin required'],
])test('original operators get an exact decision on '+label,async()=>{
 const f=fixture(opt)
 await original(f,{id:selected,status:'submitted',...fields},{message:expected})
 assert.deepEqual(f.reads,opt.admin?[{id:selected,kind:'permits',status:'submitted'}]:[])
 noEffects(f)
})

for(const [kind,eventValue,date,utc]of [
 ['logistics',event,'2030-01-03','2030-01-03T22:59:59.000Z'],
 ['permits',null,'2030-06-03','2030-06-03T21:59:59.000Z'],
 ['tasks',event,'2032-02-29','2032-02-29T22:59:59.000Z'],
])test('original '+kind+' planning keeps the exact Brussels end-of-day and scope',async()=>{
 const f=fixture()
 await original(f,{kind,event:eventValue??undefined,deadline:date,details:'  Fixture descriptions  '})
 const [{payload,conditions}]=f.calls
 assert.match(payload.id,/^[a-f0-9-]{36}$/)
 assert.deepEqual({ ...payload,id:undefined },{
  id:undefined,kind,title:'Fixture permit',details:'Fixture descriptions',event_id:eventValue,due_at:utc,created_by:actor,
 })
 assert.deepEqual(conditions,{})
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.refresh,kind==='tasks'?[site(kind)]:[site(kind),adminSite(kind)])
})
for(const [kind,action,status,options,payload]of [
 ['logistics','edit','rejected',{},{
  title:'Fixture permit',details:'',due_at:'2030-01-03T22:59:59.000Z',
 }],
 ['tasks','submitted','open',{}, {status:'submitted'}],
 ['logistics','approved','submitted',{admin:true},{status:'approved'}],
 ['permits','completed','approved',{}, {status:'completed'}],
])test('original '+kind+' confirms '+action+' against the seen status and exact revision',async()=>{
 const f=fixture(options)
 await original(f,{id:selected,kind,action,status})
 assert.deepEqual(f.calls,[{payload,conditions:{id:selected,kind,status,updated_at:revision}}])
 assert.deepEqual(f.refresh,kind==='tasks'?[site(kind)]:[site(kind),adminSite(kind)])
 assert.equal(f.transport[0],false)
 assert.ok(f.transport[1] instanceof AbortSignal)
})

for(const action of ['edit','completed']){
 test('original '+action+' refuses a case revision that was not present when the operator submitted',async()=>{
  const f=fixture({receipt:()=>({data:null,error:{code:'22023'}})})
  await original(f,{kind:'logistics',id:selected,action,status:action==='edit'?'open':undefined,updated_at:undefined},
   {cause:'platform_operation_rejected'})
  assert.equal(f.calls.length,1)
  assert.equal(f.calls[0].conditions.updated_at,'')
  if(action==='completed')assert.equal(f.calls[0].conditions.status,'')
  assert.deepEqual(f.refresh,[])
 })
}

test('original case editor can explicitly retry after an uncertain receipt using the new revision',async()=>{
 const create={kind:'tasks',id:selected,action:'edit',status:'rejected',title:'Fixture corrected',details:'Updated after reread'}
 const empty=fixture({receipt:()=>({data:null,error:null})})
 await original(empty,create,{cause:'platform_operation_unknown'})
 assert.equal(empty.calls.length,1)
 assert.equal(empty.calls[0].conditions.updated_at,revision)
 assert.deepEqual(empty.refresh,[])
 const newer='2030-06-01T12:34:57.123456+00:00'
 const next=fixture()
 await original(next,{...create,updated_at:newer})
 assert.equal(next.calls.length,1)
 assert.equal(next.calls[0].conditions.updated_at,newer)
 assert.equal(next.calls[0].payload.details,create.details)
 assert.deepEqual(next.refresh,[site('tasks')])
})

test('Main work queue refuses invalid edits and scheduling values without changing the saved case',async()=>{
 for(const fields of [
  {kind:'archived'},{title:' ! '},{title:'T'.repeat(181)},{details:'D'.repeat(4001)},
  {deadline:'2030-02-29'},{event:'Event not selected'},
  {id:selected,action:'edit',status:'approved'},{id:selected,action:'archived',status:'approved'},
  {id:selected,action:'completed',status:'approved',note:'N'.repeat(2001)},
 ]){
  const f=fixture()
  await run('Main',f,fields,422)
  noEffects(f)
  assert.deepEqual(f.reads,[])
 }
})

test('Main work queue publishes the confirmed winter and summer deadlines and selected event',async()=>{
 for(const [kind,eventValue,date,utc]of [
  ['logistics',event,'2030-01-03','2030-01-03T22:59:59.000Z'],
  ['permits','','2030-06-03','2030-06-03T21:59:59.000Z'],
  ['tasks',event,'2032-02-29','2032-02-29T22:59:59.000Z'],
 ]){
  const f=fixture()
  await run('Main',f,{kind,event:eventValue,deadline:date,details:'  Fixture descriptions  '},200)
  const [{payload,conditions}]=f.calls
  assert.match(payload.id,/^[a-f0-9-]{36}$/)
  assert.deepEqual({ ...payload,id:undefined },{
   id:undefined,kind,title:'Example permit',details:'Fixture descriptions',event_id:eventValue||null,due_at:utc,created_by:actor,
  })
  assert.deepEqual(conditions,{})
  assert.deepEqual(f.reads,[])
 }
})

test('Main work queue does not change unavailable or insufficiently documented case decisions',async()=>{
 for(const [options,fields,expected,lookedUp] of [
  [{admin:true,lookup:{data:null,error:null}},{action:'approved'},422,true],
  [{admin:true,lookup:{data:{created_by:actor},error:{code:'57014'}}},{action:'approved'},503,true],
  [{admin:true},{action:'rejected',note:' '},422,false],
 ]){
  const f=fixture(options)
  await run('Main',f,{id:selected,status:'submitted',...fields},expected)
  assert.deepEqual(f.reads,lookedUp?[{id:selected,kind:'permits',status:'submitted'}]:[])
  noEffects(f)
 }
})

test('native logistics workflow revises a deadline, then submits, approves and completes the same observed case revision once per action',async()=>{
 for(const [action,status,payload,admin] of [
  ['edit','rejected',{title:'Example permit',details:'Van pickup updated',due_at:'2030-07-12T21:59:59.000Z'},false],
  ['submitted','rejected',{status:'submitted'},false],
  ['approved','submitted',{status:'approved'},true],
  ['completed','approved',{status:'completed'},false],
 ]){
  const f=fixture({admin})
  await run('Main',f,{kind:'logistics',action,status,id:selected,deadline:'2030-07-12',details:' Van pickup updated '},200)
  assert.deepEqual(f.calls,[{payload,conditions:{id:selected,kind:'logistics',status,updated_at:revision}}])
  assert.deepEqual(f.reads,admin?[{id:selected,kind:'logistics',status:'submitted'}]:[])
  assert.equal(f.transport.filter(x=>x===false).length,admin?2:1)
 }
})

test('native case review keeps editor state on expired lookup, explicit refusal or missing receipt, with a fresh revision requiring a new action',async()=>{
 const later='2030-06-01T12:34:57.123456+00:00'
 for(const [kind,action] of [['logistics','approved'],['permits','rejected'],['tasks','approved']]){
  const fields={kind,action,status:'submitted',id:selected,note:' Revised schedule required '}
  const observed={id:selected,kind,status:'submitted'}
  for(const [opts,status,didWrite] of [
   [{lookup:()=>Promise.reject(Error('Fixture lookup interrupted'))},503,false],
   [{receipt:()=>({data:null,error:{code:'23514'}})},422,true],
   [{receipt:()=>({data:null,error:{code:'PGRST000'}})},409,true],
   [{receipt:()=>Promise.reject(Error('Fixture receipt interrupted'))},409,true],
  ]){
   const f=fixture({admin:true,...opts})
   await run('Main',f,fields,status)
   assert.deepEqual(f.reads,[observed])
   assert.equal(f.calls.length,didWrite?1:0)
   if(didWrite)assert.deepEqual(f.calls[0].conditions,{...observed,updated_at:revision})
  }
  const fresh=fixture({admin:true})
  await run('Main',fresh,{...fields,updated_at:later},200)
  assert.deepEqual(fresh.calls,[{conditions:{...observed,updated_at:later},
   payload:action==='approved'?{status:action}:{status:action,review_note:'Revised schedule required'}}])
 }
})

test('native operational case review never writes after the operator leaves during the submitted case lookup',async()=>{
 const view=new AbortController(),started=Promise.withResolvers(),pending=Promise.withResolvers()
 const f=fixture({admin:true,lookup:()=>{started.resolve();return pending.promise}})
 const review=run('Main',f,{kind:'tasks',action:'approved',status:'submitted',id:selected},503,{signal:view.signal})
 await started.promise
 view.abort()
 try{
  await review
  assert.deepEqual(f.calls,[])
 }finally{
  pending.resolve({data:{created_by:actor},error:null})
 }
 await new Promise(setImmediate)
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.reads,[{id:selected,kind:'tasks',status:'submitted'}])
})

test('native operational deadlines use Belgian end-of-day through both clock changes and maximum valid text lengths',async()=>{
 const dates=[
  ['2030-03-30','2030-03-30T22:59:59.000Z'],['2030-03-31','2030-03-31T21:59:59.000Z'],
  ['2030-10-26','2030-10-26T21:59:59.000Z'],['2030-10-27','2030-10-27T22:59:59.000Z'],
 ]
 for(const [deadline,utc] of dates){
  const f=fixture()
  await run('Main',f,{kind:'logistics',title:'T'.repeat(180),details:'N'.repeat(4000),deadline,event},200)
  assert.equal(f.calls.length,1)
  assert.deepEqual([
   f.calls[0].payload.due_at,f.calls[0].payload.event_id,f.calls[0].payload.title.length,f.calls[0].payload.details.length,
  ],[utc,event,180,4000])
 }
})
