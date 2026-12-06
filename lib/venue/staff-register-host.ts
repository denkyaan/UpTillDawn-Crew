import {GOD_ENVIRONMENTS} from '../god-mode-environments.ts'
import {signedStaffRegisterTransport,type StaffRegisterRpc} from './signed-staff-register-transport.ts'
import {staffRegisterRequest} from './staff-register-request.ts'

export const STAFF_REGISTER_PREFIX='/api/crew/register'
type RegisterWorker={
 role:unknown
 effectiveRole:unknown
 owner:unknown
 approved:unknown
 blocked:unknown
 rpc:StaffRegisterRpc
}
type RegisterScope={
 enableFor:unknown
 supabaseUrl:unknown
 publishableKey:unknown
 writesAllowed:boolean
}

/** This is a separate operational switch, not the loopback rehearsal flag.
 * Neither a different host nor the Main candidate grants scoped access. */
export function staffRegisterHostOrigin(request:Request,scope:RegisterScope):string|null{
 if(scope.writesAllowed!==true||typeof scope.publishableKey!=='string'||
    !scope.publishableKey.startsWith('sb_publishable_'))return null
 const runtime=scope.enableFor==='main'?GOD_ENVIRONMENTS.main:
  scope.enableFor==='production'?GOD_ENVIRONMENTS.production:null
 return runtime&&scope.supabaseUrl===runtime.supabaseUrl&&new URL(request.url).origin===runtime.origin
  ?runtime.origin:null
}
export const staffRegisterNotFound=()=>Response.json({status:'unavailable'},{status:404,headers:{
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
}})

/** Supplied only with a server-verified session; never a request-supplied role.
 * Database scope, current work assignment and settlement are verified again by
 * the caller-bound RPC, which is denied by default independently of this host. */
export function signedStaffRegisterHost(
 request:Request,scope:RegisterScope,verify:()=>Promise<RegisterWorker|null>,
):Promise<Response>{
 const origin=staffRegisterHostOrigin(request,scope)
 if(!origin)return Promise.resolve(staffRegisterNotFound())
 return staffRegisterRequest({origin,prefix:STAFF_REGISTER_PREFIX,async authorize(){
  const worker=await verify()
  if(!worker||worker.role!=='staff'||worker.effectiveRole!=='staff'||worker.owner!==false||
     worker.approved!==true||worker.blocked!==false)return null
  return signedStaffRegisterTransport(worker.rpc)
 }})(request)
}
