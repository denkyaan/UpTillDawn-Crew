import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.catalogUpdateFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async key=>'+context+'.effects.push(key)',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected redirect")}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {updateCatalogWorkplace,updateCatalogItem}=await import('../lib/actions/workplace-catalog.ts').finally(()=>hook.deregister())
const actor='10000000-0000-4000-8000-000000000001'
const key='10000000-0000-4000-8000-000000000002'
function fixture(t,receipt,signed=true){
 const effects=[],writes=[]
 globalThis.catalogUpdateFixture={effects,db:{
  auth:{getUser:async()=>({data:{user:signed?{id:actor}:null},error:null})},
  rpc:(name,args)=>{
   if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve({data:true,error:null})
   writes.push([name,args])
   const result=Promise.resolve(receipt)
   return Object.assign(result,{retry(value){assert.equal(value,false);return this},abortSignal(value){assert.ok(value instanceof AbortSignal);return this}})
  },
  from(name){
   assert.equal(name,'events')
   effects.push('lookup')
   const query={select:()=>query,neq:()=>query,gte:()=>query,retry(value){assert.equal(value,false);return query},abortSignal:async()=>({data:[],error:null,count:0})}
   return query
  }
 }}
 t.after(()=>delete globalThis.catalogUpdateFixture)
 return {writes,effects}
}
test('legacy catalog updates require confirmation before they synchronize or refresh',async t=>{
 for(const [action,field,rpc] of [[updateCatalogWorkplace,'workplace_id','upt_update_workplace_catalog'],[updateCatalogItem,'item_id','upt_update_workplace_catalog_item']]){
  const form=new FormData()
  form.set(field,key)
  form.set('name',' Fixture ')
  for(const receipt of [{data:false,error:null},{data:[],error:null},{data:null},{data:null,error:{code:'PGRST000'}},{data:null,error:null}]){
   const {writes,effects}=fixture(t,receipt)
   const confirmed=receipt.data===null&&receipt.error===null
   if(confirmed)await action(form)
   else await assert.rejects(action(form),/Controleer de standaardinventaris/)
   assert.deepEqual(writes.map(([name])=>name),[rpc])
   assert.deepEqual(effects,confirmed?['lookup','/inventory','/portals/administration/modules/inventory','/workplaces','/events']:[])
  }
  const denied=fixture(t,{data:null,error:null},false)
  await assert.rejects(action(form),/Aanmelden vereist/)
  assert.deepEqual(denied.writes,[])
 }
})
