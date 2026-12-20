import test from "node:test"
import assert from "node:assert/strict"
import {encode} from "../../lib/migration/wire.ts"
import {megaOperationsResponse} from "../src/api/native-mega-operations-actions.ts"
import {finalOperationsActionResponse} from "../src/api/native-final-operations-actions.ts"

const origin="https://uptilldawn-main.uptilldawn.workers.dev"
const current="00000000-0000-4000-8000-000000000001"
const notice="00000000-0000-4000-8000-000000000002"
const routes=[
 ["shared","lib/actions/uptilldawn.ts#markAllNotificationsRead",megaOperationsResponse],
 ["administration","app/(app)/portals/administration/modules/[slug]/page.tsx#markAllAdministrationNotificationsRead",finalOperationsActionResponse],
]
const intents=[
 ["read",{}, {p_action:"read_all"}],
 ["remove-all",{notification_action:"dismiss_all",confirm:"yes"},{p_action:"dismiss_all"}],
 ["remove-one",{notification_action:"dismiss_one",notification_id:notice,confirm:"yes"},{p_action:"dismiss_one",p_notification:notice}],
 ["unconfirmed",{notification_action:"dismiss_all"},null],
]
const office={portal:"administration",role:"administrative_staff",approved:true,revoked_at:null}
const actors=[
 {name:"maker",role:"staff",owner:true,office:true},
 {name:"administrator",role:"admin",office:true},
 {name:"staff",role:"staff",office:false},
 {name:"responsible",role:"responsible_lead",office:false},
 {name:"promoter",role:"staff",office:false,assignment:{...office,portal:"promotion",role:"promoter"}},
 {name:"office-grant",role:"staff",office:true,assignment:office},
 {name:"office-unapproved-grant",role:"staff",office:false,assignment:{...office,approved:false}},
 {name:"office-revoked-grant",role:"staff",office:false,assignment:{...office,revoked_at:"2026-12-03T02:00:00Z"}},
 {name:"unapproved",role:"staff",office:false,approved:false},
 {name:"blocked",role:"staff",office:false,blocked:true},
 {name:"expired",role:"staff",office:false,expired:true},
 {name:"changed-session",role:"staff",office:false,actorId:notice},
]
for(const actor of actors)for(const [surface,id,handler] of routes)for(const [label,fields,params] of intents){
 test(`inbox matrix: ${actor.name} / ${surface} / ${label}`,async()=>{
  const writes=[]
  const db={
   auth:{getUser:async()=>({data:{user:actor.expired?null:{id:current}},error:null})},
   rpc:async(name,args)=>{
    if(name==="upt_current_session_context")return {data:[{
     id:actor.actorId??current,role:actor.role,approved:actor.approved??true,
     account_blocked:actor.blocked??false,is_owner:actor.owner??false,effective_role:actor.role,
    }],error:null}
    if(name==="upt_is_admin")return {data:actor.role==="admin",error:null}
    if(name==="upt_my_portal_assignments")return {data:actor.assignment?[actor.assignment]:[],error:null}
    if(name==="upt_manage_own_notification_inbox"){
     writes.push(args)
     return {data:args.p_action==="dismiss_one"?1:97,error:null}
    }
    throw Error("Unexpected RPC: "+name)
   },
   from(){throw Error("Expected one scoped inbox operation, not per-notification writes")},
  }
  const fd=new FormData()
  for(const [k,v] of Object.entries(fields))fd.set(k,v)
  const wire=new FormData()
  wire.set("_id",id);wire.set("_args",JSON.stringify(encode([fd],wire)))
  const req=new Request(origin+"/api/migration/actions",{method:"POST",
   headers:{Origin:origin,"Sec-Fetch-Site":"same-origin"},body:wire})
  const allowed=Boolean(params&&!actor.expired&&!actor.actorId&&actor.approved!==false&&!actor.blocked&&(surface==="shared"||actor.office))
  const response=await handler(req,db,id)
  assert.equal(response.status,allowed?200:actor.expired?401:422)
  assert.deepEqual(writes,allowed?[params]:[])
  if(allowed)assert.equal((await response.json()).refresh,true)
 })
}

