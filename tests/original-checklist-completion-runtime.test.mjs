import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.checklistCompletionFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {completeOperationalChecklistItem}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,item,other]=[1,2,3].map(key)
function data(photo=true){
 const form=new FormData()
 form.set('item_id',item)
 if(photo)form.set('photo',new File([new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0])],'fixture.png',{type:'image/png'}))
 return form
}
const ok=data=>({data,error:null})
function fixture(t,{reply=ok(null),matches=true}={}){
 const changes=[],refresh=[]
 let path
 globalThis.checklistCompletionFixture={effects:refresh,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,role:'staff'}])
   if(name==='upt_current_effective_role')return ok('staff')
   assert.equal(name,'upt_set_operational_checklist_item')
   changes.push(['write',args])
   if(reply instanceof Error)throw reply
   return reply
  },
  from:table=>{
   assert.equal(table,'checklist_items')
   const query={
    select:fields=>{assert.equal(fields,'id,completed_by,completed_at,photo_path');return query},
    eq:(column,value)=>{assert.deepEqual([column,value],['id',item]);return query},
    retry:enabled=>{assert.equal(enabled,false);return query},
    abortSignal:signal=>{assert.equal(signal.aborted,false);return query},
    maybeSingle:async()=>{changes.push(['read',item]);return ok({id:item,completed_by:matches?actor:other,completed_at:'2034-01-03T08:00:00Z',photo_path:path})},
   }
   return query
  },
  storage:{from:bucket=>{
   assert.equal(bucket,'work-media')
   return {
    upload:async where=>{path=where;changes.push(['upload',path]);return {error:null}},
    remove:async paths=>{changes.push(['remove',paths]);return {error:null}},
   }
  }},
 }}
 t.after(()=>delete globalThis.checklistCompletionFixture)
 return {changes,refresh}
}

test('original checklist keeps and confirms the uploaded photo through one signed lookup',async t=>{
 const f=fixture(t,{reply:Error('connection interrupted')})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{saved:true})
 const [[,path]]=f.changes
 assert.ok(path.startsWith(actor+'/checklist/'+item+'/'))
 assert.deepEqual(f.changes,[['upload',path],['write',{p_item:item,p_complete:true,p_photo_path:path}],['read',item]])
 assert.deepEqual(f.refresh,['/tasks','/workplaces','/inventory'])
})
test('original checklist refuses a mismatched recovery actor without replay, deletion or success',async t=>{
 const f=fixture(t,{reply:{error:{code:'FETCH_ERROR'}},matches:false})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{code:'checklist_completion_unknown'})
 assert.deepEqual(f.changes.map(([kind])=>kind),['upload','write','read'])
 assert.deepEqual(f.refresh,[])
})
test('original checklist only cleans an unlinked upload after explicit database rejection',async t=>{
 const f=fixture(t,{reply:{error:{code:'P0001'}}})
 assert.deepEqual(await completeOperationalChecklistItem(data()),{code:'checklist_completion_rejected'})
 const path=f.changes[0][1]
 assert.deepEqual(f.changes,[['upload',path],['write',{p_item:item,p_complete:true,p_photo_path:path}],['remove',[path]]])
 assert.deepEqual(f.refresh,[])
})
test('original checklist without a photo needs a valid write receipt and cannot confirm an old completion',async t=>{
 const f=fixture(t,{reply:{data:undefined,error:null}})
 assert.deepEqual(await completeOperationalChecklistItem(data(false)),{code:'checklist_completion_unknown'})
 assert.deepEqual(f.changes,[['write',{p_item:item,p_complete:true}]])
 assert.deepEqual(f.refresh,[])
})
