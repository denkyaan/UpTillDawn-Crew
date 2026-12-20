import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../src/api/native-final-crew-actions.ts'
import {finalFinanceResponse} from '../src/api/native-final-finance-actions.ts'
import {megaPeopleResponse} from '../src/api/native-mega-people-actions.ts'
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

for(const [name,handler,selected] of [
 ...['createBriefing','createTask','createPriceListDocument','createDriverTransportTask']
  .map(name=>[name,finalCrewActionResponse,'lib/actions/uptilldawn.ts#'+name]),
 ['updateDraftNotes',finalFinanceResponse,'app/(app)/portals/administration/finance/page.tsx#updateDraftNotes'],
 ['createPromotionTask',megaPeopleResponse,'lib/actions/promotion-tasks.ts#createPromotionTask'],
]){
 test(name+' releases a dropped session check without reading an event or starting a write',async()=>{
  const origin='https://fixture.invalid',actor=uuid(1)
  const stop=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers(),queries=[]
  let transport
  const body=new FormData();body.set('_id',selected);body.set('_args',JSON.stringify(encode([new FormData()],body)))
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc(name){
    queries.push(name)
    assert.equal(name,'upt_current_session_context')
    const q={retry(value){assert.equal(value,false);return q},
     abortSignal(signal){transport=signal;started.resolve();return reply.promise},
     then(ok,bad){started.resolve();return reply.promise.then(ok,bad)}}
    return q
   },
   from(table){queries.push(table);throw Error('Unexpected follow-up query')},
  }
  const input=new Request(origin+'/api/migration/actions',{method:'POST',signal:stop.signal,headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body})
  const pending=handler(input,db,selected)
  await started.promise
  stop.abort()
  const result=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  reply.resolve({data:[{id:actor,role:'admin',approved:true,account_blocked:false,is_owner:false}],error:null})
  await pending
  assert.ok(transport?.aborted)
  assert.equal(result?.status,503)
  assert.equal((await result.json()).code,'action_unavailable')
  assert.deepEqual(queries,['upt_current_session_context'])
 })
}
