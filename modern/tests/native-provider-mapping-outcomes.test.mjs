import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeProviderMappingCreate,nativeProviderMappingUpdate,nativeProviderTransactionsImport} from '../src/api/native-provider-mutations.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,mapping]=[key(1),key(2),key(3)]
const origin='https://fixture.invalid'

const originalPost=new URL('../../app/api/administration/provider-mappings/route.ts',import.meta.url).href
const originalPatch=new URL('../../app/api/administration/provider-mappings/[id]/route.ts',import.meta.url).href
const hooks=registerHooks({resolve(id,context,next){
 if(!context.parentURL||![originalPost,originalPatch].includes(decodeURIComponent(context.parentURL)))return next(id,context)
 if(id==='next/server')return {url:'data:text/javascript,export const NextResponse=Response',shortCircuit:true}
 if(id==='@/lib/administration/access')return {
  url:'data:text/javascript,'+encodeURIComponent('export const administrationAccess=async()=>globalThis.mappingApiFixture;export const sameOrigin=req=>req.headers.get("origin")===new URL(req.url).origin'),
  shortCircuit:true
 }
 return next(id.startsWith('@/')?new URL('../../'+id.slice(2)+'.ts',import.meta.url).href:id,context)
}})
const [{POST},{PATCH}]=await Promise.all([import(originalPost),import(originalPatch)]).finally(()=>hooks.deregister())

function request(method,body,encoded=false){
 return new Request(origin+'/api/administration/provider-mappings',{
  method,headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
  body:encoded?body:JSON.stringify(body),
 })
}
function fixture({exists=true,eventError=null,writeError=null,writeRow=true,omittedStage}={}){
 const changes=[],reads=[]
 const receipt=(stage,data,error)=>stage===omittedStage?{data}:{data,error}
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
    return receipt('insert',writeRow?{id:mapping,provider:patch.provider,external_event_id:patch.external_event_id,event_id:patch.event_id,enabled:patch.enabled}:null,writeError)
   },
   async maybeSingle(){
    if(mode==='read'){
     assert.equal(table,'events');reads.push({columns,criteria})
     return receipt('read',exists?{id:event}:null,eventError)
    }
    assert.equal(table,'admin_provider_event_mappings')
    changes.push({mode,patch,columns,criteria})
    return receipt('update',writeRow?{id:mapping,enabled:patch.enabled}:null,writeError)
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

for(const runtime of ['original','Worker'])for(const stage of ['read','insert','update']){
 test(runtime+' mapping '+stage+' never continues or repeats after a timed-out database confirmation',async t=>{
  const reached=Promise.withResolvers(),release=Promise.withResolvers(),calls=[]
  let signal
  const db={from(table){
   let action='read'
   const finish=()=>({
    retry(value){assert.equal(value,false);return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){
     calls.push([table,action])
     if(action!==stage)return Promise.resolve({data:{id:event},error:null}).then(resolve,reject)
     reached.resolve()
     return release.promise.then(resolve,reject)
    }
   })
   const q={select:()=>q,eq:()=>q,
    insert(){action='insert';return q},
    update(){action='update';return q},
    single:finish,maybeSingle:finish}
   return q
  }}
  t.mock.timers.enable({apis:['setTimeout']})
  globalThis.mappingApiFixture={ok:true,db,user:{id:actor}}
  t.after(()=>delete globalThis.mappingApiFixture)
  const patch=request('PATCH',{enabled:true})
  const post=request('POST',{provider:'eventpay',externalEventId:'EARLIER-FEST',eventId:event})
  const result=runtime==='original'
   ?stage==='update'?PATCH(patch,{params:Promise.resolve({id:mapping})}):POST(post)
   :stage==='update'?nativeProviderMappingUpdate(db,mapping,patch):nativeProviderMappingCreate(db,actor,post)
  try{
   await reached.promise
   assert.equal(signal.aborted,false)
   t.mock.timers.tick(stage==='read'?3500:7000)
   const response=await result
   assert.equal(response.status,503)
   assert.equal(signal.aborted,true)
   assert.deepEqual(await response.json(),{error:{
    read:'event_lookup_failed',insert:'mapping_write_failed',update:'mapping_update_failed'
   }[stage]})
  }finally{release.resolve({data:{id:stage==='read'?event:mapping,enabled:false},error:null});await result}
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,stage==='update'?[['admin_provider_event_mappings','update']]:
   [['events','read'],...(stage==='insert'?[['admin_provider_event_mappings','insert']]:[])])
 })
}


