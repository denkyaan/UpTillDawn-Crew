import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedStaffFixture,hostedStaffSecret,provisionHostedStaff,cleanHostedStaff} from './hosted-native-staff-fixture.mjs'

const expected=hostedStaffFixture('1','2','a'.repeat(40))
function fake(initial=null){
 let user=initial,currentProfile=null
 const calls=[]
 const service={auth:{admin:{
  getUserById:async id=>{assert.equal(id,expected.id);calls.push('get');return user?{data:{user}}:{error:{status:404}}},
  createUser:async params=>{
   calls.push('create');assert.equal(params.id,expected.id);assert.equal(params.email,expected.email)
   assert.equal(params.email_confirm,true);assert.equal(params.app_metadata.upt_hosted_qa,expected.tag)
   user={id:params.id,email:params.email,app_metadata:params.app_metadata}
   currentProfile={id:params.id,role:'staff',approved:false,account_blocked:false};return {data:{user}}
  },
  deleteUser:async id=>{calls.push('delete');assert.equal(id,expected.id);user=null;currentProfile=null;return {}}
 }},from:table=>{
  assert.equal(table,'profiles')
  const query={select:()=>query,eq:(key,v)=>{assert.equal(v,key==='id'?expected.id:'staff');return query},
   update:change=>{assert.deepEqual(change,{approved:true});currentProfile.approved=true;return query},
   maybeSingle:async()=>({data:currentProfile}),single:async()=>({data:currentProfile})}
  return query
 }}
 return {service,calls}
}
test('only the deterministic per-run Staff UUID can be created or removed',async()=>{
 const x=fake(),args={database:MAIN_QA_DATABASE,service:x.service,fixture:expected}
 assert.equal(hostedStaffFixture('1','2','a'.repeat(40)).id,expected.id)
 assert.notEqual(hostedStaffFixture('1','3','a'.repeat(40)).id,expected.id)
 await provisionHostedStaff({...args,password:hostedStaffSecret()})
 assert.equal(await cleanHostedStaff(args),true)
 assert.equal(await cleanHostedStaff(args),true)
 assert.deepEqual(x.calls,['get','create','get','delete','get','get'])
})

test('cleanup refuses a mismatched account, project or UUID and never deletes it',async()=>{
 const x=fake({id:expected.id,email:expected.email,app_metadata:{}})
 const args={database:MAIN_QA_DATABASE,service:x.service,fixture:expected}
 await assert.rejects(cleanHostedStaff(args),/OWNERSHIP/)
 await assert.rejects(cleanHostedStaff({...args,database:'https://example.net'}),/SCOPE/)
 await assert.rejects(cleanHostedStaff({...args,fixture:{...expected,id:'12345678-0000-4000-8000-000000000000'}}),/SCOPE/)
 assert.deepEqual(x.calls,['get'])
})

test('portal approval uses only the verified synthetic QA approver, never a real seat holder',async()=>{
 const x=hostedStaffFixture('1','2','a'.repeat(40),'promotion')
 const head='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
 for(const allow of [false,true]){
  const calls=[]
  let user,profile,grant
  const service={auth:{admin:{
   getUserById:async id=>id===head?{data:{user:{id,email:allow?'e2e-head-admin@uptilldawn.test':'not-the-qa-id@example.test'}}}:
    user?{data:{user}}:{error:{status:404}},
   createUser:async params=>{calls.push('create');user={id:x.id,email:params.email,app_metadata:params.app_metadata};
    profile={id:x.id,role:'staff',approved:false,account_blocked:false};return {data:{user}}},
   deleteUser:async id=>{assert.equal(id,x.id);calls.push('delete');user=profile=grant=null;return {}}
  }},from:table=>{
   const query={select:()=>query,eq:()=>query,update:values=>{assert.equal(table,'profiles');Object.assign(profile,values);return query},
    single:async()=>({data:profile}),maybeSingle:async()=>({data:table==='upt_organization_leadership'?{user_id:head}:table==='profiles'?profile:grant??null}),
    insert:async values=>{
     assert.equal(table,'portal_role_assignments')
     assert.equal(values.user_id,x.id);assert.equal(values.approved_by,head)
     assert.equal(values.portal,'promotion');assert.equal(values.role,'promoter')
     calls.push('grant');grant={id:'fixture'};return {}
    }}
   return query
  }}
  const args={database:MAIN_QA_DATABASE,service,fixture:x}
  if(!allow){await assert.rejects(provisionHostedStaff({...args,password:hostedStaffSecret()}),/QA_APPROVER/);assert.deepEqual(calls,[])}
  else{
   await provisionHostedStaff({...args,password:hostedStaffSecret()})
   await cleanHostedStaff(args)
   assert.deepEqual(calls,['create','grant','delete'])
  }
 }
})
