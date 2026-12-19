import {GOD_ENVIRONMENTS} from '../god-mode-environments.ts'
import {signedStaffRegisterTransport,type StaffRegisterRpc} from './signed-staff-register-transport.ts'
import {staffRegisterRequest} from './staff-register-request.ts'

export const STAFF_REGISTER_PREFIX='/api/crew/register'
type RegisterWorker={
 id:unknown
 role:unknown
 effectiveRole:unknown
 owner:unknown
 approved:unknown
 blocked:unknown
 rpc:StaffRegisterRpc
}
type OperationalScope=Pick<RegisterScope,'supabaseUrl'|'publishableKey'|'writesAllowed'>
type RegisterScope={
 enableFor:unknown
 supabaseUrl:unknown
 publishableKey:unknown
 writesAllowed:boolean
 testEvent:unknown
 testOperator:unknown
 expiresAt:unknown
}

const uuid=(value:unknown):value is string=>typeof value==='string'&&
 /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)&&value!=='00000000-0000-0000-0000-000000000000'

function pilotWindowOpen(expiresAt:unknown,now=Date.now()):boolean{
 if(typeof expiresAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(expiresAt))return false
 const end=Date.parse(expiresAt)
 if(!Number.isFinite(end))return false
 const canonical=expiresAt.includes('.')?expiresAt:expiresAt.replace('Z','.000Z')
 return new Date(end).toISOString()===canonical&&end>now&&end<=now+8*60*60*1000
}

/** This is a separate operational switch, not the loopback rehearsal flag.
 * Neither a different host nor the Main candidate grants scoped access. */
export function staffRegisterHostOrigin(request:Request,scope:RegisterScope):string|null{
 if(scope.writesAllowed!==true||scope.enableFor!=='main'||!uuid(scope.testEvent)||!uuid(scope.testOperator)||
    !pilotWindowOpen(scope.expiresAt)||typeof scope.publishableKey!=='string'||!scope.publishableKey.startsWith('sb_publishable_'))return null
 const runtime=GOD_ENVIRONMENTS.main
 return scope.supabaseUrl===runtime.supabaseUrl&&new URL(request.url).origin===runtime.origin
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
 return staffRegisterRequest({origin,prefix:STAFF_REGISTER_PREFIX,async authorize(_request,signal){
  const worker=await verify()
  if(!pilotWindowOpen(scope.expiresAt)||!worker||worker.id!==scope.testOperator||worker.role!=='staff'||worker.effectiveRole!=='staff'||worker.owner!==false||
     worker.approved!==true||worker.blocked!==false)return null
  return signedStaffRegisterTransport(async(name,args,dispatchSignal)=>{
   if(!pilotWindowOpen(scope.expiresAt))return {data:null,error:'rehearsal_scope_unavailable'}
   if(args.p_command!=='discover'&&args.p_event!==scope.testEvent)return {data:null,error:'rehearsal_scope_unavailable'}
   const result=await worker.rpc(name,args,dispatchSignal)
   if(args.p_command==='discover'&&result?.error===null&&result.data!==null&&
      (typeof result.data!=='object'||!('eventId' in result.data)||result.data.eventId!==scope.testEvent))
    return {data:null,error:null}
   return result
  },signal)
 }})(request)
}

/** Operational Main route. No test accounts or experimental bindings participate.
 * The signed, server-derived role and the configured event/workplace/shift are
 * checked again in the separate operational database RPC. */
export function signedOperationalStaffRegisterHost(
 request:Request,scope:OperationalScope,verify:()=>Promise<RegisterWorker|null>,
):Promise<Response>{
 return signedOrdinaryStaffRegister(request,scope,verify,GOD_ENVIRONMENTS.main)
}

/** Production is a distinct trust boundary, never an extension of the Main pilot. */
export function signedProductionStaffRegisterHost(
 request:Request,scope:OperationalScope,verify:()=>Promise<RegisterWorker|null>,
):Promise<Response>{
 return signedOrdinaryStaffRegister(request,scope,verify,GOD_ENVIRONMENTS.production)
}

function signedOrdinaryStaffRegister(
 request:Request,scope:OperationalScope,verify:()=>Promise<RegisterWorker|null>,
 runtime:(typeof GOD_ENVIRONMENTS)[keyof typeof GOD_ENVIRONMENTS],
):Promise<Response>{
 if(!scope.writesAllowed||scope.supabaseUrl!==runtime.supabaseUrl||new URL(request.url).origin!==runtime.origin||
    typeof scope.publishableKey!=='string'||!scope.publishableKey.startsWith('sb_publishable_'))return Promise.resolve(staffRegisterNotFound())
 return staffRegisterRequest({origin:runtime.origin,prefix:STAFF_REGISTER_PREFIX,async authorize(_request,signal){
  const worker=await verify()
  if(!worker||!uuid(worker.id)||worker.role!=='staff'||worker.effectiveRole!=='staff'||worker.owner!==false||
     worker.approved!==true||worker.blocked!==false)return null
  return signedStaffRegisterTransport(worker.rpc,signal)
 }})(request)
}
