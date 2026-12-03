import {createHash,randomBytes} from 'node:crypto'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedStaffFixtureEmail,standalonePortal} from './hosted-native-staff-proof.mjs'
const check=(x,tag)=>{if(!x)throw Error('HOSTED_STAFF_FIXTURE_'+tag)}
export function hostedStaffFixture(run,attempt,sha,portal='staff',purpose='sign-in') {
 check(purpose==='sign-in'||(purpose==='offline-peer'&&portal==='staff'),'PURPOSE')
 const standardEmail=hostedStaffFixtureEmail(run,attempt,portal)
 const email=purpose==='offline-peer'?standardEmail.replace('@','-offline-peer@'):standardEmail
 const namespace=purpose==='offline-peer'?portal+'-offline-peer':portal
 check(/^[0-9a-f]{40}$/.test(sha),'SHA')
 const bytes=createHash('sha256').update('upt-standalone-'+namespace+':'+run+':'+attempt+':'+sha).digest().subarray(0,16)
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128
 const hex=bytes.toString('hex'),id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
 return Object.freeze({id,email,run,attempt,sha,portal,purpose,tag:'standalone-'+namespace+':'+run+':'+attempt+':'+sha})
}
export function hostedStaffSecret(){return 'Ua9!'+randomBytes(32).toString('base64url')}
const absent=response=>response.error?.status===404&&!response.data?.user
const owned=(user,id,email,tag)=>user?.id===id&&user.email===email&&user.app_metadata?.upt_hosted_qa===tag
function checkScope(database,fixture) {
 const expected=hostedStaffFixture(fixture?.run,fixture?.attempt,fixture?.sha,fixture?.portal,fixture?.purpose)
 check(database===MAIN_QA_DATABASE&&['id','email','tag','portal'].every(key=>fixture[key]===expected[key]),'SCOPE')
}
export async function provisionHostedStaff({database,service,fixture,password}) {
 checkScope(database,fixture)
 const {id,email,tag,portal}=fixture
 const spec=standalonePortal(portal)
 let approver
 if(spec.grant){
  const seat=await service.from('upt_organization_leadership').select('user_id').eq('slot','head').maybeSingle()
  check(!seat.error&&seat.data?.user_id,'QA_APPROVER')
  const owner=await service.auth.admin.getUserById(seat.data.user_id)
  check(!owner.error&&owner.data?.user?.id===seat.data.user_id&&owner.data?.user?.email==='e2e-head-admin@uptilldawn.test','QA_APPROVER')
  approver=seat.data.user_id
 }
 check(absent(await service.auth.admin.getUserById(id)),'COLLISION')
 const result=await service.auth.admin.createUser({id,email,password,email_confirm:true,
  app_metadata:{upt_hosted_qa:tag},user_metadata:{full_name:'Temporary QA '+portal+' Sign In'}})
 check(!result.error&&owned(result.data?.user,id,email,tag),'CREATE')
 const original=await service.from('profiles').select('id,role,approved,account_blocked').eq('id',id).maybeSingle()
 check(!original.error&&original.data?.id===id&&original.data.role==='staff'&&original.data.account_blocked===false,'INITIAL_PROFILE')
 const updated=await service.from('profiles').update({approved:true,...(spec.dbRole!=='staff'?{role:spec.dbRole}:{})}).eq('id',id).eq('role','staff')
  .select('id,role,approved,account_blocked').single()
 check(!updated.error&&updated.data?.id===id&&updated.data.role===spec.dbRole&&
  updated.data.approved===true&&updated.data.account_blocked===false,'APPROVAL')
 if(spec.grant){
  const grant=await service.from('portal_role_assignments').insert({user_id:id,portal,role:spec.grant,
   approved:true,approved_by:approver,approved_at:new Date().toISOString()})
  check(!grant.error,'GRANT')
 }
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
 if(standalonePortal(fixture.portal).grant){
  const grants=await service.from('portal_role_assignments').select('id').eq('user_id',id).maybeSingle()
  check(!grants.error&&grants.data===null,'GRANT_STILL_PRESENT')
 }
 return true
}
