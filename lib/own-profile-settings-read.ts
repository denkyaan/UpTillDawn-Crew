import type {createClient} from './supabase/crew-server'
import {withRequestDeadline} from './request-deadline.ts'

type ProfileClient=Pick<Awaited<ReturnType<typeof createClient>>,'rpc'|'storage'>
const readBudget=3_400
const photoBudget=1_000

/** Settings stay usable when a profile-only read fails. Never edit from unconfirmed data. */
export async function readOwnProfileSettings(
 db:ProfileClient,uid:string,isAdminProfile:boolean,showOwnerCard=false,
 budget=readBudget,previewBudget=photoBudget,
){
 function bounded<T>(read:(signal:AbortSignal)=>PromiseLike<T>){return withRequestDeadline(budget,read).catch(()=>null)}
 const profileRead=bounded(signal=>db.rpc('upt_own_profile_details').retry(false).abortSignal(signal))
 const confirmedProfile=profileRead.then(reply=>{
  const row=Array.isArray(reply?.data)&&reply.data.length===1&&!reply.error?reply.data[0]:null
  return row?.id===uid?row:null
 })
 const [profile,preference,options,owner,photoUrl]=await Promise.all([
  confirmedProfile,
  !isAdminProfile?bounded(signal=>db.rpc('upt_own_workplace_preference').retry(false).abortSignal(signal)):null,
  !isAdminProfile?bounded(signal=>db.rpc('upt_profile_workplace_options').retry(false).abortSignal(signal)):null,
  showOwnerCard?bounded(signal=>db.rpc('upt_current_is_owner').retry(false).abortSignal(signal)):null,
  confirmedProfile.then(async row=>{
   if(!row?.profile_photo_url)return null
   const response=await withRequestDeadline(previewBudget,()=>db.storage.from('profile-photos').createSignedUrl(row.profile_photo_url,300)).catch(()=>null)
   return response&&!response.error?response.data?.signedUrl||null:null
  }),
 ])
 const workplaceOptions=Array.isArray(options?.data)?options.data:[]
 const preferredWorkplaceId=preference?.data??null
 const workplaceReadFailed=!isAdminProfile&&(
  !preference||!!preference.error||!!options?.error||!Array.isArray(options?.data)||
  new Set(workplaceOptions.map(option=>option?.id)).size!==workplaceOptions.length||
  workplaceOptions.some(option=>!option||typeof option.id!=='string'||!option.id||typeof option.name!=='string'||!option.name.trim())||
  (preferredWorkplaceId!==null&&typeof preferredWorkplaceId!=='string')
 )
 return {profile,workplaceReadFailed,photoUrl,preferredWorkplaceId,workplaceOptions,isOwner:!owner?.error&&owner?.data===true}
}
