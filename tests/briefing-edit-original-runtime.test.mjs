import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.briefingEditFixture'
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
const {updateBriefing,updatePersonalInstruction}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())



const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const id='10000000-0000-4000-8000-000000000003'
const ok=data=>({data,error:null})
const input=()=>{const f=new FormData();f.set('id',id);f.set('title',' Fixture title ');f.set('body',' Fixture body ');return f}
const changes={title:'Fixture title',body:'Fixture body'}
function fixture(t,receipt){
 const effects=[],writes=[]
 globalThis.briefingEditFixture={effects,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc:async name=>{
   if(name==='upt_current_profile')return ok([{approved:true,account_blocked:false,role:'admin'}])
   if(name==='upt_current_effective_role')return ok('admin')
   assert.fail(name)
  },
  from(table){
   let fields,body
   const q={
    select(value){fields=value;return q},
    eq(key,value){assert.deepEqual([key,value],['id',id]);return q},
    single:async()=>{assert.equal(fields,'event_id,workplace_id');return ok({event_id:event,workplace_id:null})},
    update(value){body=value;return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(value){assert.ok(value instanceof AbortSignal);return q},
    async maybeSingle(){
     assert.equal(fields,'id,title,body')
     writes.push([table,body])
     if(receipt instanceof Error)throw receipt
     return receipt
    },
   }
   return q
  },
 }}
 t.after(()=>delete globalThis.briefingEditFixture)
 return {effects,writes}
}
test('original briefing and personal instruction forms confirm only the current saved text',async t=>{
 for(const [change,table] of [[updateBriefing,'briefings'],[updatePersonalInstruction,'personal_instructions']]){
  const f=fixture(t,ok({id,...changes}))
  await change(input())
  assert.deepEqual(f.writes,[[table,changes]])
  assert.deepEqual(f.effects,['/briefings'])
 }
})
test('original briefing edits do not refresh as saved on an empty, stale or interrupted acknowledgement',async t=>{
 for(const value of [ok(null),ok({id,...changes,body:'Earlier content'}),new Error('Temporary')]){
  const f=fixture(t,value)
  await assert.rejects(updateBriefing(input()),{name:'WorkAttachmentUnconfirmed'})
  assert.deepEqual(f.writes,[['briefings',changes]])
  assert.deepEqual(f.effects,[])
 }
})
