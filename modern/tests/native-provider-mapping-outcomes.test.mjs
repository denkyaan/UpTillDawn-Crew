import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeProviderMappingCreate,nativeProviderMappingUpdate,nativeProviderTransactionsImport} from '../src/api/native-provider-mutations.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,mapping]=[key(1),key(2),key(3)]
const origin='https://fixture.invalid'
function request(method,body,encoded=false){
 return new Request(origin+'/api/administration/provider-mappings',{
  method,headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
  body:encoded?body:JSON.stringify(body),
 })
}
function fixture({exists=true,eventError=null,writeError=null,writeRow=true}={}){
 const changes=[],reads=[]
 const db={from(table){
  let mode='read',patch,columns,criteria=[]
  const q={
   select(fields){columns=fields;return q},
   eq(k,v){criteria.push([k,v]);return q},
   insert(value){mode='insert';patch=value;return q},
   update(value){mode='update';patch=value;return q},
   async single(){
    assert.equal(mode,'insert')
    assert.equal(table,'admin_provider_event_mappings')
    changes.push({mode,patch,columns,criteria})
    return {data:writeRow?{id:mapping,provider:patch.provider,external_event_id:patch.external_event_id,event_id:patch.event_id,enabled:patch.enabled}:null,error:writeError}
   },
   async maybeSingle(){
    if(mode==='read'){
     assert.equal(table,'events');reads.push({columns,criteria})
     return {data:exists?{id:event}:null,error:eventError}
    }
    assert.equal(table,'admin_provider_event_mappings')
    changes.push({mode,patch,columns,criteria})
    return {data:writeRow?{id:mapping,enabled:patch.enabled}:null,error:writeError}
   },
  }
  return q
 }}
 return {db,reads,changes}
}
test('provider mapping creation requires a verified event and never starts active',async()=>{
 const fields={provider:'eventpay',externalEventId:'EARLIER-FEST',eventId:event,enabled:true}
 const valid=fixture()
 const result=await nativeProviderMappingCreate(valid.db,actor,request('POST',fields))
 assert.equal(result.status,201)
 assert.deepEqual((await result.json()).mapping,{id:mapping,provider:'eventpay',external_event_id:'EARLIER-FEST',event_id:event,enabled:false})
 assert.deepEqual(valid.reads,[{columns:'id',criteria:[['id',event]]}])
 assert.deepEqual(valid.changes,[{mode:'insert',patch:{provider:'eventpay',external_event_id:'EARLIER-FEST',event_id:event,enabled:false,created_by:actor},columns:'id,provider,external_event_id,event_id,enabled',criteria:[]}])
 for(const [options,code,status] of [
  [{exists:false},'event_not_found',422],
  [{eventError:new Error('Synthetic database unavailable')},'event_lookup_failed',503],
  [{writeError:{code:'23505'}},'duplicate_mapping',409],
  [{writeError:{code:'503'}},'mapping_write_failed',503],
 ]){
  const f=fixture(options),response=await nativeProviderMappingCreate(f.db,actor,request('POST',fields))
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{error:code})
  assert.equal(f.changes.length,options.writeError?1:0)
 }
 for(const fields of [[],{provider:'not-supported',externalEventId:'EARLIER-FEST',eventId:event}]){
  const f=fixture(),response=await nativeProviderMappingCreate(f.db,actor,request('POST',fields))
  assert.equal(response.status,422)
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.changes,[])
 }
})
test('mapping activation updates exactly one validated id and distinguishes missing from unavailable',async()=>{
 for(const [patch,options,status,body] of [
  [{enabled:true},{},200,{mapping:{id:mapping,enabled:true}}],
  [{enabled:false},{},200,{mapping:{id:mapping,enabled:false}}],
  [{enabled:true},{writeRow:false},404,{error:'not_found'}],
  [{enabled:true},{writeError:{code:'503'}},503,{error:'mapping_update_failed'}],
  [{enabled:true,eventId:event},{},422,{error:'invalid_payload'}],
  [[],{},422,{error:'invalid_payload'}],
 ]){
  const f=fixture(options),response=await nativeProviderMappingUpdate(f.db,mapping,request('PATCH',patch))
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),body)
  assert.deepEqual(f.changes,status===422?[]:[{mode:'update',patch,columns:'id,enabled',criteria:[['id',mapping]]}])
  assert.deepEqual(f.reads,[])
 }
 const invalid=fixture()
 const malformed=await nativeProviderMappingUpdate(invalid.db,mapping,request('PATCH','{',true))
 assert.equal(malformed.status,400)
 assert.deepEqual(await malformed.json(),{error:'invalid_json'})
 assert.equal((await nativeProviderMappingUpdate(invalid.db,'invalid',request('PATCH',{enabled:true}))).status,422)
 assert.deepEqual(invalid.changes,[])
})

test('CSV register reports unconfirmed or rejected outcomes without mistaking them for accepted rows',async()=>{
 const csv='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\nA,EARLIER-FEST,bar,R1,paid,8.35,EUR,2035-01-02T13:00:00Z\n'
 for(const [fixture,error,status,expected] of [
  [{inserted:1,skipped:0},null,200,{result:{inserted:1,skipped:0},preview:{paidCents:835,refundedCents:0,pendingCount:0}}],
  [{inserted:0,skipped:1},null,200,{result:{inserted:0,skipped:1},preview:{paidCents:835,refundedCents:0,pendingCount:0}}],
  [{inserted:1,skipped:1},null,503,{error:'unexpected_import_result'}],
  [{inserted:1,skipped:0},undefined,503,{error:'unexpected_import_result'}],
  [{inserted:1,skipped:0},false,503,{error:'unexpected_import_result'}],
  [{inserted:1,skipped:0},0,503,{error:'unexpected_import_result'}],
  [{inserted:1,skipped:0},'',503,{error:'unexpected_import_result'}],
  [null,{code:'23505'},409,{error:'conflicting_transaction'}],
  [null,{code:'42501'},403,{error:'mapping_inactive'}],
  [null,{code:'22023'},422,{error:'import_rejected'}],
  [null,{code:'503'},503,{error:'unexpected_import_result'}],
  [null,{},503,{error:'unexpected_import_result'}],
  [null,{code:503},503,{error:'unexpected_import_result'}],
 ]){
  const form=new FormData()
  form.set('mappingId',mapping);form.set('file',new File([csv],'provider.csv',{type:'text/csv'}))
  const req=new Request(origin+'/api/administration/provider-transactions',{
   method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:form,
  })
  let imports=0
  const db={
   from(table){
    assert.equal(table,'admin_provider_event_mappings')
    const filters=[]
    const q={select:()=>q,eq(k,v){filters.push([k,v]);return q},
     async maybeSingle(){
      assert.deepEqual(filters,[['id',mapping],['enabled',true]])
      return {data:{id:mapping,event_id:event,provider:'eventpay',external_event_id:'EARLIER-FEST',enabled:true},error:null}
     }}
    return q
   },
   async rpc(name,input){
    imports++
    assert.equal(name,'upt_import_admin_provider_transactions')
    assert.deepEqual(input,{p_mapping:mapping,p_rows:[{
     transactionId:'A',category:'bar',saleReference:'R1',status:'paid',amountCents:835,occurredAt:'2035-01-02T13:00:00.000Z',
    }]})
    return {data:fixture,error}
   },
  }
  const response=await nativeProviderTransactionsImport(db,req)
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),expected)
  assert.equal(imports,1,'an unconfirmed result must not replay the write')
 }
})
