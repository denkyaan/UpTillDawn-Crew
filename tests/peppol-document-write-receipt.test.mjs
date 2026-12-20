import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'

const url=new URL('../lib/migration/generated/components__administration__peppol-document-fields.ts',import.meta.url).href
const mocks={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>globalThis.peppolReceipt.refresh.push(path)',
 'next/navigation':"export const redirect=path=>{throw Error('REDIRECT:'+path)}",
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>globalThis.peppolReceipt.access',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===url&&Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {saveReferences,saveLine}=await import(url).finally(()=>hook.deregister())
const doc='b80a00d8-1451-4e66-8a5e-b99b8705cd11'
const line='b80a00d8-1451-4e66-8a5e-b99b8705cd12'
function fixture(data,{error=null,status='draft',isAdmin=false,isOwner=false,accessStatus,read=()=>({data:{id:doc,status},error:null})}={}){
 const refresh=[],writes=[]
 const db={from(table){
  const filters=[]
  let patch,fields,signal
  const q={
   select(s){fields=s;return q},
   eq(k,v){filters.push([k,v]);return q},
   update(v){patch=v;return q},
   retry(on){assert.equal(on,false);return q},
   abortSignal(s){assert.ok(s instanceof AbortSignal);signal=s;return q},
   async maybeSingle(){
    if(!patch)return read(signal,fields,filters)
    assert.ok(signal instanceof AbortSignal)
    assert.equal(fields,'id')
    writes.push({table,filters,patch})
    return {data,error}
   },
  }
  return q
 }}
 return {access:accessStatus?{ok:false,status:accessStatus}:{ok:true,user:{isAdmin,isOwner,realIsAdmin:isAdmin,approved:true,role:isAdmin||isOwner?'admin':'staff'},db},refresh,writes,async run(action,fields={}){
  const form=new FormData()
  for(const [key,value] of Object.entries({document_id:doc.toUpperCase(),line_id:line.toUpperCase(),buyer_reference:'TEST',unit_code:'H87',vat_category:'E',...fields})){
   for(const item of Array.isArray(value)?value:[value])form.append(key,item)
  }
  globalThis.peppolReceipt=this
  try{return await action(form)}finally{delete globalThis.peppolReceipt}
 }}
}
test('original Peppol forms refresh only after the exact invoice or line is confirmed',async()=>{
 for(const [action,id,table,filter] of [
  [saveReferences,doc,'admin_financial_documents',['status','draft']],
  [saveLine,line,'admin_financial_lines',['document_id',doc]],
 ])for(const [data,verified] of [[{id},true],[{id:action===saveReferences?line:doc},false],[null,false],[{},false],[[{id}],false]]){
  const f=fixture(data)
  if(verified)await f.run(action)
  else await assert.rejects(f.run(action),{cause:'platform_operation_unknown'})
  assert.equal(f.writes.length,1)
  assert.equal(f.writes[0].table,table)
  assert.deepEqual(f.writes[0].filters,[['id',id],filter])
  assert.equal(f.refresh.length,verified?4:0)
 }
})
test('original Peppol fields preserve draft and role restrictions and explain SQL rejection',async()=>{
 for(const [action,options,writes] of [
  [saveLine,{status:'finalized',isAdmin:true},0],
  [saveReferences,{status:'finalized'},0],
  [saveReferences,{status:'void',isAdmin:true},0],
  [saveReferences,{error:{code:'42501'}},1],
 ]){
  const f=fixture(null,options)
  await assert.rejects(f.run(action),{message:'REDIRECT:/portals/administration/finance?error=1'})
  assert.equal(f.writes.length,writes)
  assert.deepEqual(f.refresh,[])
 }
})

test('original Peppol updates stop before any write when the exact document read is not confirmed',async()=>{
 for(const action of [saveReferences,saveLine])for(const result of [
  {data:{id:line,status:'draft'},error:null},
  {data:{id:doc,status:'draft'},error:{code:'timeout'}},
  {data:{id:doc,status:'unexpected'},error:null},
 ]){
  let reads=0
  const f=fixture({id:doc},{read:(signal,fields,filters)=>{
   reads++
   assert.ok(signal instanceof AbortSignal)
   assert.equal(fields,'id,status')
   assert.deepEqual(filters,[['id',doc]])
   return result
  }})
  await assert.rejects(f.run(action),{message:'REDIRECT:/portals/administration/finance?error=1'})
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
  assert.equal(reads,1)
 }
})

test('original Peppol rejects contradictory metadata and invalid dates without reading a document',async()=>{
 const fixtures=[
  [saveReferences,{document_id:[doc,line]}],[saveReferences,{buyer_reference:['old','new']}],
  [saveReferences,{order_reference:new File(['ignored'],'draft.txt')}],
  [saveReferences,{delivery_date:'0000-01-01'}],[saveReferences,{delivery_date:'2027-02-29'}],
  [saveReferences,{delivery_date:'2028-04-31'}],[saveReferences,{delivery_country:'BEL'}],
  [saveReferences,{admin_finance_workspace:['office','admin']}],
  [saveReferences,{buyer_reference:'x'.repeat(201)}],[saveReferences,{order_reference:'x'.repeat(201)}],
  [saveReferences,{order_reference:'one\u0001two'}],
  [saveLine,{line_id:[line,doc]}],[saveLine,{unit_code:['C62','H87']}],[saveLine,{unit_code:'INVALID'}],
  [saveLine,{vat_category:'UNKNOWN'}],[saveLine,{vat_exemption_reason:'x'.repeat(501)}],
  [saveLine,{vat_exemption_reason:'one\u0001two'}],
 ]
 for(const [action,form] of fixtures){
  let reads=0
  const f=fixture(null,{read:()=>{reads++;return {data:{id:doc,status:'draft'},error:null}}})
  await assert.rejects(f.run(action,form),{message:'REDIRECT:/portals/administration/finance?error=1'})
  assert.equal(reads,0)
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.refresh,[])
 }
})
test('original Peppol normalizes a standard unit and clears explicitly blank optional fields',async()=>{
 const references=fixture({id:doc}),invoiceLine=fixture({id:line})
 await references.run(saveReferences,{buyer_reference:'',order_reference:'  PO-42 ',delivery_country:' be ',delivery_date:'2028-02-29'})
 await invoiceLine.run(saveLine,{unit_code:'',vat_category:'',vat_exemption_reason:'   '})
 assert.deepEqual(references.writes[0].patch,{buyer_reference:null,order_reference:'PO-42',delivery_country:'BE',delivery_date:'2028-02-29'})
 assert.deepEqual(invoiceLine.writes[0].patch,{unit_code:'C62',vat_category:null,vat_exemption_reason:null})
})

