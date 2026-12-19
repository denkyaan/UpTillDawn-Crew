import {qrSignedSession} from '../qr-entry-read.ts'
import {requestQueryOnce,withRequestDeadline} from '../request-deadline.ts'
import type {createClient} from '../supabase/crew-server'

/** One signed proof before an original server action invokes a mutation. */
export async function requireConfirmedAdminAction(open:typeof createClient){
 const access=await withRequestDeadline(6500,async signal=>{
  const s=await open()
  signal.throwIfAborted()
  const actor=qrSignedSession(await s.auth.getUser())
  signal.throwIfAborted()
  if(actor.status!=='ready')return {status:actor.status} as const
  const user=actor.user
  const [approval,permission]=await Promise.all([
   requestQueryOnce(s.rpc('upt_is_approved'),signal),
   requestQueryOnce(s.rpc('upt_is_admin',{uid:user.id}),signal),
  ])
  signal.throwIfAborted()
  if(approval.error||permission.error||typeof approval.data!=='boolean'||typeof permission.data!=='boolean')
   return {status:'unavailable'} as const
  return approval.data&&permission.data?{status:'allowed',s,user} as const:{status:'denied'} as const
 }).catch(()=>({status:'unavailable'} as const))
 if(access.status==='signIn')throw Error('Aanmelden vereist.')
 if(access.status==='denied')throw Error('Geen toegang.')
 if(access.status!=='allowed')throw Error('De aanvraag kon niet worden verwerkt. Probeer opnieuw.')
 return {s:access.s,user:access.user}
}
