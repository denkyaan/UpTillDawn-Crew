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
function request(action,fields){
 const form=new FormData()
 for(const [key,value] of Object.entries(fields))form.set(key,value)
 const body=new FormData()
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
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
     maybeSingle:async()=>({data:table==='admin_billing_profile'?{updated_at:'latest'}:{id,status:'void'},error:null}),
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
function peppolDb({writes,errorOnWrite=null,status='draft',writeRows=[{id}]}){
 const actor={id,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false}
 return {
  auth:{getUser:async()=>({data:{user:{id}},error:null})},
  rpc:async name=>({data:name==='upt_current_session_context'?[actor]:name==='upt_is_admin'?false:[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}],error:null}),
  from(table){
   let value=null
   const where=[]
   const q={eq:(...pair)=>{where.push(pair);return q},update:patch=>{value=patch;return q},select:()=>q,
    maybeSingle:async()=>({data:{status},error:null}),
    then:(ok,bad)=>{if(value)writes.push([table,value,where]);return Promise.resolve({data:writeRows,error:errorOnWrite}).then(ok,bad)}}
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
 assert.deepEqual(await stale.json(),{redirect:'/portals/administration/finance?error=1'})
 assert.equal(writes.length,1)
})
test('Peppol line saves only the requested invoice line on a draft and respects missing or invalid values',async()=>{
 const fields={document_id:id,line_id:'bbb16c71-1399-436e-a5ea-a2f3eacc965e',unit_code:'',vat_category:'E',vat_exemption_reason:'Exempt fixture'}
 const writes=[]
 const res=await finalAdminDetailsResponse(request(lineAction,fields),peppolDb({writes}),lineAction)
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
    then:(ok,bad)=>{writes.push({table,method,value,where});return Promise.resolve({data:method==='update'?[]:[{id}],error:null}).then(ok,bad)}}
   return q
  }
 }
 const fields={kind:'permits',title:'Fixture permit',details:'Synthetic preparation',deadline:'2026-07-18'}
 const created=await finalAdminDetailsResponse(request(action,{...fields,event:id}),db,action)
 assert.equal((await created.json()).refresh,true)
 assert.deepEqual(writes[0],{table:'admin_operational_obligations',method:'insert',value:{
  kind:'permits',title:'Fixture permit',details:'Synthetic preparation',event_id:id,due_at:'2026-07-18T21:59:59.000Z',created_by:id
 },where:[]})
 const editDate='2026-07-17T14:00:00.123456Z'
 const stale=await finalAdminDetailsResponse(request(action,{...fields,action:'edit',id,status:'open',updated_at:editDate}),db,action)
 assert.equal(stale.status,422)
 assert.deepEqual(writes[1].where,[['id',id],['kind','permits'],['status','open'],['updated_at',editDate]])
 assert.equal(writes.length,2)
 const invalid=await finalAdminDetailsResponse(request(action,{...fields,deadline:'2026-02-30'}),db,action)
 assert.equal(invalid.status,422)
 assert.equal(writes.length,2)
})