test('Original authorized Admin retains its finance workspace for rejected Peppol updates and published references',async()=>{
 const workspace={admin_finance_workspace:'admin'}
 for(const scope of [{isAdmin:true},{isOwner:true}]){
  const confirmed=fixture({id:doc},{status:'issued',...scope})
  await confirmed.run(saveReferences,{...workspace,buyer_reference:'  PO-42 ',delivery_country:' be '})
  assert.deepEqual(confirmed.writes,[{table:'admin_financial_documents',
   filters:[['id',doc],['status','issued']],
   patch:{buyer_reference:'PO-42',order_reference:null,delivery_country:'BE',delivery_date:null},
  }])
  assert.deepEqual(confirmed.refresh,[
   '/portals/administration/finance','/admin/management/finance',
   '/portals/administration/modules/invoices/'+doc+'/peppol','/admin/management/invoices/'+doc+'/peppol',
  ])
 }
 const rejection=fixture(null,{error:{code:'23514'},isAdmin:true})
 await assert.rejects(rejection.run(saveLine,workspace),{message:'REDIRECT:/admin/management/finance?error=1'})
 assert.equal(rejection.writes.length,1)
 assert.deepEqual(rejection.refresh,[])
})

test('Original finance form opening and missing selections never mutate or refresh a Peppol document',async()=>{
 for(const [options,fields,redirect] of [
  [{accessStatus:503},{},'/portals/administration/finance?error=1'],
  [{accessStatus:503},{admin_finance_workspace:'admin'},'/unauthorized'],
  [{},{admin_finance_workspace:'admin'},'/unauthorized'],
  [{isAdmin:true},{admin_finance_workspace:'admin',document_id:'removed selection'},'/admin/management/finance?error=1'],
 ]){
  for(const action of [saveReferences,saveLine]){
   const f=fixture(null,{...options,read:()=>assert.fail('preflight should not read a document')})
   await assert.rejects(f.run(action,fields),{message:'REDIRECT:'+redirect})
   assert.deepEqual(f.writes,[])
   assert.deepEqual(f.refresh,[])
  }
 }
})
