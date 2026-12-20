'use server'
import {revalidatePath} from 'next/cache'
import {redirect} from 'next/navigation'
import {z} from 'zod'
import {withRequestDeadline} from '@/lib/request-deadline'
import {createClient} from '@/lib/supabase/crew-server'
import {getCurrentUser} from '@/lib/actions/auth'
import {ADMINISTRATION_PERSONNEL_PATH,isAdministrationPersonnelAction,personnelActionReturn} from '@/lib/personnel-workspace'

import {confirmedPersonnelRolePair,expectedPersonnelRoleRevision} from '@/lib/personnel-role-revision'

export type RoleSaveState={error:string|null;reload?:boolean;unconfirmed?:boolean}
const uuid=z.string().uuid()
const role=z.enum(['staff','responsible_lead','promotion','administration','head','left_hand','right_hand'])
const leadership=new Set(['head','left_hand','right_hand'])
export async function savePersonnelRoleSlot(_state:RoleSaveState,form:FormData):Promise<RoleSaveState>{
 const actor=await getCurrentUser()
 const origin=form.get('personnel_origin')
 if(!actor||!actor.realIsAdmin||!actor.approved||actor.account_blocked||(isAdministrationPersonnelAction(origin)&&!actor.isAdmin))return {error:'Je hebt geen toestemming om rollen te wijzigen.'}
 const revision=expectedPersonnelRoleRevision(form.get('roles_revision'))
 if(revision===undefined)return {error:null,reload:true}
 const id=uuid.safeParse(form.get('user_id'))
 const first=role.safeParse(form.get('role_one'))
 const rawTwo=String(form.get('role_two')??'')
 const second=rawTwo&&rawTwo!=='none'?role.safeParse(rawTwo):null
 const slot=z.enum(['1','2']).safeParse(form.get('save_slot'))
 if(!id.success||!first.success||!slot.success||(second&&!second.success))return {error:'Ongeldige rolkeuze. Controleer de velden.'}
 const user=id.data,roleOne=first.data,roleTwo=second?.data??null
 const confirmHead=form.get('confirm_head')==='yes'
 if(roleOne===roleTwo)return {error:'Rol 1 en Rol 2 moeten verschillend zijn.'}
 if((roleOne==='staff'&&roleTwo==='responsible_lead')||(roleOne==='responsible_lead'&&roleTwo==='staff')||
   (leadership.has(roleOne)&&roleTwo!==null&&leadership.has(roleTwo))||
   (roleOne==='administration'&&roleTwo!==null&&leadership.has(roleTwo))||
   (roleTwo==='administration'&&leadership.has(roleOne)))
  return {error:'Deze combinatie van twee rollen is niet toegestaan. Kies een andere tweede rol.'}
 const db=await createClient()
 const receipt=await withRequestDeadline(6000,signal=>db.rpc('upt_admin_set_personnel_roles_if_current' as never,{
  p_user:user,p_role_one:roleOne,p_role_two:roleTwo,p_confirm_head:confirmHead,p_expected_updated_at:revision,p_save_slot:Number(slot.data)
 } as never).retry(false).abortSignal(signal)).catch(()=>null)
 if(!receipt)return {error:null,reload:true,unconfirmed:true}
 const {data,error}=receipt
 if(error){
  if(error.code==='40001')return {error:null,reload:true}
  console.error('[personnel-role-save] database rejected role change',{code:error.code})
  return {error:error.code==='23514'?'Draag eerst de Hoofdadminrechten over.':
   error.code==='42501'?'Alleen de Hoofdadmin kan deze wijziging uitvoeren.':
   error.code==='23505'?'Deze leidinggevende functie is al toegewezen.':
   error.code==='22023'?'Deze rolcombinatie is niet toegestaan of vereist extra bevestiging.':
   'Rolwijziging niet uitgevoerd.'}
 }
 if(!confirmedPersonnelRolePair(data,roleOne,roleTwo))return {error:null,reload:true,unconfirmed:true}
 revalidatePath('/personnel')
 revalidatePath(ADMINISTRATION_PERSONNEL_PATH)
 revalidatePath('/crew')
 revalidatePath('/portals')
 revalidatePath('/portals/administration')
 revalidatePath('/admin')
 redirect(personnelActionReturn(origin,'roles_saved',user))
}
