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
function fixture(data,{error=null,status='draft',isAdmin=false,read=()=>({data:{id:doc,status},error:null})}={}){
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
 return {access:{ok:true,user:{isAdmin,isOwner:false,role:isAdmin?'admin':'staff'},db},refresh,writes,async run(action){
  const form=new FormData()
  for(const [key,value] of Object.entries({document_id:doc.toUpperCase(),line_id:line.toUpperCase(),buyer_reference:'TEST',unit_code:'H87',vat_category:'E'}))form.set(key,value)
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
