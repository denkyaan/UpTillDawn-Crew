import type {createClient} from './supabase/crew-server'
import {withRequestDeadline} from './request-deadline.ts'

type ProfileClient=Pick<Awaited<ReturnType<typeof createClient>>,'rpc'|'storage'>
const readBudget=3_400
const photoBudget=1_000
const profileTextFields=['email','full_name','home_address','phone_number','date_of_birth','national_register_number','iban','profile_photo_url'] as const

/** Settings stay usable when a profile-only read fails. Never edit from unconfirmed data. */
export async function readOwnProfileSettings(
 db:ProfileClient,uid:string,isAdminProfile:boolean,showOwnerCard=false,
 budget=readBudget,previewBudget=photoBudget,
){
 function bounded<T>(read:(signal:AbortSignal)=>PromiseLike<T>){return withRequestDeadline(budget,read).catch(()=>null)}
 const profileRead=bounded(signal=>db.rpc('upt_own_profile_details').retry(false).abortSignal(signal))
 const confirmedProfile=profileRead.then(reply=>{
  const row=reply?.error===null&&Array.isArray(reply.data)&&reply.data.length===1?reply.data[0]:null
  // Existing blank (null) values remain editable; absent fields would instead
  // turn a partial receipt into empty form values on the next save.
  return row?.id===uid&&profileTextFields.every(field=>row[field]===null||typeof row[field]==='string')?row:null
 })
 const [profile,preference,options,owner,photoUrl]=await Promise.all([
  confirmedProfile,
  !isAdminProfile?bounded(signal=>db.rpc('upt_own_workplace_preference').retry(false).abortSignal(signal)):null,
  !isAdminProfile?bounded(signal=>db.rpc('upt_profile_workplace_options').retry(false).abortSignal(signal)):null,
  showOwnerCard?bounded(signal=>db.rpc('upt_current_is_owner').retry(false).abortSignal(signal)):null,
  confirmedProfile.then(async row=>{
   if(!row?.profile_photo_url)return null
   const response=await withRequestDeadline(previewBudget,()=>db.storage.from('profile-photos').createSignedUrl(row.profile_photo_url,300)).catch(()=>null)
   const signed=response?.error===null?response.data?.signedUrl:null
   return typeof signed==='string'&&signed.trim()?signed:null
  }),
 ])
 const workplaceOptions=Array.isArray(options?.data)?options.data:[]
 const preferredWorkplaceId=preference?.data===null||typeof preference?.data==='string'?preference.data:null
 const workplaceReadFailed=!isAdminProfile&&(
  preference?.error!==null||options?.error!==null||!Array.isArray(options.data)||
  new Set(workplaceOptions.map(option=>option?.id)).size!==workplaceOptions.length||
  workplaceOptions.some(option=>!option||typeof option.id!=='string'||!option.id.trim()||typeof option.name!=='string'||!option.name.trim())||
  (preference.data!==null&&(typeof preference.data!=='string'||!preference.data.trim()))
 )
 return {profile,workplaceReadFailed,photoUrl,preferredWorkplaceId,workplaceOptions,isOwner:owner?.error===null&&owner.data===true}
}