for(const [surface,id,handler] of routes){
 test('inbox '+surface+' does not refresh on unconfirmed count but accepts exact zero',async()=>{
  for(const [data,expected] of [[null,503],['0',503],[-1,503],[2,503],[0,200],[1,200],[null,422]]){
   const writes=[]
   const db={
    auth:{getUser:async()=>({data:{user:{id:current}},error:null})},
    rpc:async(name,args)=>{
     if(name==='upt_current_session_context')return {data:[{id:current,role:'admin',approved:true,account_blocked:false,is_owner:false,effective_role:'admin'}],error:null}
     if(name==='upt_is_admin')return {data:true,error:null}
     if(name==='upt_my_portal_assignments')return {data:[],error:null}
     if(name==='upt_manage_own_notification_inbox'){writes.push(args);return {data,error:expected===422?{code:'P0001',message:'fixture rejection'}:null}}
     throw Error('Unexpected fixture RPC: '+name)
    },
    from(){throw Error('No per-row operations are allowed in this fixture')},
   }
   const fd=new FormData()
   fd.set('notification_action','dismiss_one');fd.set('notification_id',notice);fd.set('confirm','yes')
   const wire=new FormData()
   wire.set('_id',id);wire.set('_args',JSON.stringify(encode([fd],wire)))
   const req=new Request(origin+'/api/migration/actions',{method:'POST',
    headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:wire})
   const response=await handler(req,db,id)
   assert.equal(response.status,expected)
   assert.deepEqual(writes,[{p_action:'dismiss_one',p_notification:notice}])
   const body=await response.json()
   assert.equal(body.refresh===true,expected===200)
   if(expected===503){
    assert.equal(body.code,'notification_inbox_write_unconfirmed')
    assert.match(body.error,/Controleer je inbox/)
    assert.match(response.headers.get('cache-control'),/no-store/)
   }
  }
 })
}

for(const [surface,id,handler] of routes){
 test('inbox '+surface+' never confirms an abandoned bulk request',async()=>{
  for(const stop of ['client','timeout']){
   const controller=new AbortController()
   let release,begin
   const permit=new Promise(resolve=>{release=resolve})
   const started=new Promise(resolve=>{begin=resolve})
   const writes=[]
   let writeSignal
   const db={
    auth:{getUser:async()=>({data:{user:{id:current}},error:null})},
    rpc(name,args){
     if(name==='upt_current_session_context')return Promise.resolve({data:[{id:current,role:'admin',approved:true,account_blocked:false,is_owner:false,effective_role:'admin'}],error:null})
     if(name==='upt_is_admin')return Promise.resolve({data:true,error:null})
     if(name==='upt_my_portal_assignments')return Promise.resolve({data:[],error:null})
     assert.equal(name,'upt_manage_own_notification_inbox')
     writes.push(args)
     const builder={
      retry(value){assert.equal(value,false);return builder},
      abortSignal(signal){writeSignal=signal;return builder},
      then(resolve,reject){
       begin()
       return permit.then(()=>({data:1,error:null})).then(resolve,reject)
      },
     }
     return builder
    },
   }
   const fd=new FormData()
   fd.set('notification_action','dismiss_all');fd.set('confirm','yes')
   const wire=new FormData()
   wire.set('_id',id);wire.set('_args',JSON.stringify(encode([fd],wire)))
   const req=new Request(origin+'/api/migration/actions',{method:'POST',signal:controller.signal,
    headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Accept-Language':'en'},body:wire})
   const timer=globalThis.setTimeout
   let expire
   if(stop==='timeout')globalThis.setTimeout=(fn,ms,...args)=>{
    if(ms!==8000)return timer(fn,ms,...args)
    expire=()=>fn(...args)
    return timer(()=>{},60_000)
   }
   try{
    const pending=handler(req,db,id)
    await started
    if(stop==='client'){controller.abort();release()}
    else{assert.equal(typeof expire,'function');expire()}
    const response=await pending
    assert.equal(response.status,503)
    assert.match(response.headers.get('cache-control'),/no-store/)
    const result=await response.json()
    assert.equal(result.code,'notification_inbox_write_unconfirmed')
    assert.match(result.error,/Check your inbox/)
    assert.equal(result.refresh,undefined)
    assert.deepEqual(writes,[{p_action:'dismiss_all'}])
    assert.equal(writeSignal?.aborted,true)
   }finally{release();globalThis.setTimeout=timer}
  }
 })
}

function localInbox({answers=[],role='staff'}={}){
 const incoming=answers.slice(),writes=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:current}},error:null})},
  rpc:async(name,args)=>{
   if(name==='upt_current_session_context')return {data:[{id:current,role,approved:true,
    account_blocked:false,is_owner:false,effective_role:role}],error:null}
   if(name==='upt_is_admin')return {data:role==='admin',error:null}
   if(name==='upt_my_portal_assignments')return {data:[office],error:null}
   assert.ok(['upt_mark_notification_read','upt_manage_own_notification_inbox'].includes(name))
   writes.push([name,args])
   assert.ok(incoming.length>0,'no automatic inbox replay')
   const receipt=incoming.shift()
   if(receipt instanceof Error)throw receipt
   return receipt
  },
  from(){throw Error('An inbox action must not read or update individual rows through the table')},
 }
 return {db,writes}
}
function mailbox(id,fields,extra={}){
 const fd=new FormData()
 for(const [key,value] of Object.entries(fields)){
  for(const item of Array.isArray(value)?value:[value])fd.append(key,item)
 }
 const wire=new FormData()
 wire.set('_id',id)
 wire.set('_args',JSON.stringify(encode([fd],wire)))
 return new Request(origin+'/api/migration/actions',{method:'POST',
  headers:{Origin:origin,'Sec-Fetch-Site':'same-origin',...extra},body:wire})
}

