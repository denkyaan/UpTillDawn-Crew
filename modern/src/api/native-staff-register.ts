import {signedStaffRegisterHost,staffRegisterNotFound} from '../../../lib/venue/staff-register-host.ts'
import {sourceReadSession,attachSourceCookies,type SourceReadSession} from './native-main-reads.ts'
import {runtimeForRequest,type RuntimeEnvironment} from './runtime-scope.ts'

export type NativeStaffRegisterEnvironment=RuntimeEnvironment&{
 SUPABASE_ANON_KEY:string
 UPT_MIGRATION_ALLOW_WRITES?:string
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
 const response=await signedStaffRegisterHost(request,{
  enableFor:env.UPT_STAFF_REGISTER_RUNTIME,
  supabaseUrl:env.SUPABASE_URL,
  publishableKey:env.SUPABASE_ANON_KEY,
  testEvent:env.UPT_STAFF_REGISTER_MAIN_TEST_EVENT,
  testOperator:env.UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR,
  expiresAt:env.UPT_STAFF_REGISTER_PILOT_EXPIRES_AT,
  writesAllowed:env.UPT_MIGRATION_ALLOW_WRITES==='true'&&env.UPT_STAFF_REGISTER_HTTP_ENABLED==='true',
 },async()=>{
  const actor=await sourceReadSession(request,env)
  if(!actor.ok){
   if(actor.status===503)throw new Error('Staff register unavailable')
   return null
  }
  session=actor
  return {id:actor.identity.id,role:actor.identity.role,effectiveRole:actor.identity.effective_role,owner:actor.identity.is_owner,
   approved:actor.identity.approved,blocked:actor.identity.account_blocked,rpc:actor.db.rpc.bind(actor.db)}
 })
 return session?attachSourceCookies(response,session):response
}
