import type {StaffRegisterRpc} from '../../../lib/venue/signed-staff-register-transport.ts'
import {signedStaffRegisterHost,signedOperationalStaffRegisterHost,staffRegisterNotFound} from '../../../lib/venue/staff-register-host.ts'
import {sourceReadSession,attachSourceCookies,type SourceReadSession} from './native-main-reads.ts'
import {runtimeForRequest,type RuntimeEnvironment} from './runtime-scope.ts'

export type NativeStaffRegisterEnvironment=RuntimeEnvironment&{
 SUPABASE_ANON_KEY:string
 UPT_MIGRATION_ALLOW_WRITES?:string
 UPT_MAIN_OWN_REGISTER_ENABLED?:string
 UPT_STAFF_REGISTER_RUNTIME?:string
 UPT_STAFF_REGISTER_HTTP_ENABLED?:string
 UPT_STAFF_REGISTER_MAIN_TEST_EVENT?:string
 UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR?:string
 UPT_STAFF_REGISTER_PILOT_EXPIRES_AT?:string
}
export async function nativeStaffRegister(request:Request,env:NativeStaffRegisterEnvironment){
 const scope=runtimeForRequest(request.url,env)
 if(!scope?.standalone)return staffRegisterNotFound()
 let session:SourceReadSession|null=null
 const ordinary=env.UPT_MAIN_OWN_REGISTER_ENABLED==='true'&&env.UPT_STAFF_REGISTER_HTTP_ENABLED!=='true'
 const verify=async()=>{
  const actor=await sourceReadSession(request,env)
  if(!actor.ok){
   if(actor.status===503)throw new Error('Staff register unavailable')
   return null
  }
  session=actor
  const rpc:StaffRegisterRpc=(name,args,signal)=>(ordinary?actor.db.rpc('upt_own_register_staff_operational',args):actor.db.rpc(name,args)).retry(false).abortSignal(signal)
  return {id:actor.identity.id,role:actor.identity.role,effectiveRole:actor.identity.effective_role,owner:actor.identity.is_owner,
   approved:actor.identity.approved,blocked:actor.identity.account_blocked,
   // Use only the fixed operational database RPC in ordinary Main. The
   // generated table types remain unchanged for the existing trial transport.
   rpc}
 }
 const origin={supabaseUrl:env.SUPABASE_URL,publishableKey:env.SUPABASE_ANON_KEY}
 const response=ordinary
 ?await signedOperationalStaffRegisterHost(request,{...origin,writesAllowed:env.UPT_MIGRATION_ALLOW_WRITES==='true'},verify)
 :await signedStaffRegisterHost(request,{...origin,enableFor:env.UPT_STAFF_REGISTER_RUNTIME,
  testEvent:env.UPT_STAFF_REGISTER_MAIN_TEST_EVENT,testOperator:env.UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR,
  expiresAt:env.UPT_STAFF_REGISTER_PILOT_EXPIRES_AT,
  writesAllowed:env.UPT_MIGRATION_ALLOW_WRITES==='true'&&env.UPT_STAFF_REGISTER_HTTP_ENABLED==='true'},verify)
 return session?attachSourceCookies(response,session):response
}
