import {createHash,randomBytes} from 'node:crypto'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedStaffFixtureEmail} from './hosted-native-staff-proof.mjs'
const check=(x,tag)=>{if(!x)throw Error('HOSTED_STAFF_FIXTURE_'+tag)}
export function hostedStaffFixture(run,attempt,sha) {
 const email=hostedStaffFixtureEmail(run,attempt)
 check(/^[0-9a-f]{40}$/.test(sha),'SHA')
 const bytes=createHash('sha256').update('upt-standalone-staff:'+run+':'+attempt+':'+sha).digest().subarray(0,16)
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128
 const hex=bytes.toString('hex'),id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
 return Object.freeze({id,email,run,attempt,sha,tag:'standalone-staff:'+run+':'+attempt+':'+sha})
}
export function hostedStaffSecret(){return 'Ua9!'+randomBytes(32).toString('base64url')}
const absent=response=>response.error?.status===404&&!response.data?.user
const owned=(user,id,email,tag)=>user?.id===id&&user.email===email&&user.app_metadata?.upt_hosted_qa===tag
function checkScope(database,fixture) {
 const expected=hostedStaffFixture(fixture?.run,fixture?.attempt,fixture?.sha)
 check(database===MAIN_QA_DATABASE&&['id','email','tag'].every(key=>fixture[key]===expected[key]),'SCOPE')
}
export async function provisionHostedStaff({database,service,fixture,password}) {
 checkScope(database,fixture)
 const {id,email,tag}=fixture
 check(absent(await service.auth.admin.getUserById(id)),'COLLISION')
 const result=await service.auth.admin.createUser({id,email,password,email_confirm:true,
  app_metadata:{upt_hosted_qa:tag},user_metadata:{full_name:'Temporary QA Staff Sign In'}})
 check(!result.error&&owned(result.data?.user,id,email,tag),'CREATE')
 const original=await service.from('profiles').select('id,role,approved,account_blocked').eq('id',id).maybeSingle()
 check(!original.error&&original.data?.id===id&&original.data.role==='staff'&&original.data.account_blocked===false,'INITIAL_PROFILE')
 const updated=await service.from('profiles').update({approved:true}).eq('id',id).eq('role','staff')
  .select('id,role,approved,account_blocked').single()
 check(!updated.error&&updated.data?.id===id&&updated.data.role==='staff'&&
  updated.data.approved===true&&updated.data.account_blocked===false,'APPROVAL')
}
export async function cleanHostedStaff({database,service,fixture}) {
 checkScope(database,fixture)
 const {id,email,tag}=fixture
 const current=await service.auth.admin.getUserById(id)
 if(!absent(current)){
  check(!current.error&&owned(current.data?.user,id,email,tag),'OWNERSHIP')
  const removed=await service.auth.admin.deleteUser(id)
  check(!removed.error,'DELETE')
  check(absent(await service.auth.admin.getUserById(id)),'STILL_PRESENT')
 }
 const profile=await service.from('profiles').select('id').eq('id',id).maybeSingle()
 check(!profile.error&&profile.data===null,'PROFILE_STILL_PRESENT')
 return true
}
