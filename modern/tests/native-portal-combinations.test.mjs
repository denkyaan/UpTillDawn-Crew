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
  const db={rpc:async name=>{assert.equal(name,'upt_my_portal_assignments');requested++;return {data,error:null}}}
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
  assert.equal(requested,!owner&&approved&&!blocked&&role!=='admin'?3:0)
 }
 assert.equal(exercised,18432)
})

test('temporary assignment failures, unavailable data and malformed rows preserve only established portal access',async()=>{
 const active={id,role:'staff',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}
 const valid={portal:'promotion',role:'promoter',approved:true,revoked_at:null}
 for(const rpc of [
  async()=>{throw Error('network unavailable')},
  async()=>({data:[valid],error:{code:'timeout'}}),
  async()=>({data:{items:[valid]},error:null}),
  async()=>({data:[null,{...valid,approved:'true'},{...valid,role:'event_staff'}],error:null})
 ]){
  assert.equal((await nativePortalSwitchResponse({rpc},active,request,'events')).headers.get('location'),'/')
  for(const path of ['promotion','administration']){
   const response=await nativePortalSwitchResponse({rpc},active,request,path)
   assert.equal(response.headers.get('location'),'/portals')
   assert.equal(response.headers.has('set-cookie'),false)
  }
 }
 const mixed={rpc:async()=>({data:[null,valid,{...valid,approved:'true'}],error:null})}
 assert.equal((await nativePortalSwitchResponse(mixed,active,request,'promotion')).headers.get('location'),'/portals/promotion')
})
