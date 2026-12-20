import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'
import {finalAdminDetailsResponse} from '../src/api/native-final-admin-details.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const id='bbb16c71-1399-436e-a5ea-a2f3eacc965d'
const finance='app/(app)/portals/administration/finance/page.tsx#updateDraftNotes'
const billing='components/administration/billing-profile.tsx#save'
const metadata='components/administration/peppol-document-fields.tsx#saveReferences'
function request(action,fields,signal){
 const form=new FormData()
 for(const [key,value] of Object.entries(fields))for(const item of Array.isArray(value)?value:[value])form.append(key,item)
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',signal,headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
}
for(const mode of ['admin','office','office-forged','staff-mode','blocked'])for(const action of [finance,billing,metadata]){
 test('Finance action stays within signed workspace: '+mode+' '+action.split('#')[1],async()=>{
  const realAdmin=['admin','staff-mode','blocked'].includes(mode),role=realAdmin?'admin':'staff'
  const actor={id,role,effective_role:mode==='admin'||mode==='blocked'?'admin':'staff',approved:true,account_blocked:mode==='blocked',is_owner:false}
  const touched=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id}},error:null})},
   rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?realAdmin:
    [{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}),
   from(table){
    touched.push(table)
    const q={eq:()=>q,update:()=>q,insert:()=>q,select:()=>q,
     retry:enabled=>{assert.equal(enabled,false);return q},
     abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return q},
     maybeSingle:async()=>({data:table==='admin_billing_profile'?{singleton:true,updated_at:'latest'}:{id,status:'void'},error:null}),
     then:(ok,bad)=>Promise.resolve({data:[{id}],error:null}).then(ok,bad)}
    return q
   }
  }
  const fields={document_id:id,notes:'Fixture updated',version:'older',buyer_reference:'fixture'}
  if(mode!=='office')fields.admin_finance_workspace='admin'
  const res=await (action===finance?finalFinanceResponse:finalAdminDetailsResponse)(request(action,fields),db,action)
  const allowed=mode==='admin'||mode==='office'
  assert.equal(res.status,allowed?200:422)
  if(!allowed){assert.deepEqual(touched,[]);return}
  assert.deepEqual(touched,[action===billing?'admin_billing_profile':'admin_financial_documents'])
  const base=(mode==='admin'?'/admin/management/finance':'/portals/administration/finance')
  const target=action===billing?(mode==='admin'?base+'/billing':'/portals/administration/modules/settings')+'?billing=error':base+(action===metadata?'?error=1':'')
  assert.deepEqual(await res.json(),{redirect:target})
 })
}

test('Draft Peppol references normalize Belgian country and preserve the exact delivery date',async()=>{
 const writes=[]
 const db=peppolDb({writes})
 const res=await finalAdminDetailsResponse(request(metadata,{document_id:id,buyer_reference:'  PO-42 ',order_reference:' ',delivery_date:'2028-02-29',delivery_country:' be '}),db,metadata)
 assert.equal(res.status,200)
 assert.equal((await res.json()).refresh,true)
 assert.deepEqual(writes,[[ 'admin_financial_documents',{buyer_reference:'PO-42',order_reference:null,delivery_date:'2028-02-29',delivery_country:'BE'},[['id',id],['status','draft']] ]])
})

