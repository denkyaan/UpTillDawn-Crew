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
function fixture({admin=false,receipt=id=>({data:{id},error:null})}={}){
 const calls=[],refresh=[],transport=[]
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
      assert.deepEqual(conditions,{id:selected,kind:'permits',status:'submitted'})
      return {data:{created_by:actor},error:null}
     }
     assert.equal(requestedFields,'id')
     calls.push({payload,conditions})
     return receipt(payload.id??conditions.id)
    },
   }
  },
 }
 return {db,access:{ok:true,user,db},calls,refresh,transport}
}
async function run(runtime,f,fields,status){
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
  method:'POST',headers:{origin,'accept-language':'en'},body,
 }),f.db,operation)
 assert.equal(response.status,status)
 const json=await response.json()
 assert.equal(json.refresh,status===200?true:undefined)
 if(status===409)assert.equal(json.code,'platform_operation_unknown')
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
