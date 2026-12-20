import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../lib/migration/wire.ts'
import {finalAdminDetailsResponse} from '../modern/src/api/native-final-admin-details.ts'
import {peppolInput} from './fixtures/peppol-input.mjs'

const [actor,doc,line]=[1,2,3].map(n=>'d5700000-0000-4000-8000-'+String(n).padStart(12,'0'))
const finance='/admin/management/finance',office='/portals/administration/finance'
const billing='/admin/management/finance/billing',officeBilling='/portals/administration/modules/settings'
const origin='https://office.fixture.invalid'
const revision='2030-07-14T20:01:07.123456+00:00'
const profile={...peppolInput().seller,singleton:true,updated_at:revision}
const ok=data=>({data,error:null})
const rejected={data:null,error:{code:'23514'}}
const readBilling={table:'admin_billing_profile',select:'singleton,updated_at',filters:[['singleton',true]]}
const readApproval={...readBilling,select:'*'}
const readDocument={table:'admin_financial_documents',select:'id,status',filters:[['id',doc]]}
const roleRead=['upt_is_admin',{uid:actor}]
const staffGrants=['upt_my_portal_assignments',undefined]

function fixture(options={}){
 const reads=[],writes=[],rpcs=[]
 const role=options.role??'admin'
 const person={id:actor,approved:true,account_blocked:false,is_owner:false,role,effective_role:role}
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_current_session_context')return Promise.resolve(ok([person]))
   rpcs.push([name,args])
   if(name==='upt_is_admin')return Promise.resolve(options.adminRead??ok(role==='admin'))
   assert.equal(name,'upt_my_portal_assignments')
   return Promise.resolve(ok([{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]))
  },
  from(table){
   let select,method,values,signal
   const filters=[]
   const query={
    select(value){select=value;return query},
    eq(key,value){filters.push([key,value]);return query},
    update(value){method='update';values=value;return query},
    insert(value){method='insert';values=value;return query},
    retry(flag){assert.equal(flag,false);return query},
    abortSignal(value){signal=value;return query},
    maybeSingle(){return query},
    then(resolve,reject){
     assert.ok(signal instanceof AbortSignal)
     assert.equal(signal.aborted,false)
     assert.ok(['admin_billing_profile','admin_financial_documents','admin_financial_lines'].includes(table))
     if(method){
      writes.push({table,select,filters,method,values})
      return Promise.resolve(options.write??ok(table==='admin_billing_profile'?[{singleton:true}]:{id:table==='admin_financial_documents'?doc:line})).then(resolve,reject)
     }
     reads.push({table,select,filters})
     return Promise.resolve(options.read??ok(table==='admin_billing_profile'?profile:{id:doc,status:'draft'})).then(resolve,reject)
    },
   }
   return query
  },
 }
 return {db,reads,writes,rpcs}
}
async function submit(desk,name,values){
 const area=['save','approve'].includes(name)?'billing-profile':'peppol-document-fields'
 const action='components/administration/'+area+'.tsx#'+name
 const form=new FormData(),body=new FormData()
 for(const [key,value] of Object.entries(values))for(const item of Array.isArray(value)?value:[value])form.append(key,item)
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 const result=await finalAdminDetailsResponse(new Request(origin+'/api/migration/actions',{
  method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Accept-Language':'en'},body,
 }),desk.db,action)
 assert.equal(result.headers.get('cache-control'),'private, no-store')
 return [result.status,await result.json()]
}
const expectSuccess=([status,packet])=>{assert.equal(status,200);assert.equal(packet.refresh,true)}
const expectRedirect=(result,path)=>assert.deepEqual(result,[200,{redirect:path}])
const billForm={...peppolInput().seller,version:revision,admin_finance_workspace:'admin'}
const refs={document_id:doc.toUpperCase(),buyer_reference:' Event desk 42 ',delivery_country:' be ',delivery_date:'2030-07-14'}
const item={document_id:doc.toUpperCase(),line_id:line.toUpperCase(),unit_code:'HUR',vat_category:'E',vat_exemption_reason:' Filed supporting note '}

