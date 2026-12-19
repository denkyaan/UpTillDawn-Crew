'use server'
import { revalidatePath } from '@/lib/save-success'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/crew-server'
import { humanizeAppError } from '@/lib/client-error-message'
import { confirmCrewAction } from '@/lib/crew/crew-confirmation-receipt'
const uuid=z.string().uuid()
async function verifiedPersonnelAdmin(){
 const s=await createClient()
 const {data:{user},error:sessionError}=await s.auth.getUser()
 if(sessionError||!user)throw new Error('Aanmelden vereist.')
 const {data:isAdmin,error:permissionError}=await s.rpc('upt_is_admin',{uid:user.id})
 if(permissionError||isAdmin!==true)throw new Error('Geen toegang.')
 return {s,user}
}
export async function deletePersonnel(fd:FormData){
 const {s,user}=await verifiedPersonnelAdmin()
 const target=uuid.parse(fd.get('user_id')).toLowerCase()
 if(target===user.id)throw new Error('Je kunt je eigen account niet verwijderen.')
 const [{data:profile,error:profileError},{data:attachments,error:attachmentError}]=await Promise.all([
  s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,profile_photo_url').eq('id',target).maybeSingle(),
  s.from('work_attachments').select('storage_path').eq('uploaded_by',target),
 ])
 if(profileError||attachmentError||profile?.id!==target||!Array.isArray(attachments))
  throw new Error('Gebruiker of bestanden konden niet veilig worden gecontroleerd.')
 const workPaths=attachments.map(row=>row.storage_path).filter(Boolean)
 // The account RPC protects owners and unsettled inventory, and transfers the
 // surviving storage ownership. A refused account removal must touch no files.
 const {error}=await s.rpc('upt_admin_set_account',{p_user:target,p_approved:false,p_role:'__delete__'})
 if(error)throw new Error(humanizeAppError(error))
 if(workPaths.length){const {error}=await s.storage.from('work-media').remove(workPaths);if(error)throw new Error('Account verwijderd; werkbestanden niet opgeruimd.')}
 if(profile.profile_photo_url){const {error}=await s.storage.from('profile-photos').remove([profile.profile_photo_url]);if(error)throw new Error('Account verwijderd; profielfoto niet opgeruimd.')}
 await revalidatePath('/personnel');await revalidatePath('/crew');await revalidatePath('/chat');await revalidatePath('/events');await revalidatePath('/workplaces');await revalidatePath('/shifts');await revalidatePath('/tasks');await revalidatePath('/briefings');await revalidatePath('/')
}


export async function setPersonnelBlock(fd:FormData){
 const {s,user}=await verifiedPersonnelAdmin()
 const target=uuid.parse(fd.get('user_id')).toLowerCase()
 if(target===user.id)throw new Error('Je kunt je eigen account niet blokkeren.')
 const selection=fd.getAll('blocked')
 if(selection.length!==1)throw new Error('Duid aan of dit account geblokkeerd moet zijn.')
 const blocked=z.enum(['true','false']).parse(selection[0])==='true'
 const reason=String(fd.get('reason')||'').trim().slice(0,1000)||undefined
 const confirmed=await confirmCrewAction('upt_admin_set_personnel_block',signal=>
  s.rpc('upt_admin_set_personnel_block',{p_user:target,p_blocked:blocked,p_reason:reason}).retry(false).abortSignal(signal))
 if(!confirmed)throw new Error('Blokkeerstatus niet opgeslagen.')
 await revalidatePath('/personnel');await revalidatePath('/crew');await revalidatePath('/');await revalidatePath('/events');await revalidatePath('/shifts');await revalidatePath('/workplaces')
}


export async function setPersonnelRole(fd:FormData){
 const {s,user}=await verifiedPersonnelAdmin()
 const target=uuid.parse(fd.get('user_id')).toLowerCase()
 const role=z.enum(['admin','responsible_lead','staff']).parse(fd.get('role')||'staff')
 if(target===user.id&&role!=='admin')throw new Error('Je kunt je eigen beheerderstoegang hier niet intrekken.')
 const confirmed=await confirmCrewAction('upt_admin_set_account',signal=>
  s.rpc('upt_admin_set_account',{p_user:target,p_approved:true,p_role:role}).retry(false).abortSignal(signal))
 if(!confirmed)throw new Error('Rolwijziging niet uitgevoerd.')
 await revalidatePath('/crew');await revalidatePath('/personnel');await revalidatePath('/workplaces');await revalidatePath('/events');await revalidatePath('/')
}
