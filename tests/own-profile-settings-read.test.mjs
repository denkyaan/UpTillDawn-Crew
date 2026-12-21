import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readOwnProfileSettings} from '../lib/own-profile-settings-read.ts'

const profile={id:'signed-in-actor',profile_photo_url:'signed-in-actor/fixture.png',email:'fixture@example.invalid',full_name:null,home_address:null,phone_number:null,date_of_birth:null,national_register_number:null,iban:null}
const option={id:'post-1',name:'Fixture post'}
const waiting=()=>new Promise(()=>{})
const rpcKeys=['upt_own_profile_details','upt_own_workplace_preference','upt_profile_workplace_options','upt_current_is_owner']
const defaults=[[profile],option.id,[option],true]
function fixture(replies={},preview=()=>({data:{signedUrl:'/fixture-signed-preview'},error:null})){
 const calls=[]
 const previews=[]
 const db={
  rpc(key){
   const record={key,retry:null,signal:null}
   const builder={retry(x){record.retry=x;return builder},abortSignal(x){record.signal=x;return builder},
    async then(resolve,reject){
     calls.push(record)
     try{resolve(await (replies[key]?replies[key]():{data:defaults[rpcKeys.indexOf(key)],error:null}))}
     catch(error){reject(error)}
    }}
   return builder
  },
  storage:{from(bucket){return {createSignedUrl(path,duration){previews.push({bucket,path,duration});return preview()}}}},
 }
 return {calls,previews,read:(admin=false,owner=false)=>readOwnProfileSettings(db,profile.id,admin,owner,30,18)}
}
test('confirmed profile and preferences can be edited; optional preview is scoped; admins omit unrelated reads',async()=>{
 const f=fixture()
 assert.deepEqual(await f.read(),{profile,workplaceReadFailed:false,workplaceOptions:[option],preferredWorkplaceId:option.id,photoUrl:'/fixture-signed-preview',isOwner:false})
 assert.deepEqual(f.calls.map(x=>x.key),rpcKeys.slice(0,3))
 assert.deepEqual(f.previews,[{bucket:'profile-photos',path:profile.profile_photo_url,duration:300}])
 assert.ok(f.calls.every(x=>x.retry===false&&x.signal instanceof AbortSignal))
 const a=fixture({upt_own_workplace_preference:waiting,upt_profile_workplace_options:waiting})
 const data=await a.read(true,true)
 assert.equal(data.workplaceReadFailed,false)
 assert.equal(data.isOwner,true)
 assert.deepEqual(a.calls.map(x=>x.key),[rpcKeys[0],rpcKeys[3]])
})
test('unresponsive workplace requests are each cancelled; confirmed profile does not disappear',async()=>{
 for(const key of rpcKeys.slice(1,3)){
  const f=fixture({[key]:waiting})
  const data=await f.read()
  assert.equal(data.profile,profile)
  assert.equal(data.workplaceReadFailed,true)
  const reads=f.calls.filter(x=>x.key===key)
  assert.equal(reads.length,1)
  assert.equal(reads[0].signal.aborted,true)
 }
})
test('missing or ambiguous workplace replies are not a valid edit state',async()=>{
 const cases=[
  {upt_own_workplace_preference:()=>({data:null,error:{}})},
  {upt_own_workplace_preference:()=>({data:false,error:null})},
  {upt_profile_workplace_options:()=>({data:[],error:{}})},
  {upt_profile_workplace_options:()=>({data:{},error:null})},
  {upt_profile_workplace_options:()=>({data:[null],error:null})},
  {upt_profile_workplace_options:()=>({data:[option,option],error:null})},
  {upt_profile_workplace_options:()=>({data:[{id:'',name:'None'}],error:null})},
  {upt_profile_workplace_options:()=>({data:[{id:'x',name:2}],error:null})},
  {upt_profile_workplace_options:()=>({data:[{id:'x',name:' '}],error:null})},
 ]
 for(const c of cases)assert.equal((await fixture(c).read()).workplaceReadFailed,true)
 const empty=await fixture({
  upt_own_workplace_preference:()=>({data:null,error:null}),
  upt_profile_workplace_options:()=>({data:[],error:null}),
 }).read()
 assert.equal(empty.workplaceReadFailed,false)
 assert.equal(empty.preferredWorkplaceId,null)
 assert.deepEqual(empty.workplaceOptions,[])
})
test('unknown profile rows never activate form or photo reads',async()=>{
 const cases=[{data:[profile,profile],error:null},{data:[{...profile,id:'other-user'}],error:null},
  {data:[profile],error:{}},{data:[profile]},{data:[{id:profile.id}],error:null},{data:null,error:null}]
 for(const response of cases){
  const f=fixture({upt_own_profile_details:()=>response})
  assert.equal((await f.read()).profile,null)
  assert.deepEqual(f.previews,[])
 }
 const f=fixture({upt_own_profile_details:waiting})
 assert.equal((await f.read()).profile,null)
 assert.equal(f.calls[0].signal.aborted,true)
})
test('optional photo or Owner badge can fail independently without hiding a confirmed profile',async()=>{
 const f=fixture({upt_current_is_owner:waiting},waiting)
 const data=await f.read(true,true)
 assert.equal(data.profile,profile)
 assert.equal(data.photoUrl,null)
 assert.equal(data.isOwner,false)
 assert.equal(f.calls[1].signal.aborted,true)
 assert.equal(f.previews.length,1)
 for(const x of [{data:{signedUrl:'invalid'},error:{}},{data:null,error:null},{data:{},error:null}]){
  assert.equal((await fixture({},()=>x).read()).photoUrl,null)
 }
 assert.equal((await fixture({upt_current_is_owner:()=>({data:true,error:{}})}).read(true,true)).isOwner,false)
})