for(const runtime of ['original','Worker'])test(runtime+' needs explicit provider mapping receipts even when rows look valid',async t=>{
 for(const [stage,status,error,writes] of [
  ['read',503,'event_lookup_failed',0],['insert',503,'mapping_write_failed',1],['update',503,'mapping_update_failed',1],
 ]){
  const f=fixture({omittedStage:stage})
  globalThis.mappingApiFixture={ok:true,db:f.db,user:{id:actor}}
  t.after(()=>delete globalThis.mappingApiFixture)
  const patch=request('PATCH',{enabled:true})
  const post=request('POST',{provider:'eventpay',externalEventId:'EARLIER-FEST',eventId:event})
  const response=runtime==='original'
   ?await (stage==='update'?PATCH(patch,{params:Promise.resolve({id:mapping})}):POST(post))
   :await (stage==='update'?nativeProviderMappingUpdate(f.db,mapping,patch):nativeProviderMappingCreate(f.db,actor,post))
  assert.equal(response.status,status,stage)
  assert.deepEqual(await response.json(),{error})
  assert.equal(f.changes.length,writes)
 }
})

test('CSV import confirms the precise mapping, parsed rows and write counts before reporting success',async t=>{
 const header='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\n'
 const line='A,EARLIER-FEST,bar,R1,paid,8.35,EUR,2035-01-02T13:00:00Z\n'
 const mappingRow={id:mapping,event_id:event,provider:'eventpay',external_event_id:'EARLIER-FEST',enabled:true}
 const scenarios=[
  ['wrong upload envelope',{plain:true},400,'invalid_file',0,0],
  ['missing mapping',{mappingId:null},422,'invalid_import',0,0],
  ['conflicting mapping fields',{duplicateMapping:true},422,'invalid_import',0,0],
  ['two uploads',{duplicateFile:true},422,'invalid_import',0,0],
  ['non-file input',{fileText:'text'},422,'invalid_import',0,0],
  ['empty file',{text:''},422,'invalid_import',0,0],
  ['wrong extension',{filename:'report.txt'},422,'invalid_import',0,0],
  ['exceeds CSV cap',{text:'x'.repeat(1_000_001)},413,'file_too_large',0,0],
  ['missing database envelope',{lookup:null},503,'mapping_unavailable',1,0],
  ['missing lookup status',{lookup:{data:mappingRow}},503,'mapping_unavailable',1,0],
  ['confirmed inactive mapping',{lookup:{data:null,error:null}},409,'mapping_inactive',1,0],
  ['unexpected mapped id',{lookup:{data:{...mappingRow,id:key(4)},error:null}},503,'mapping_unavailable',1,0],
  ['disabled returned mapping',{lookup:{data:{...mappingRow,enabled:false},error:null}},503,'mapping_unavailable',1,0],
  ['database transport failure',{lookupThrows:true},503,'mapping_unavailable',1,0],
  ['extra column',{text:header+line.trimEnd()+',extra\n'},422,'invalid_rows',1,0,'Incorrect column count'],
  ['unrecognized header',{text:header.replace('currency','unit')+line},422,'invalid_rows',1,0,'Invalid transaction header'],
  ['empty statement',{text:header},422,'invalid_rows',1,0,'No transactions'],
  ['malformed CSV',{text:header+line.replace('A,','"broken,')},422,'invalid_rows',1,0],
  ['duplicate transaction',{text:header+line+line},422,'invalid_rows',1,0,'Invalid or duplicate transaction identifier'],
  ['wrong external event',{text:header+line.replace('EARLIER-FEST','OTHER-FEST')},422,'invalid_rows',1,0,'External event mismatch'],
  ['wrong category',{text:header+line.replace(',bar,',',tickets,')},422,'invalid_rows',1,0,'Invalid category, status or currency'],
  ['wrong currency',{text:header+line.replace(',EUR,',',USD,')},422,'invalid_rows',1,0,'Invalid category, status or currency'],
  ['invalid amount string',{text:header+line.replace(',8.35,',',8.351,')},422,'invalid_rows',1,0,'Invalid EUR amount'],
  ['zero amount',{text:header+line.replace(',8.35,',',0.00,')},422,'invalid_rows',1,0,'Invalid amount bounds'],
  ['invalid date',{text:header+line.replace('2035-01-02','2035-02-29')},422,'invalid_rows',1,0,'Invalid timestamp'],
  ['missing write status',{write:{data:{inserted:1,skipped:0}}},503,'unexpected_import_result',1,1],
  ['negative write count',{write:{data:{inserted:-1,skipped:2},error:null}},503,'unexpected_import_result',1,1],
  ['non-integer write count',{write:{data:{inserted:.5,skipped:.5},error:null}},503,'unexpected_import_result',1,1],
  ['unknown write',{writeThrows:true},503,'unexpected_import_result',1,1],
  ['separate paid, refund and pending totals',{
    text:header+line+line.replace('A,','B,').replace(',R1,paid,8.35,',',,refunded,2.50,')+
     line.replace('A,','C,').replace(',paid,',',pending,'),
    write:{data:{inserted:2,skipped:1},error:null},
   },200,{result:{inserted:2,skipped:1},preview:{paidCents:835,refundedCents:250,pendingCount:1}},1,1],
 ]
 for(const [label,o,status,body,readCount,writeCount,diagnostic] of scenarios)await t.test(label,async()=>{
  const form=new FormData()
  if(o.mappingId!==null)form.append('mappingId',mapping)
  if(o.duplicateMapping)form.append('mappingId',key(4))
  const file=new File([o.text??(header+line)],o.filename??'report.csv',{type:'text/csv'})
  form.append('file',o.fileText??file)
  if(o.duplicateFile)form.append('file',file)
  const request=new Request(origin+'/api/administration/provider-transactions',{
   method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:o.plain?'not a form':form,
  })
  const reads=[],writes=[],signals=[],retry=[]
  const q={
   select(columns){assert.equal(columns,'id,event_id,external_event_id,provider,enabled');return q},
   eq(k,v){reads.push([k,v]);return q},
   retry(value){retry.push(value);return q},
   abortSignal(signal){signals.push(signal);return q},
   async maybeSingle(){
    if(o.lookupThrows)throw new Error('fixture lookup interrupted')
    return Object.hasOwn(o,'lookup')?o.lookup:{data:mappingRow,error:null}
   },
  }
  const db={
   from(table){assert.equal(table,'admin_provider_event_mappings');return q},
   rpc(name,args){
    writes.push({name,args})
    const op={
     retry(value){retry.push(value);return op},
     abortSignal(signal){
      signals.push(signal)
      return o.writeThrows?Promise.reject(new Error('fixture write interrupted')):Promise.resolve(o.write)
     },
    }
    return op
   },
  }
  const response=await nativeProviderTransactionsImport(db,request)
  assert.equal(response.status,status)
  const receipt=await response.json()
  if(diagnostic)assert.deepEqual(receipt.errors,[{line:['unrecognized header','empty statement'].includes(label)?1:label==='duplicate transaction'?3:2,message:diagnostic}])
  if(body==='invalid_rows'){assert.equal(receipt.error,body);assert.equal(receipt.errors.length,1);assert.equal(receipt.result,undefined)}
  else assert.deepEqual(receipt,typeof body==='string'?{error:body}:body)
  assert.deepEqual(reads,readCount?[['id',mapping],['enabled',true]]:[])
  assert.equal(writes.length,writeCount)
  assert.deepEqual(retry,Array(readCount+writeCount).fill(false))
  assert.equal(signals.length,readCount+writeCount)
  if(status===200)assert.deepEqual(writes.map(x=>[x.name,x.args.p_mapping,x.args.p_rows.map(({transactionId,status,saleReference,amountCents})=>
   [transactionId,status,saleReference,amountCents])]),[['upt_import_admin_provider_transactions',mapping,[
    ['A','paid','R1',835],['B','refunded',null,250],['C','pending','R1',835],
   ]]])
 })
})
