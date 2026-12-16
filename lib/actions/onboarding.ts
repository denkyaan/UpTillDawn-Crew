'use server'

import { revalidatePath } from '@/lib/save-success'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/crew-server'

const uuid=z.string().uuid()
const step=z.enum(['briefing','safety','map','workplace','responsible','inventory','confirmed'])

export async function completeEventOnboardingStep(fd:FormData){
  const s=await createClient()
  const {data:{user},error:sessionError}=await s.auth.getUser()
  if(sessionError||!user)throw new Error('Aanmelden vereist.')
  const {data:approved,error:approvalError}=await s.rpc('upt_is_approved')
  if(approvalError||approved!==true)throw new Error('ACCOUNT NOG NIET GOEDGEKEURD')
  const eventId=uuid.parse(fd.get('event_id'))
  const value=step.parse(fd.get('step'))
  const {error}=await s.rpc('upt_complete_event_onboarding_step',{p_event:eventId,p_step:value})
  if(error)throw new Error(error.message)
  await revalidatePath('/onboarding')
  await revalidatePath('/events')
}
