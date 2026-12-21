import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const route=new URL('../lib/actions/promotion-tasks.ts',import.meta.url),lib=new URL('../lib/',import.meta.url)
const key=Symbol.for('upt.promotion.task.receipt.fixture')
const state='globalThis[Symbol.for("upt.promotion.task.receipt.fixture")]'
const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL!==route.href)return next(id,context)
 if(id==='next/cache')return bridge('export const revalidatePath=()=>{}')
 if(id==='next/navigation')return bridge('export function redirect(path){const e=new Error("fixture redirect");e.path=path;throw e}')
 if(id==='@/lib/actions/auth')return bridge('export const getCurrentUser=async()=>({realIsAdmin:true,approved:true,account_blocked:false})')
 if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>'+state)
 if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',lib).href,context)
 return next(id,context)
}})
const {createPromotionTask,assignGeneralPromotionTask,editPromotionTask}
 =await import(route.href).finally(()=>hooks.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [task,member,assignment,unrelated]=[1,2,3,4].map(id)
const tasks=[
 [createPromotionTask,'upt_admin_create_promotion_task',task,unrelated],
 [assignGeneralPromotionTask,'upt_admin_assign_promotion_task',assignment,'missing id'],
 [editPromotionTask,'upt_admin_update_promotion_task',task,unrelated],
]
for(const [run,operation,confirmed,wrong] of tasks){
 test(operation+' validates the receipt without replay or switching workspace',async t=>{
  let reply,calls=[]
  globalThis[key]={async rpc(name){calls.push(name);if(reply instanceof Error)throw reply;return reply}}
  t.after(()=>delete globalThis[key])
  const fields=new FormData()
  for(const [name,value] of Object.entries({request:task,task_id:task,user_id:member,title:'Synthetic promotion',
   expected_updated_at:'2026-12-16T00:00:00Z',return_q:'  Draft & test  ',return_scope:'general',return_page:'2'}))
   fields.set(name,value)
  for(const trial of [
   [{data:null,error:null},'action_error=unconfirmed'],
   [{data:wrong,error:null},'action_error=unconfirmed'],
   [Error('fixture connection lost'),'action_error=unconfirmed'],
   [{data:null,error:{code:'',message:'TypeError: Failed to fetch'}},'action_error=unconfirmed'],
   [{data:null,error:{code:'08006',message:'Connection failure'}},'action_error=unconfirmed'],
   [{data:null,error:{code:'PGRST003',message:'Service temporarily busy'}},'action_error=unconfirmed'],
   [{data:confirmed,error:null},'saved=1'],
   [{data:confirmed,error:{code:'P0001'}},'action_error=save'],
   ...(run===editPromotionTask?[[{data:null,error:{code:'40001'}},'action_error=conflict']]:[]),
  ]){
   reply=trial[0];calls=[]
   const admin=trial[1]==='saved=1'
   fields.set('admin_view',admin?'1':'0')
   const base=admin?'/admin/management/promotion-tasks':'/portals/administration/promotion-tasks'
   await assert.rejects(run(fields),error=>{
    assert.equal(error.path,base+'?q=Draft+%26+test&scope=general&page=2&'+trial[1])
    return true
   })
   assert.deepEqual(calls,[operation])
  }
 })
}