const lineAction='components/administration/peppol-document-fields.tsx#saveLine'
function peppolDb({writes,errorOnWrite=null,status='draft',writeRows=[{id}],read=()=>({data:{id,status},error:null})}){
 const actor={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false}
 return {
  auth:{getUser:async()=>({data:{user:{id}},error:null})},
  rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?false:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}),
  from(table){
   let value=null,transport,columns
   const where=[]
   const q={eq:(...pair)=>{where.push(pair);return q},update:patch=>{value=patch;return q},select:fields=>{columns=fields;return q},
    retry:on=>{assert.equal(on,false);return q},abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);transport=signal;return q},
    async maybeSingle(){
     if(!value)return read(transport,columns,where)
     writes.push([table,value,where])
     return {data:writeRows.length===1?writeRows[0]:null,error:errorOnWrite}
    }}
   return q
  }
 }
}
test('Peppol references reject invalid dates or country and do not pretend a concurrent change saved',async()=>{
 const fields={document_id:id,buyer_reference:'PO-42',delivery_country:'BE',delivery_date:'2028-02-29'}
 for(const invalid of [{delivery_date:'2027-02-29'},{delivery_country:'BEL'},{buyer_reference:'a\u0001b'}]){
  const writes=[]
  const res=await finalAdminDetailsResponse(request(metadata,{...fields,...invalid}),peppolDb({writes}),metadata)
  assert.deepEqual(await res.json(),{redirect:'/portals/administration/finance?error=1'})
  assert.deepEqual(writes,[])
 }
 const writes=[]
 const stale=await finalAdminDetailsResponse(request(metadata,fields),peppolDb({writes,writeRows:[]}),metadata)
 assert.equal(stale.status,409)
 assert.equal((await stale.json()).code,'platform_operation_unknown')
 assert.equal(writes.length,1)
})
test('Peppol line saves only the requested invoice line on a draft and respects missing or invalid values',async()=>{
 const fields={document_id:id,line_id:'bbb16c71-1399-436e-a5ea-a2f3eacc965e',unit_code:'',vat_category:'E',vat_exemption_reason:'Exempt fixture'}
 const writes=[]
 const res=await finalAdminDetailsResponse(request(lineAction,fields),peppolDb({writes,writeRows:[{id:fields.line_id}]}),lineAction)
 assert.equal((await res.json()).refresh,true)
 assert.deepEqual(writes,[[ 'admin_financial_lines',{unit_code:'C62',vat_category:'E',vat_exemption_reason:'Exempt fixture'},[['id',fields.line_id],['document_id',id]] ]])
 for(const [dbOptions,form] of [[{status:'finalized'},fields],[{}, {...fields,unit_code:'Long'}],[{}, {...fields,vat_category:'invalid'}]]){
  const noWrites=[]
  const bad=await finalAdminDetailsResponse(request(lineAction,form),peppolDb({writes:noWrites,...dbOptions}),lineAction)
  assert.deepEqual(await bad.json(),{redirect:'/portals/administration/finance?error=1'})
  assert.deepEqual(noWrites,[])
 }
})

test('Operational work queue creates a Brussels deadline and rejects a conflicting edit without claiming success',async()=>{
 const action='components/administration/operational-work-queue.tsx#saveCase'
 const actor={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false}
 const writes=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id}},error:null})},
  rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?false:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}),
  from(table){
   let value,method
   const where=[]
   const q={eq:(...pair)=>{where.push(pair);return q},update:patch=>{method='update';value=patch;return q},
    insert:payload=>{method='insert';value=payload;return q},select:()=>q,
    retry:on=>{assert.equal(on,false);return q},abortSignal:signal=>{assert.ok(signal instanceof AbortSignal);return q},
    async maybeSingle(){writes.push({table,method,value,where});return {data:method==='update'?null:{id:value.id},error:null}}}
   return q
  }
 }
 const fields={kind:'permits',title:'Fixture permit',details:'Synthetic preparation',deadline:'2026-07-18'}
 const created=await finalAdminDetailsResponse(request(action,{...fields,event:id}),db,action)
 assert.equal((await created.json()).refresh,true)
 assert.match(writes[0].value.id,/^[a-f0-9-]{36}$/)
 assert.deepEqual(writes[0],{table:'admin_operational_obligations',method:'insert',value:{
  id:writes[0].value.id,kind:'permits',title:'Fixture permit',details:'Synthetic preparation',event_id:id,due_at:'2026-07-18T21:59:59.000Z',created_by:id
 },where:[]})
 const editDate='2026-07-17T14:00:00.123456Z'
 const stale=await finalAdminDetailsResponse(request(action,{...fields,action:'edit',id,status:'open',updated_at:editDate}),db,action)
 assert.equal(stale.status,409)
 assert.equal((await stale.json()).code,'platform_operation_unknown')
 assert.deepEqual(writes[1].where,[['id',id],['kind','permits'],['status','open'],['updated_at',editDate]])
 assert.equal(writes.length,2)
 const invalid=await finalAdminDetailsResponse(request(action,{...fields,deadline:'2026-02-30'}),db,action)
 assert.equal(invalid.status,422)
 assert.equal(writes.length,2)
})

