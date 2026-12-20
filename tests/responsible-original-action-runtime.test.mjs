import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.responsibleAssignmentFixture'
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
const {assignResponsible,demoteResponsibleToStaff}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,person,workplace]=[1,2,3].map(key)
function input(){
 const data=new FormData()
 data.set('user_id',person)
 data.set('workplace_id',workplace)
 return data
}
function fixture(t,{approved=true,admin=true,result={data:null,error:null}}={}){
 const effects=[],writes=[]
 globalThis.responsibleAssignmentFixture={effects,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:(name,params)=>{
   if(name==='upt_is_approved')return {data:approved,error:null}
   if(name==='upt_is_admin')return {data:admin,error:null}
   assert.equal(name,'upt_admin_set_responsible_assignment')
   writes.push(params)
   const once={retry(enabled){assert.equal(enabled,false);return once},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return once},
    then(ok,fail){return (result instanceof Error?Promise.reject(result):Promise.resolve(result)).then(ok,fail)}}
   return once
  },
  from:()=>assert.fail('Role and assignment must not be written separately'),
 }}
 t.after(()=>delete globalThis.responsibleAssignmentFixture)
 return {effects,writes}
}
test('original responsible assignment and demotion use one atomic signed command',async t=>{
 for(const [operation,assign] of [[assignResponsible,true],[demoteResponsibleToStaff,false]]){
  const f=fixture(t)
  assert.deepEqual(await operation(input()),{saved:true})
  assert.deepEqual(f.writes,[{p_workplace:workplace,p_user:person,p_assign:assign}])
  assert.deepEqual(f.effects,['/workplaces','/events','/operations','/tasks','/briefings','/personnel',...(!assign?['/']:[])])
 }
})
test('original role command surfaces the known schedule conflict without reporting a save',async t=>{
 const f=fixture(t,{result:{data:null,error:{code:'P0001',message:'Deze persoon is al verantwoordelijk op een andere werkplek'}}})
 assert.deepEqual(await assignResponsible(input()),{code:"responsible_assignment_conflict"})
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.effects,[])
})
test('original role command stops on denial or an invalid request before any mutation',async t=>{
 for(const options of [{approved:false},{admin:false},{}]){
  const f=fixture(t,options)
  const data=input()
  if(!Object.keys(options).length)data.set('workplace_id','invalid')
  await assert.rejects(assignResponsible(data))
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.effects,[])
 }
})
test('an uncertain original role change is never replayed and triggers no success refresh',async t=>{
 for(const result of [{data:true,error:null},{data:undefined,error:null},{error:{code:'FETCH_ERROR'}},Error('connection lost')]){
  const f=fixture(t,{result})
  assert.deepEqual(await demoteResponsibleToStaff(input()),{code:"responsible_assignment_unknown"})
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.effects,[])
 }
})

test('Original assignment and removal require one chosen person and workplace before applying the role',async t=>{
 const f=fixture(t)
 for(const operation of [assignResponsible,demoteResponsibleToStaff]){
  for(const name of ['user_id','workplace_id'])for(const kind of ['repeat','conflict','file']){
   const data=input()
   if(kind==='file')data.set(name,new File(['fixture'],name+'.txt'))
   else data.append(name,kind==='repeat'?data.get(name):key(20))
   await assert.rejects(operation(data),undefined,name+' '+kind)
  }
 }
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
})
