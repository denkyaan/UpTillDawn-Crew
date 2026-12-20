import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const global='globalThis.promoRemovalFixture'
const imports={
 'next/cache':'export const revalidatePath=path=>'+global+'.paths.push(path)',
 'next/navigation':'export const redirect=path=>{throw new Error("local redirect",{cause:path})}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+global+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+global+'.db',
}
const hook=registerHooks({resolve(id,s,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {removeGeneralPromotionAssignment,createPromotionTask,assignGeneralPromotionTask,editPromotionTask}=await import('../lib/actions/promotion-tasks.ts').finally(()=>hook.deregister())

const id='44111111-2222-4333-8444-555555555555'
const good={id,tasks:{promotion_only:true,event_id:null}}
const ok=data=>({data,error:null})
function fixture(t,opts){
 const writes=[],reads=[],paths=[],bindings=[]
 function signed(reply,tag){
  return {retry(enabled){
   assert.equal(enabled,false)
   return {abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    assert.equal(signal.aborted,false)
    bindings.push(tag)
    return reply instanceof Error?Promise.reject(reply):Promise.resolve(reply)
   }}
  }}
 }
 globalThis.promoRemovalFixture={paths,actor:Object.hasOwn(opts,"actor")?opts.actor:{approved:true,realIsAdmin:true},db:{
  from(table){
   reads.push(table)
   const query={select(fields){
    assert.equal(fields,'id,tasks(promotion_only,event_id)');return query
   },eq(key,value){assert.equal(key,'id');assert.equal(value,id);return query},
   maybeSingle(){return signed(opts.lookup??ok(good),'lookup')}}
   return query
  },
  rpc(name,args){writes.push([name,args]);return signed(opts.result??ok(null),'write')},
 }}
 t.after(()=>delete globalThis.promoRemovalFixture)
 return {writes,reads,paths,bindings}
}
function action(fields={}){
 const form=new FormData()
 for(const [key,value] of Object.entries({assignment_id:id,return_scope:'general',return_q:'Artist',return_page:'2',...fields}))form.set(key,value)
 return removeGeneralPromotionAssignment(form)
}
function redirectTo(base,feedback){
 return e=>e.message==='local redirect'&&e.cause===base+'?q=Artist&scope=general&page=2&'+feedback
}
for(const [title,options,expected,writes] of [
 ['exact void',{},'saved=1',1],
 ['non-void',{result:ok(true)},'action_error=unconfirmed',1],
 ['unknown transport reply',{result:{data:null,error:{message:'unavailable'}}},'action_error=unconfirmed',1],
 ['definite rejection',{result:{data:null,error:{code:'P0001'}}},'action_error=save',1],
 ['incomplete lookup',{lookup:{error:null}},'action_error=invalid',0],
 ['temporary lookup outage',{lookup:new Error('fixture read offline')},'action_error=unconfirmed',0],
 ['wrong assignment',{lookup:ok({...good,id:'55111111-2222-4333-8444-555555555555'})},'action_error=invalid',0],
 ['an event-linked assignment',{lookup:ok({...good,tasks:{...good.tasks,event_id:id}})},'action_error=invalid',0],
]){
 test('Next keeps promotion removal in its portal after '+title,async t=>{
  const f=fixture(t,options)
  const base=writes?'/admin/management/promotion-tasks':'/portals/administration/promotion-tasks'
  await assert.rejects(action(writes?{admin_view:'1'}:{}),redirectTo(base,expected))
  assert.deepEqual(f.reads,['task_assignments'])
  assert.deepEqual(f.writes,writes?[['upt_remove_task_assignment',{p_assignment:id}]]:[])
  assert.deepEqual(f.bindings,writes?['lookup','write']:['lookup'])
  assert.ok(f.paths.includes(base))
 })
}
test('Next does not read or remove a promotion assignment for an unauthorized user',async t=>{
 const f=fixture(t,{actor:{approved:true,realIsAdmin:false,isOwner:false}})
 await assert.rejects(action(),/Geen toegang/)
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.writes,[])
})

const colleague='44111111-2222-4333-8444-555555555556'
const initial={request:id,title:'  Festival promotion  ',description:'Crew checklist',user_id:[colleague]}
const edit={task_id:id,title:'  Updated task  ',description:'Another note',expected_updated_at:'2034-01-02T18:00:00Z'}
const assign={task_id:id,user_id:colleague}
const office='/portals/administration/promotion-tasks'
const management='/admin/management/promotion-tasks'
const fieldsWithout=(object,name)=>Object.fromEntries(Object.entries(object).filter(([key])=>key!==name))
function fields(data){
 const f=new FormData()
 for(const [key,value]of Object.entries(data)){
  for(const entry of Array.isArray(value)?value:[value])f.append(key,entry)
 }
 return f
}
const redirectExact=(base,query)=>({message:'local redirect',cause:base+'?'+query})

for(const [name,run,validation]of [
 ['create',createPromotionTask,[
  fieldsWithout(initial,'request'),fieldsWithout(initial,'title'),fieldsWithout(initial,'user_id'),
  {...initial,title:'x'.repeat(201)},{...initial,description:'x'.repeat(4001)},
  {...initial,user_id:[colleague,'not assigned']},
  {...initial,user_id:Array.from({length:101},(_,i)=>'44111111-2222-4333-8444-'+String(i).padStart(12,'0'))},
 ]],
 ['assign',assignGeneralPromotionTask,[fieldsWithout(assign,'task_id'),fieldsWithout(assign,'user_id')]],
 ['edit',editPromotionTask,[
  ...['task_id','title','expected_updated_at'].map(key=>fieldsWithout(edit,key)),
  {...edit,title:'x'.repeat(201)},{...edit,description:'x'.repeat(4001)},{...edit,expected_updated_at:'unknown-time'},
 ]],
 ['remove',removeGeneralPromotionAssignment,[{}, {assignment_id:'removed selection'}]],
]){
 for(const [n,input]of validation.entries())test('Next promotion '+name+' rejects invalid form '+(n+1)+' in its current workspace',async t=>{
  const f=fixture(t,{})
  const base=n%2?management:office
  await assert.rejects(run(fields({...input,...(n%2?{admin_view:'1'}:{})})),redirectExact(base,'action_error=invalid'))
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.reads,[])
  assert.ok(f.paths.includes(base))
 })
}