const approveBilling='components/administration/billing-profile.tsx#approve'
const revision='2035-09-10T12:00:00.123456Z'
const syntheticBase='01234567'
const enterprise=syntheticBase+String(97-Number(syntheticBase)%97).padStart(2,'0')
const billingRecord={singleton:true,updated_at:revision,name:'Fixture organisation',street_address:'Fixture street 1',
 postal_code:'1000',city:'Fixture city',country_code:'BE',enterprise_number:enterprise,
 vat_number:'BE'+enterprise,peppol_endpoint:'0208:'+enterprise,iban:'',tax_registration:''}
function profileFixture({profile=billingRecord,writeRows=[{singleton:true}],readError=null,writeError=null,role='admin',writeResponse}={}){
 const changes=[],reads=[]
 const actor={id,role,effective_role:role,approved:true,account_blocked:false,is_owner:false}
 const db={auth:{getUser:async()=>({data:{user:{id}},error:null})},
  rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?role==='admin':null,error:null}),
  from(table){
   assert.equal(table,'admin_billing_profile')
   let columns,changeset,active
   const filters=[]
   const q={select(value){columns=value;return q},eq(k,v){filters.push([k,v]);return q},
    update(value){changeset=value;return q},
    insert(value){changeset=value;return q},
    retry(enabled){assert.equal(enabled,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);active=signal;return q},
    async maybeSingle(){reads.push({columns,filters});return {data:profile,error:readError}},
    then(ok,bad){changes.push({columns,filters,changeset});return Promise.resolve(writeResponse?writeResponse(active):{data:writeRows,error:writeError}).then(ok,bad)},
   }
   return q
  }}
 return {db,reads,changes}
}
test('billing approval is recorded only for exactly the validated current revision',async()=>{
 const f=profileFixture()
 const res=await finalAdminDetailsResponse(request(approveBilling,{version:revision,admin_finance_workspace:'admin'}),f.db,approveBilling)
 assert.equal(res.status,200)
 assert.equal((await res.json()).refresh,true)
 assert.deepEqual(f.reads,[{columns:'*',filters:[['singleton',true]]}])
 assert.equal(f.changes.length,1)
 const [write]=f.changes
 assert.deepEqual(write.filters,[['singleton',true],['updated_at',revision]])
 assert.equal(write.columns,'singleton')
 assert.equal(write.changeset.approved_by,id)
 assert.ok(Number.isFinite(Date.parse(write.changeset.approved_at)))
 assert.deepEqual(Object.keys(write.changeset),['approved_by','approved_at'])
})
test('invalid, expired and unwritable billing profiles do not appear approved in either workspace',async()=>{
 for(const [options,version,expectsWrite] of [
  [{profile:null},revision,false],
  [{readError:new Error('Synthetic read failure')},revision,false],
  [{},'old-revision',false],
  [{profile:{...billingRecord,peppol_endpoint:''}},revision,false],
  [{writeRows:[]},revision,true],
  [{writeRows:[{singleton:false}]},revision,true],
  [{writeRows:[{singleton:'true'}]},revision,true],
  [{writeError:{code:'503'}},revision,true],
  [{writeError:{code:'42501'}},revision,true],
 ]){
  for(const admin of [false,true]){
   const f=profileFixture(options)
   const fields={version,...(admin?{admin_finance_workspace:'admin'}:{})}
   const res=await finalAdminDetailsResponse(request(approveBilling,fields),f.db,approveBilling)
   const explicitRejection=options.writeError?.code==='42501'
   if(options.readError||expectsWrite&&!explicitRejection){
    assert.equal(res.status,409)
    assert.equal((await res.json()).code,'platform_operation_unknown')
   }else{
    assert.deepEqual(await res.json(),{redirect:(admin?'/admin/management/finance/billing':'/portals/administration/modules/settings')+'?billing=error'})
   }
   assert.equal(f.changes.length,expectsWrite?1:0)
  }
 }
 const officeNoApproval=profileFixture({role:'staff'})
 assert.equal((await finalAdminDetailsResponse(request(approveBilling,{version:revision}),officeNoApproval.db,approveBilling)).status,422)
 assert.deepEqual(officeNoApproval.reads,[])
 assert.deepEqual(officeNoApproval.changes,[])
})

