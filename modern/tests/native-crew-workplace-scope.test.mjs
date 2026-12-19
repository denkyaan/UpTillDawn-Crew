import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../src/api/native-final-crew-actions.ts'
const uuid=n=>'74000000-0000-4000-8000-'+(''+n).padStart(12,'0')
for(const name of ['createBriefing','createPersonalInstruction','createTask'])for(const selectedMode of ['other','same','hidden']){
 test(name+' uses the confirmed workplace without overriding an explicitly chosen event ('+selectedMode+')',async()=>{
 const origin='https://fixture.invalid',actor=uuid(1),selected=uuid(2),returned=uuid(3),workplace=uuid(4)
 const action='lib/actions/uptilldawn.ts#'+name,calls=[]
 const form=new FormData()
 for(const [k,v] of Object.entries({workplace_id:workplace,user_id:actor,title:'Briefing',body:'Synthetic office content'}))form.set(k,v)
 if(selectedMode!=='hidden')form.set('event_id',selectedMode==='same'?returned:selected)
 const wire=new FormData();wire.set('_id',action);wire.set('_args',JSON.stringify(encode([form],wire)))
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name,args)=>{
   if(name==='upt_current_session_context')return {data:[{id:actor,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}],error:null}
   if(name==='upt_is_admin')return {data:true,error:null}
   if(name==='upt_create_assigned_task'){calls.push({event_id:args.p_event});return {data:uuid(8),error:null}}
   throw Error('Unexpected request '+name)
  },
  from(relation){
   let id,filters=[]
   const q={select:()=>q,eq:(k,v)=>(filters.push([k,v]),q),retry:()=>q,abortSignal:()=>q,
    insert:r=>(id=r.id,calls.push(r),q),
    in:()=>q,maybeSingle:async()=>({data:{user_id:actor},error:null}),
    then:(resolve,reject)=>Promise.resolve({data:[{user_id:actor}],error:null}).then(resolve,reject),
    single:async()=>relation==='workplaces'?{data:{id:workplace,event_id:returned,is_active:true},error:null}:{data:{id},error:null},
   }
   return q
  }
 }
 const resp=await finalCrewActionResponse(new Request(origin+'/api/migration/actions',{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:wire}),db,action)
 assert.deepEqual(calls.map(r=>r.event_id),selectedMode==='other'?[]:[returned])
 assert.equal(resp.status,selectedMode==='other'?422:200)
 })
}
