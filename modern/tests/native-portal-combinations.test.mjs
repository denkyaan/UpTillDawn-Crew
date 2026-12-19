import test from 'node:test'
import assert from 'node:assert/strict'
import {nativePortalSwitchResponse} from '../src/api/native-standalone-routes.ts'

const portals=['events','promotion','administration']
const grant=['event_staff','promoter','administrative_staff']
const roles=['staff','responsible_lead','admin']
const previews=[null,...roles]
const states=['absent','granted','pending','revoked']
const locations=['/','/portals/promotion','/portals/administration']
const request=new Request('https://example.test/portals/switch/events')
const id='11111111-1111-4111-8111-111111111111'
const assignmentDb=load=>({rpc:name=>{
 assert.equal(name,'upt_my_portal_assignments')
 return {retry(retry){assert.equal(retry,false);return this},abortSignal:load}
}})

test('all 18,432 role, preview, approval, blocked, owner, delegation and destination cases',async()=>{
 let exercised=0
 for(const role of roles)for(const preview of previews)
 for(const approved of [false,true])for(const blocked of [false,true])for(const owner of [false,true])
 for(const events of states)for(const promo of states)for(const admin of states){
  const flags=[events,promo,admin]
  const data=flags.flatMap((flag,i)=>flag==='absent'?[]:[{
   portal:portals[i],role:grant[i],approved:flag!=='pending',revoked_at:flag==='revoked'?'2026-10-01':null
  }])
  const identity={id,role,effective_role:preview,full_name:null,approved,account_blocked:blocked,is_owner:owner}
  let requested=0
  const db=assignmentDb(async()=>{requested++;return {data,error:null}})
  for(const [i,target] of portals.entries()){
   const allowed=owner||(approved&&!blocked&&(role==='admin'||i===0||flags[i]==='granted'))
   const response=await nativePortalSwitchResponse(db,identity,request,target)
   assert.equal(response.status,307)
   assert.equal(response.headers.get('location'),allowed?locations[i]:'/portals')
   const cookie=response.headers.get('set-cookie')
   if(allowed)assert.match(cookie,new RegExp('^uptilldawn-last-portal='+target+';'))
   else assert.equal(cookie,null)
   exercised++
  }
  assert.equal(requested,!owner&&approved&&!blocked&&role!=='admin'?2:0)
 }
 assert.equal(exercised,18432)
})

test('temporary assignment failures, unavailable data and malformed rows preserve only established portal access',async()=>{
 const active={id,role:'staff',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
 const valid={portal:'promotion',role:'promoter',approved:true,revoked_at:null}
 for(const [rpc,status] of [
  [async()=>{throw Error('network unavailable')},503],
  [async()=>({data:[valid],error:{code:'timeout'}}),503],
  [async()=>({data:{items:[valid]},error:null}),503],
  [async()=>({data:[null,{...valid,approved:'true'},{...valid,role:'event_staff'}],error:null}),307]
 ]){
  assert.equal((await nativePortalSwitchResponse(assignmentDb(rpc),active,request,'events')).headers.get('location'),'/')
  for(const path of ['promotion','administration']){
   const response=await nativePortalSwitchResponse(assignmentDb(rpc),active,request,path)
   assert.equal(response.status,status)
   assert.equal(response.headers.get('location'),status===307?'/portals':null)
   assert.equal(response.headers.has('set-cookie'),false)
  }
 }
 const mixed=assignmentDb(async()=>({data:[null,valid,{...valid,approved:'true'}],error:null}))
 assert.equal((await nativePortalSwitchResponse(mixed,active,request,'promotion')).headers.get('location'),'/portals/promotion')
})


test('slow assignment read is bounded and abandoned portal switches cannot update the cookie',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const identity={id,role:'staff',approved:true,account_blocked:false,is_owner:false}
 const valid={portal:'promotion',role:'promoter',approved:true,revoked_at:null}
 let calls=0, signal, finish
 const db=assignmentDb(s=>{calls++;signal=s;return new Promise(resolve=>{finish=resolve})})
 const events=await nativePortalSwitchResponse(db,identity,request,'events')
 assert.equal(events.headers.get('location'),'/')
 assert.equal(calls,0)
 const timed=nativePortalSwitchResponse(db,identity,request,'promotion')
 await Promise.resolve()
 assert.equal(calls,1)
 t.mock.timers.tick(3999)
 assert.equal(signal.aborted,false)
 t.mock.timers.tick(1)
 const fallback=await timed
 assert.equal(signal.aborted,true)
 assert.equal(fallback.status,503)
 assert.equal(fallback.headers.get('location'),null)
 assert.match(await fallback.text(),/href="\/portals\/switch\/promotion"/)
 assert.equal(fallback.headers.has('set-cookie'),false)
 finish({data:[valid],error:null})
 const controller=new AbortController()
 const leaving=new Request(request.url,{signal:controller.signal})
 const switched=nativePortalSwitchResponse(db,identity,leaving,'promotion')
 await Promise.resolve()
 assert.equal(calls,2)
 controller.abort()
 finish({data:[valid],error:null})
 const cancelled=await switched
 assert.equal(cancelled.headers.get('location'),'/portals')
 assert.equal(cancelled.headers.has('set-cookie'),false)
 assert.equal(signal.aborted,true)
 const after=await nativePortalSwitchResponse(db,identity,leaving,'events')
 assert.equal(after.headers.has('set-cookie'),false)
 assert.equal(calls,2)
})