test('finance contact updates stay in the selected workspace and never pretend a missing row saved',async()=>{
 const action='app/(app)/portals/administration/finance/page.tsx#updateCounterparty'
 for(const [admin,writeRows] of [[false,[{id}]],[true,[{id}]],[false,[]]]){
  const actor={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
  const writes=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id}},error:null})},
   rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?true:null,error:null}),
   from(table){
    assert.equal(table,'admin_counterparties')
    let value,columns
    const filters=[]
    const q={update(patch){value=patch;return q},eq(k,v){filters.push([k,v]);return q},
     select(fields){columns=fields;return q},
     then(ok,bad){writes.push({value,columns,filters});return Promise.resolve({data:writeRows,error:null}).then(ok,bad)},
    }
    return q
   }
  }
  const fields={counterparty_id:id,name:' Synthetic partner ',kind:'supplier',country_code:' be ',email:'test@example.invalid',
   payment_terms_days:'30',...(admin?{admin_finance_workspace:'admin'}:{})}
  const response=await finalFinanceResponse(request(action,fields),db,action)
  assert.deepEqual(await response.json(),{redirect:(admin?'/admin/management/finance':'/portals/administration/finance')+(writeRows.length?'':'?contactUnconfirmed=1')})
  assert.deepEqual(writes,[{value:{name:'Synthetic partner',kind:'supplier',email:'test@example.invalid',street_address:null,
   postal_code:null,city:null,country_code:'BE',iban:null,bic:null,payment_terms_days:30,vat_number:null,
   enterprise_number:null,peppol_endpoint:null},columns:'id',filters:[['id',id]]}])
  writes.length=0
  for(const payment_terms_days of ['366','1e2','0x10','1.0','+30','-1',new File(['30'],'term.txt')]){
   assert.deepEqual(await (await finalFinanceResponse(request(action,{...fields,payment_terms_days}),db,action)).json(),
    {redirect:(admin?'/admin/management/finance':'/portals/administration/finance')+'?error=1'})
   assert.deepEqual(writes,[])
  }

 }
})

test('Peppol save rejects a receipt for another record without replaying a write',async()=>{
 const wrong='bbb16c71-1399-436e-a5ea-a2f3eacc965f'
 for(const action of [metadata,lineAction])for(const writeRows of [[{id:wrong}],[{}],[],[{id},{id:wrong}]]){
  const writes=[]
  const fields={document_id:id,line_id:'bbb16c71-1399-436e-a5ea-a2f3eacc965e',buyer_reference:'TEST',unit_code:'H87'}
  const res=await finalAdminDetailsResponse(request(action,fields),peppolDb({writes,writeRows}),action)
  assert.equal(res.status,409)
  assert.equal((await res.json()).code,'platform_operation_unknown')
  assert.equal(writes.length,1)
 }
})