test('Next promotion success and stale edits preserve the actual filtered page without replay',async t=>{
 const checks=[
  [createPromotionTask,{...initial,description:undefined,user_id:[colleague,colleague]},ok(id),'saved=1','upt_admin_create_promotion_task',
   {p_request:id,p_title:'Festival promotion',p_description:'',p_users:[colleague]}],
  [assignGeneralPromotionTask,assign,ok(colleague),'saved=1','upt_admin_assign_promotion_task',{p_task:id,p_user:colleague}],
  [editPromotionTask,{...edit,description:undefined},ok(id),'saved=1','upt_admin_update_promotion_task',
   {p_task:id,p_title:'Updated task',p_description:'',p_expected_updated_at:edit.expected_updated_at}],
  [editPromotionTask,edit,{data:null,error:{code:'40001'}},'action_error=conflict','upt_admin_update_promotion_task',
   {p_task:id,p_title:'Updated task',p_description:edit.description,p_expected_updated_at:edit.expected_updated_at}],
 ]
 for(const [action,input,result,query,rpc,args]of checks){
  const f=fixture(t,{result})
  const fieldsWithoutUndefined=Object.fromEntries(Object.entries(input).filter(([,v])=>v!==undefined))
  const form=fields({...fieldsWithoutUndefined,return_scope:'event',return_q:'  Volunteer  ',return_page:'1'})
  await assert.rejects(action(form),redirectExact(office,'q=Volunteer&scope=event&'+query))
  assert.deepEqual(f.writes,[[rpc,args]])
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.bindings,['write'])
 }
})

test('Next promotion action stops expired, pending or blocked operator sessions without touching task records',async t=>{
 for(const actor of [null,{approved:false,realIsAdmin:true},{approved:true,realIsAdmin:true,account_blocked:true}]){
  const f=fixture(t,{actor})
  await assert.rejects(createPromotionTask(fields(initial)),/Geen toegang/)
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.paths,[])
 }
})