test('Original native billing save inserts only for a confirmed absent profile and updates only the current revision',async()=>{
 for(const newProfile of [false,true]){
  const f=fixture({read:ok(newProfile?null:profile)})
  const result=await submit(f,'save',{...billForm,version:newProfile?'':revision,name:' Fictieve BV ',
   enterprise_number:'00.000.001.96',vat_number:' be.0000000196 ',iban:'BE68 5390 0754 7034'})
  expectSuccess(result)
  assert.deepEqual(f.reads,[readBilling])
  assert.equal(f.writes.length,1)
  const [stored]=f.writes
  assert.deepEqual(stored.filters,newProfile?[]:[['singleton',true],['updated_at',revision]])
  assert.equal(stored.method,newProfile?'insert':'update')
  assert.equal(stored.values.singleton,newProfile?true:undefined)
  assert.deepEqual([stored.values.name,stored.values.enterprise_number,stored.values.vat_number,stored.values.iban],
   ['Fictieve BV','0000000196','BE0000000196','BE68539007547034'])
  assert.deepEqual(f.rpcs,[roleRead])
 }
})

test('Original native billing leaves unconfirmed and invalid decisions in the billing workspace without repeating a write',async()=>{
 for(const [operation,fields,options,path,reads,writes] of [
  ['save',{...billForm,name:'N'.repeat(301)},{},billing,0,0],
  ['save',{...billForm,version:'stale'},{},billing,1,0],
  ['save',{...billForm},{write:rejected},billing,1,1],
  ['save',{name:'Office',version:revision},{role:'staff',write:rejected},officeBilling,1,1],
  ['save',{...billForm},{write:ok([])},null,1,1],
  ['save',{...billForm},{read:ok({singleton:true})},null,1,0],
  ['approve',{...billForm},{read:ok(null)},billing,1,0],
  ['approve',{...billForm,version:'stale'},{},billing,1,0],
  ['approve',{...billForm},{read:ok({...profile,name:''})},billing,1,0],
  ['approve',{...billForm},{write:rejected},billing,1,1],
  ['approve',{...billForm},{write:ok([])},null,1,1],
 ]){
  const f=fixture(options), result=await submit(f,operation,fields)
  if(path)expectRedirect(result,path+'?billing=error')
  else {
   assert.equal(result[0],409)
   assert.equal(result[1].code,'platform_operation_unknown')
   assert.equal(result[1].refresh,undefined)
  }
  assert.equal(f.reads.length,reads)
  assert.equal(f.writes.length,writes)
  if(reads)assert.deepEqual(f.reads,[operation==='approve'?readApproval:readBilling])
 }
 const f=fixture()
 expectSuccess(await submit(f,'approve',billForm))
 const [record]=f.writes
 assert.equal(record.values.approved_by,actor)
 assert.ok(Number.isFinite(Date.parse(record.values.approved_at)))
 assert.deepEqual(record.filters,[['singleton',true],['updated_at',revision]])
})

test('Original native Peppol corrections use only the selected document and invoice line in the originating workspace',async()=>{
 for(const [operation,fields,options,redirect,filters,read] of [
  ['saveReferences',{...refs,admin_finance_workspace:'admin'},{read:ok({id:doc,status:'issued'})},null,[['id',doc],['status','issued']],true],
  ['saveReferences',{...refs,admin_finance_workspace:'admin',buyer_reference:[refs.buyer_reference,'older value']},{},finance,null,false],
  ['saveReferences',refs,{read:ok({id:doc,status:'void'})},office,null,true],
  ['saveReferences',refs,{read:ok({id:doc,status:'issued'}),role:'staff'},'blocked',null,true],
  ['saveReferences',{...refs,admin_finance_workspace:'admin'},{write:rejected},finance,[['id',doc],['status','draft']],true],
  ['saveLine',item,{role:'staff'},null,[['id',line],['document_id',doc]],true],
  ['saveLine',{...item,admin_finance_workspace:'admin',unit_code:'UNKNOWN'},{},finance,null,false],
  ['saveLine',item,{read:ok({id:doc,status:'issued'})},office,null,true],
  ['saveLine',{...item,admin_finance_workspace:'admin'},{write:rejected},finance,[['id',line],['document_id',doc]],true],
 ]){
  const f=fixture(options), result=await submit(f,operation,fields)
  if(redirect==='blocked'){assert.equal(result[0],422);assert.equal(result[1].code,'action_failed')}
  else if(redirect)expectRedirect(result,redirect+'?error=1')
  else expectSuccess(result)
  assert.deepEqual(f.reads,read?[readDocument]:[])
  assert.equal(f.writes.length,filters?1:0)
  if(filters){
   const [stored]=f.writes
   assert.deepEqual(stored.filters,filters)
   assert.deepEqual(stored.values,operation==='saveLine'
    ?{unit_code:'HUR',vat_category:'E',vat_exemption_reason:'Filed supporting note'}
    :{buyer_reference:'Event desk 42',order_reference:null,delivery_country:'BE',delivery_date:'2030-07-14'})
  }
  if(options.role==='staff')assert.deepEqual(f.rpcs,[staffGrants])
 }
})