test('operational review rejects an unsafe transition or empty explanation without mutating the case',async()=>{
 const action='components/administration/operational-work-queue.tsx#saveCase'
 for(const [operation,note,submitted,expected,willWrite] of [
  ['rejected','',true,422,false],
  ['rejected','  x ',true,422,false],
  ['rejected','x'.repeat(2001),true,422,false],
  ['rejected','Valid review reason',false,422,false],
  ['rejected','Valid review reason',true,200,true],
  ['approved','',true,200,true],
  ['unsupported','Valid review reason',true,422,false],
 ]){
  const writes=[]
  const actor={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
  const db={
   auth:{getUser:async()=>({data:{user:{id}},error:null})},
   rpc:async name=>({data:name==='upt_current_session_context'?[actor]:true,error:null}),
   from(table){
    assert.equal(table,'admin_operational_obligations')
    const where=[]
    let patch
    const q={eq:(...pair)=>{where.push(pair);return q},select:()=>q,update(fields){patch=fields;return q},
     retry:()=>q,abortSignal:()=>q,async maybeSingle(){
      if(!patch){
       assert.deepEqual(where,[['id',id],['kind','permits'],['status','submitted']])
       return {data:submitted?{created_by:id}:null,error:null}
      }
      writes.push({patch,where})
      return {data:{id},error:null}
     }}
    return q
   },
  }
  const timestamp='2036-03-01T12:13:14.000000Z'
  const response=await finalAdminDetailsResponse(request(action,{id,kind:'permits',action:operation,status:'submitted',note,updated_at:timestamp}),db,action)
  assert.equal(response.status,expected)
  assert.deepEqual(writes,willWrite?[{patch:operation==='rejected'?{status:operation,review_note:note}:{status:operation},
   where:[['id',id],['kind','permits'],['status','submitted'],['updated_at',timestamp]]}]:[])
 }
})

for(const action of [metadata,lineAction]){
 test(`Peppol ${action.split("#")[1]} never edits an invoice when its eligibility read is mismatched or unconfirmed`,async()=>{
  for(const lookup of [
   {data:{id:'b80a00d8-1451-4e66-8a5e-b99b8705cd11',status:'draft'},error:null},
   {data:{id,status:'draft'},error:{code:'timeout'}},
   {data:{id,status:'unexpected'},error:null},
  ]){
   const writes=[]
   const response=await finalAdminDetailsResponse(request(action,{document_id:id,line_id:id}),peppolDb({writes,read:()=>lookup}),action)
   assert.deepEqual(await response.json(),{redirect:'/portals/administration/finance?error=1'})
   assert.deepEqual(writes,[])
  }
 })
 test(`Peppol ${action.split("#")[1]} does not write after a disconnected document lookup`,async()=>{
  const writes=[],controller=new AbortController()
  let signal
  const read=(transport,columns,where)=>{
   signal=transport
   controller.abort()
   assert.equal(columns,'id,status')
   assert.deepEqual(where,[['id',id]])
   return {data:{id,status:'draft'},error:null}
  }
  await finalAdminDetailsResponse(request(action,{document_id:id,line_id:id},controller.signal),peppolDb({writes,read}),action)
  assert.ok(signal?.aborted)
  assert.deepEqual(writes,[])
 })
}

for(const [action,fields,mode] of [
 [billing,{version:revision},'office'],
 [approveBilling,{version:revision,admin_finance_workspace:'admin'},'admin'],
 [metadata,{document_id:id},'office'],
 ['components/administration/operational-work-queue.tsx#saveCase',{kind:'logistics',title:'Fixture delivery'},'office'],
]){
 test(`Administration ${action.split("#")[1]} stops after a dropped ${mode} permission lookup`,async()=>{
  const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
  const actor={id,role:mode==='admin'?'admin':'staff',effective_role:mode==='admin'?'admin':'staff',approved:true,account_blocked:false,is_owner:false}
  const lookups=[],tableReads=[]
  const accessRpc=mode==='admin'?'upt_is_admin':'upt_my_portal_assignments'
  let active
  const db={
   auth:{getUser:async()=>({data:{user:{id}},error:null})},
   rpc(name){
    lookups.push(name)
    if(name==='upt_current_session_context')return Promise.resolve({data:[actor],error:null})
    assert.equal(name,accessRpc)
    const response={data:mode==='admin'?true:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}
    const q={retry(enabled){assert.equal(enabled,false);return q},
     abortSignal(signal){active=signal;return q},
     then(resolve,reject){started.resolve();return reply.promise.then(()=>response).then(resolve,reject)},
    }
    return q
   },
   from(table){tableReads.push(table);throw Error('Unexpected follow-up query')},
  }
  const pending=finalAdminDetailsResponse(request(action,fields,controller.signal),db,action)
  await started.promise
  controller.abort()
  const result=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  reply.resolve()
  await pending
  assert.ok(active?.aborted)
  assert.equal(result?.status,503)
  assert.deepEqual(lookups,['upt_current_session_context',accessRpc])
  assert.deepEqual(tableReads,[])
 })
}

for(const action of [billing,approveBilling]){
 test(`Billing ${action.split("#")[1]} stops waiting on disconnection and never claims the write was saved`,async()=>{
  const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
  let signal
  const fixture=profileFixture({writeResponse(active){signal=active;started.resolve();return reply.promise}})
  const pending=finalAdminDetailsResponse(request(action,{version:revision,admin_finance_workspace:'admin'},controller.signal),fixture.db,action)
  await started.promise
  controller.abort()
  const result=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  reply.resolve({data:[{singleton:true}],error:null})
  await pending
  assert.ok(signal?.aborted)
  assert.equal(result?.status,409)
  assert.equal((await result.json()).code,'platform_operation_unknown')
  assert.equal(fixture.changes.length,1)
 })
}

test('Operational approval does not update a case after its submitted-state check disconnects',async()=>{
 const action='components/administration/operational-work-queue.tsx#saveCase'
 const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 const actor={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
 let signal,writes=0
 const db={
  auth:{getUser:async()=>({data:{user:{id}},error:null})},
  rpc:async name=>({data:name==='upt_current_session_context'?[actor]:true,error:null}),
  from(table){
   assert.equal(table,'admin_operational_obligations')
   const q={eq:()=>q,select:()=>q,retry(value){assert.equal(value,false);return q},
    abortSignal(active){signal=active;return q},update(){writes++;return q},
    maybeSingle(){started.resolve();return reply.promise},
   }
   return q
  }
 }
 const pending=finalAdminDetailsResponse(request(action,{id,kind:'permits',action:'approved',status:'submitted'},controller.signal),db,action)
 await started.promise
 controller.abort()
 const result=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
 reply.resolve({data:{created_by:id},error:null})
 await pending
 assert.ok(signal?.aborted)
 assert.equal(result?.status,503)
 assert.equal(writes,0)
})

test('Inventory purchase receipt aborts a disconnected write without repeating it',async()=>{
 const action='components/administration/inventory-receipts.tsx#receive'
 const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 const actor={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
 const writes=[]
 let signal
 const db={
  auth:{getUser:async()=>({data:{user:{id}},error:null})},
  rpc(name,args){
   if(name==='upt_current_session_context')return Promise.resolve({data:[actor],error:null})
   if(name==='upt_is_admin')return Promise.resolve({data:true,error:null})
   assert.equal(name,'upt_receive_invoice_inventory')
   writes.push(args)
   const q={retry(value){assert.equal(value,false);return q},
    abortSignal(active){signal=active;started.resolve();return reply.promise}}
   return q
  }
 }
 const pending=finalAdminDetailsResponse(request(action,{request:id,line:id,item:id,quantity:'4'},controller.signal),db,action)
 await started.promise
 controller.abort()
 const result=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
 reply.resolve({data:true,error:null})
 await pending
 assert.ok(signal?.aborted)
 assert.equal(result?.status,409)
 assert.equal((await result.json()).code,'platform_operation_unknown')
 assert.deepEqual(writes,[{p_request:id,p_line:id,p_item:id,p_quantity:4}])
})

test('native contact creation and edits require one textual value per field',async()=>{
 const actor={id,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
 for(const endpoint of ['createCounterparty','updateCounterparty'])for(const adminTool of [true,false])
 for(const [field,value] of [['name',['First','Other']],['city',['Aalst','Leuven']],
  ['street_address',new File(['Address'],'unit.txt')],['name',new File(['Contact'],'unit.txt')],['kind','unknown']]){
  let touched=0
  const db={
   auth:{getUser:async()=>({data:{user:{id}},error:null})},
   rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?true:null,error:null}),
   from(){touched++;throw Error('Unexpected finance access')},
  }
  const action='app/(app)/portals/administration/finance/page.tsx#'+endpoint
  const fields={counterparty_id:id,name:'Test supplier',kind:'supplier',
   ...(adminTool?{admin_finance_workspace:'admin'}:{}),[field]:value}
  const result=await finalFinanceResponse(request(action,fields),db,action)
  assert.deepEqual(await result.json(),{redirect:(adminTool?'/admin/management/finance':'/portals/administration/finance')+'?error=1'})
  assert.equal(touched,0,endpoint+' '+field)
 }
})

test('Worker Peppol refuses impossible or contradictory inputs without loading or updating the invoice',async()=>{
 const fixtures=[
  [metadata,{document_id:[id,id]}],[metadata,{order_reference:['old','new']}],
  [metadata,{buyer_reference:new File(['ignored'],'draft.txt')}],
  [metadata,{delivery_date:'0000-01-01'}],[metadata,{delivery_date:'2029-02-29'}],
  [metadata,{delivery_country:'Belgium'}],[metadata,{buyer_reference:'x'.repeat(201)}],
  [metadata,{order_reference:'x'.repeat(201)}],[metadata,{order_reference:'a\u0001b'}],
  [metadata,{admin_finance_workspace:['office','admin']}],
  [lineAction,{unit_code:['C62','H87']}],[lineAction,{unit_code:'INVALID'}],
  [lineAction,{vat_category:'UNKNOWN'}],[lineAction,{vat_exemption_reason:'x'.repeat(501)}],
  [lineAction,{vat_exemption_reason:'a\u0001b'}],
 ]
 for(const [action,fields] of fixtures){
  const writes=[]
  let reads=0
  const response=await finalAdminDetailsResponse(request(action,{document_id:id,line_id:id,...fields}),
   peppolDb({writes,read:()=>{reads++;return {data:{id,status:'draft'},error:null}}}),action)
  assert.deepEqual(await response.json(),{redirect:'/portals/administration/finance?error=1'})
  assert.equal(reads,0)
  assert.deepEqual(writes,[])
 }
})
test('Worker Peppol clears blank optional fields without inventing invoice metadata',async()=>{
 for(const [action,fields,patch] of [
  [metadata,{buyer_reference:'',order_reference:'PO-42 ',delivery_date:'2028-02-29',delivery_country:' be '},
   {buyer_reference:null,order_reference:'PO-42',delivery_date:'2028-02-29',delivery_country:'BE'}],
  [lineAction,{unit_code:'',vat_category:'',vat_exemption_reason:'   '},
   {unit_code:'C62',vat_category:null,vat_exemption_reason:null}],
 ]){
  const writes=[]
  const result=await finalAdminDetailsResponse(request(action,{document_id:id,line_id:id,...fields}),peppolDb({writes}),action)
  assert.equal((await result.json()).refresh,true)
  assert.deepEqual(writes.map(([,row])=>row),[patch])
 }
})

test('billing profile saves only an authoritative first record or the exact loaded revision',async()=>{
 const fields={name:'  Fixture organisation  ',city:' Gentle city ',country_code:' be ',
  vat_number:' be 0123.456.789 ',street_address:' Fixture address 1 ',postal_code:' 9000 ',
  peppol_endpoint:' 0208:0123456789 ',enterprise_number:' 0123.456.789 ',iban:' ',tax_registration:' '}
 const expected={name:'Fixture organisation',city:'Gentle city',country_code:'BE',vat_number:'BE0123456789',
  street_address:'Fixture address 1',postal_code:'9000',peppol_endpoint:'0208:0123456789',
  enterprise_number:'0123456789',iban:'',tax_registration:''}
 for(const [profile,version] of [[null,''],[billingRecord,revision]]){
  const f=profileFixture({profile})
  const response=await finalAdminDetailsResponse(request(billing,{...fields,version}),f.db,billing)
  assert.equal(response.status,200)
  assert.equal((await response.json()).refresh,true)
  assert.deepEqual(f.reads,[{columns:'singleton,updated_at',filters:[['singleton',true]]}])
  assert.deepEqual(f.changes,[{columns:'singleton',filters:profile?[['singleton',true],['updated_at',revision]]:[],
   changeset:profile?expected:{...expected,singleton:true}}])
 }
 for(const [officePatch,profile,version,outcome,stored] of [
  [{city:'Old city\nOther city'},billingRecord,revision,'rejected',false],
  [{street_address:'x'.repeat(301)},null,'','rejected',false],
  [{},billingRecord,'','rejected',false],
  [{},null,revision,'rejected',false],
  [{},{singleton:true},'','uncertain',false],
  [{},[],revision,'uncertain',false],
  [{},billingRecord,revision,'rejected',true],
 ]){
  const f=profileFixture({profile,...(stored?{writeError:{code:'23514'}}:{})})
  const response=await finalAdminDetailsResponse(request(billing,{...fields,...officePatch,version}),f.db,billing)
  assert.equal(f.changes.length,stored?1:0)
  assert.equal(response.status,outcome==='uncertain'?409:200)
  const reply=await response.json()
  if(outcome==='uncertain')assert.equal(reply.code,'platform_operation_unknown')
  else assert.deepEqual(reply,{redirect:'/portals/administration/modules/settings?billing=error'})
 }
})