test('office marks the chosen notice once and only updates the page for a confirmed receipt',async()=>{
 const id='app/(app)/portals/administration/modules/[slug]/page.tsx#markAdministrationNotificationRead'
 const f=localInbox({answers:[
  {data:true,error:null},{error:null},new Error('Synthetic interrupted reply'),
  {data:null,error:{code:'P0001',message:'Private fixture row'}},{data:null,error:null},
 ]})
 for(const [status,headers,pattern] of [
  [409,{Cookie:'theme=dark; uptilldawn-language=fr','Accept-Language':'en'},/pas confirm/i],
  [409,{Cookie:'theme=dark; uptilldawn-language=de','Accept-Language':'en'},/nicht bestätigt/i],
  [409,{Cookie:'theme=dark; uptilldawn-language=es','Accept-Language':'it'},/niet bevestigd/i],
  [422,{},null],[200,{},null],
 ]){
  const before=f.writes.length
  const response=await finalOperationsActionResponse(mailbox(id,{notification_id:notice},headers),f.db,id)
  assert.equal(response.status,status)
  const result=await response.json()
  if(pattern){
   assert.equal(result.code,'crew_confirmation_unconfirmed')
   assert.match(result.error,pattern)
   assert.equal(result.refresh,undefined)
  }
  if(status===422)assert.equal(result.code,'action_failed')
  if(status===200)assert.equal(result.refresh,true)
  assert.deepEqual(f.writes.slice(before),[['upt_mark_notification_read',{p_notification:notice}]])
 }
})

for(const [surface,id,handler] of routes){
 test(surface+' inbox distinguishes ambiguous controls, malformed receipts and a confirmed empty inbox',async()=>{
  const existing={notification_action:'dismiss_all',confirm:'yes'}
  const reject=localInbox()
  for(const fields of [
   {...existing,confirm:['yes','no']},{...existing,notification_id:notice},
   {...existing,notification_action:'dismiss_one'},{...existing,notification_action:'read_all'},
   {...existing,notification_action:'dismiss_one',notification_id:'not selected'},
   {...existing,notification_id:new File(['Fixture'], 'notification.txt')},
  ]){
   const response=await handler(mailbox(id,fields),reject.db,id)
   assert.equal(response.status,422)
   assert.deepEqual(reject.writes,[])
  }
  const f=localInbox({answers:[
   {data:2,error:'Offline'},{data:2,error:[]},{data:0},
   {data:0.5,error:null},{data:2147483648,error:null},{data:0,error:null},{data:2147483647,error:null},
  ]})
  for(const [i,expected] of [503,503,503,503,503,200,200].entries()){
   const response=await handler(mailbox(id,existing,{
    Cookie:'other=value; uptilldawn-language=fr','Accept-Language':'de',
   }),f.db,id)
   assert.equal(response.status,expected)
   const result=await response.json()
   assert.equal(result.refresh===true,expected===200)
   if(expected===503){
    assert.equal(result.code,'notification_inbox_write_unconfirmed')
    assert.match(result.error,/boîte de réception/)
   }
   assert.equal(f.writes.length,i+1)
  }
  assert.ok(f.writes.every(([name,args])=>name==='upt_manage_own_notification_inbox'&&args.p_action==='dismiss_all'))
 })
}

for(const [surface,id,handler] of routes){
 test(surface+' inbox read-all recovery does not dismiss a notice and a later dismissal affects only its selection',async()=>{
  for(const [language,copy] of [
   ['nl',/Controleer je inbox/],['en',/Check your inbox/],
   ['fr',/boîte de réception/],['de',/Prüfe deinen Posteingang/],
  ]){
   const f=localInbox({answers:[
    {data:44,error:undefined},{data:2,error:null},{data:0,error:null},{data:1,error:null},
   ]})
   const headers={'Accept-Language':language}
   const notices={notification_action:'dismiss_one',notification_id:notice,confirm:'yes'}
   for(const [fields,status] of [[{},503],[{},200],[{},200],[notices,200]]){
    const response=await handler(mailbox(id,fields,headers),f.db,id)
    assert.equal(response.status,status)
    assert.equal(response.headers.get('location'),null)
    const result=await response.json()
    assert.equal(result.refresh,status===200?true:undefined)
    if(status===503){
     assert.equal(result.code,'notification_inbox_write_unconfirmed')
     assert.match(result.error,copy)
     assert.equal(response.headers.get('cache-control'),'private, no-store')
    }
   }
   assert.deepEqual(f.writes,[
    ['upt_manage_own_notification_inbox',{p_action:'read_all'}],
    ['upt_manage_own_notification_inbox',{p_action:'read_all'}],
    ['upt_manage_own_notification_inbox',{p_action:'read_all'}],
    ['upt_manage_own_notification_inbox',{p_action:'dismiss_one',p_notification:notice}],
   ])
  }
 })
}