test('billing approval retains the selected revision across a concurrent profile change and explicit retry',async()=>{
 const next='2030-07-14T20:01:07.123457+00:00'
 const fresh={...profile,updated_at:next,city:'Aalst'}
 const staffForm={...billForm,admin_finance_workspace:'office'}
 for(const row of [
  {name:'staff can save office profile',action:'save',form:staffForm,opts:{role:'staff'},status:200,read:true,write:true},
  {name:'verified role unavailable',action:'approve',form:billForm,opts:{adminRead:{data:null,error:{code:'unavailable'}}},status:503},
  {name:'office cannot approve without administrative review role',action:'approve',form:staffForm,opts:{role:'staff'},status:422},
  {name:'invalid structured VAT identity',action:'approve',form:billForm,opts:{read:ok({...profile,vat_number:'BE-not-valid'})},status:200,error:billing,read:true},
  {name:'non-string profile revision is unavailable',action:'approve',form:billForm,opts:{read:ok({...profile,updated_at:7})},status:409,read:true},
  {name:'blank profile revision is unavailable',action:'save',form:billForm,opts:{read:ok({...profile,updated_at:'   '})},status:409,read:true},
  {name:'ambiguous read cannot create an empty profile',action:'save',form:{...billForm,version:''},opts:{read:{data:null,error:{code:'temporary'}}},status:409,read:true},
  {name:'another edit won before submitting approval',action:'approve',form:billForm,opts:{read:ok(fresh)},status:200,error:billing,read:true},
  {name:'another edit won during approval',action:'approve',form:billForm,opts:{write:ok([])},status:409,read:true,write:true},
  {name:'authoritative database deferral returns to the office',action:'approve',form:staffForm,opts:{write:{data:[{singleton:true}],error:{code:'23505'}}},status:200,error:officeBilling,read:true,write:true},
  {name:'old ambiguous operation is never replayed',action:'approve',form:billForm,opts:{write:{data:[{singleton:true}],error:{code:'temporary'}}},status:409,read:true,write:true},
  {name:'two rows cannot prove approval of the singleton',action:'approve',form:billForm,opts:{write:ok([{singleton:true},{singleton:true}])},status:409,read:true,write:true},
  {name:'malformed confirmation is not enough',action:'approve',form:billForm,opts:{write:ok([[{singleton:true}]])},status:409,read:true,write:true},
  {name:'re-read and explicitly approve the fresh revision',action:'approve',form:{...billForm,version:next},opts:{read:ok(fresh)},status:200,read:true,write:true},
 ]){
  const desk=fixture(row.opts)
  const [http,result]=await submit(desk,row.action,row.form)
  assert.equal(http,row.status,row.name)
  if(row.error)assert.deepEqual(result,{redirect:row.error+'?billing=error'},row.name)
  else if(http===200)assert.equal(result.refresh,true,row.name)
  else if(http===409){
   assert.equal(result.code,'platform_operation_unknown',row.name)
   assert.equal(result.refresh,undefined,row.name)
  }
  assert.deepEqual(desk.reads,row.read?[row.action==='save'?readBilling:readApproval]:[],row.name)
  assert.equal(desk.writes.length,row.write?1:0,row.name)
  if(row.write){
   assert.deepEqual(desk.writes[0].filters,[['singleton',true],['updated_at',row.form.version]],row.name)
   assert.equal(desk.writes[0].values.approved_by,row.action==='approve'?actor:undefined,row.name)
  }
 }
})
