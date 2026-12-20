'use server'

import { confirmCrewAction } from '@/lib/crew/crew-confirmation-receipt'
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
  const saved=await confirmCrewAction('upt_complete_event_onboarding_step',signal=>
    s.rpc('upt_complete_event_onboarding_step',{p_event:eventId,p_step:value}).retry(false).abortSignal(signal))
  if(!saved)throw new Error('Deze voorbereidingsstap kon niet worden bevestigd.')
  await revalidatePath('/onboarding')
  await revalidatePath('/events')
}
