import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {signedStaffRegisterHost} from '@/lib/venue/staff-register-host'
import type {StaffRegisterRpc} from '@/lib/venue/signed-staff-register-transport'

export const dynamic='force-dynamic'

async function handle(request:Request){
 return signedStaffRegisterHost(request,{
  enableFor:process.env.UPT_STAFF_REGISTER_RUNTIME,
  supabaseUrl:process.env.NEXT_PUBLIC_SUPABASE_URL,
  publishableKey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  testEvent:process.env.UPT_STAFF_REGISTER_MAIN_TEST_EVENT,
  testOperator:process.env.UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR,
  expiresAt:process.env.UPT_STAFF_REGISTER_PILOT_EXPIRES_AT,
  writesAllowed:process.env.UPT_STAFF_REGISTER_HTTP_ENABLED==='true',
 },async()=>{
  const user=await getCurrentUser()
  if(!user)return null
  const db=await createClient()
  // The pending, default-revoked database function is not yet a runtime
  // guarantee. Cast only this one schema contract, not the signed client.
  const rpc=db.rpc.bind(db) as unknown as StaffRegisterRpc
  return {id:user.id,role:user.realRole,effectiveRole:user.role,owner:user.isOwner,
   approved:user.approved,blocked:user.account_blocked,rpc}
 })
}
export async function GET(request:Request){return handle(request)}
export async function POST(request:Request){return handle(request)}
