import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {supabase} from "./supabase"
import {verifyOwnSession,MIGRATION_WRITES_ENABLED} from "./operational-writes"
import {validateProfileInput,validPhotoSignature,type ProfileInput} from "../shared/profile-validation"

export type WorkplaceOption={id:string;name:string}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function workplaceOption(row:unknown):WorkplaceOption|null{
 if(!row||typeof row!=="object"||!("id" in row)||!("name" in row)||
    typeof row.id!=="string"||!UUID.test(row.id)||typeof row.name!=="string")return null
 const name=row.name.trim()
 return name?{id:row.id.toLowerCase(),name}:null
}
export async function ownWorkplacePreferences(signal:AbortSignal):Promise<{preferred:string|null;options:WorkplaceOption[]}>{
 // Access to options and the existing choice is enforced by the server.
 // Only load after opening the profile editor (never on every navigation).
 const db=supabase()
 const [{data:pref,error:prefError},{data:options,error:optionError}]=await withRequestDeadline(5000,readSignal=>Promise.all([
  db.rpc("upt_own_workplace_preference").retry(false).abortSignal(readSignal),
  db.rpc("upt_profile_workplace_options").retry(false).abortSignal(readSignal),
 ]),signal)
 if(prefError!==null||optionError!==null||!Array.isArray(options)||
    (pref!==null&&(typeof pref!=="string"||!UUID.test(pref))))throw new Error("workplace_preference_unavailable")
 const filtered:WorkplaceOption[]=[]
 const seen=new Set<string>()
 for(const row of options.slice(0,200)){
  const option=workplaceOption(row)
  if(!option||seen.has(option.id))continue
  seen.add(option.id)
  filtered.push(option)
 }
 const preferredId=typeof pref==="string"?pref.toLowerCase():null
 if(preferredId&&!seen.has(preferredId)){
  // The options response is ordered for display, not by the user's current choice.
  // Reserve one display slot for a confirmed saved choice beyond the first 200.
  for(let i=200;i<options.length;i++){
   const option=workplaceOption(options[i])
   if(option?.id!==preferredId)continue
   if(filtered.length===200)filtered.pop()
   filtered.push(option)
   seen.add(preferredId)
   break
  }
 }
 if(options.length>0&&filtered.length===0)throw new Error("workplace_preference_unavailable")
 const preferred=preferredId&&seen.has(preferredId)?preferredId:null
 return {preferred,options:filtered}
}
export async function signedOwnPhoto(path:string):Promise<string|null>{
 if(!path)return null
 const {data,error}=await withRequestDeadline(5000,()=>supabase().storage.from("profile-photos").createSignedUrl(path,180))
 const url=data?.signedUrl
 if(error!==null||typeof url!=="string"||!/^https?:\/\//i.test(url))return null
 try{return new URL(url).hostname?url:null}catch{return null}
}
export type SaveOwnProfileInput=Omit<ProfileInput,"hasPhoto">&{preferredOptions:readonly WorkplaceOption[]}
export async function saveOwnProfile(uid:string,input:SaveOwnProfileInput,photo:File|null,hasExistingPhoto:boolean){
 if(!MIGRATION_WRITES_ENABLED)throw new Error("migration_writes_not_enabled")
 if(photo){
  if(photo.size===0||photo.size>5*1024*1024)throw new Error("photo_too_large")
  if(!["image/jpeg","image/png","image/webp"].includes(photo.type))throw new Error("invalid_photo_type")
  const bytes=new Uint8Array(await withRequestDeadline(4000,()=>photo.slice(0,24).arrayBuffer()))
  if(!validPhotoSignature(photo.type,bytes))throw new Error("invalid_photo_signature")
 }
 const clean=validateProfileInput({...input,hasPhoto:hasExistingPhoto||Boolean(photo)})
 if(!input.isAdmin&&!input.preferredOptions.some(x=>x.id===clean.preferredWorkplace))
  throw new Error("invalid_workplace_preference")
 const ownId=await verifyOwnSession()
 if(ownId!==uid)throw new Error("profile_identity_changed")
 const db=supabase()
 let uploadedPath:string|null=null
 let profileCommitted=false
 let profileRpcStarted=false
 try{
  if(photo){
   const extension=photo.type==="image/png"?"png":photo.type==="image/webp"?"webp":"jpg"
   uploadedPath=uid+"/"+crypto.randomUUID()+"."+extension
   const target=uploadedPath
   const bucket=db.storage.from("profile-photos")
   const uploading=bucket.upload(target,photo,{contentType:photo.type,upsert:false})
   let outcome:Awaited<typeof uploading>
   try{
    outcome=await withRequestDeadline(12_000,()=>uploading)
   }catch{
    // Storage uploads don't accept AbortSignal in this SDK. Release the
    // form now and clean the unique unreferenced path if the upload settles.
    uploadedPath=null
    const discard=()=>withRequestDeadline(3000,()=>bucket.remove([target])).catch(()=>{})
    void uploading.then(discard,discard)
    throw new Error("photo_upload_failed")
   }
   if(outcome.error!==null||outcome.data?.path!==target||outcome.data.fullPath!=="profile-photos/"+target||
      typeof outcome.data.id!=="string"||!outcome.data.id.trim())throw new Error("photo_upload_failed")
  }
  profileRpcStarted=true
  const {data:profileReceipt,error}=await withRequestDeadline(7000,signal=>db.rpc("upt_update_own_profile",{
   p_full_name:clean.fullName,
   p_phone_number:clean.phone,
   p_date_of_birth:clean.dateOfBirth,
   p_home_address:input.isAdmin?undefined:clean.address,
   p_national_register_number:input.isAdmin?undefined:clean.nationalRegister,
   p_iban:input.isAdmin?undefined:clean.iban,
   // Passing NULL preserves the existing path in the audited server RPC.
   p_profile_photo_path:uploadedPath||undefined
  }).retry(false).abortSignal(signal))
  if(error!==null||profileReceipt!==null)throw new Error("profile_update_rejected")
  profileCommitted=true
  if(!input.isAdmin){
   const {data:preferenceReceipt,error:preferenceError}=await withRequestDeadline(5000,signal=>db.rpc("upt_set_own_workplace_preference",{
    p_workplace:clean.preferredWorkplace
   }).retry(false).abortSignal(signal))
   if(preferenceError!==null||preferenceReceipt!==null)throw new Error("profile_preference_rejected")
  }
  const {data:completion,error:completionError}=await withRequestDeadline(5000,signal=>
   db.rpc("upt_current_profile_completion").retry(false).abortSignal(signal))
  const state=Array.isArray(completion)&&completion.length===1?completion[0]:null
  if(completionError!==null||!state||typeof state.required!=="boolean"||typeof state.completed!=="boolean"||(!state.required&&!state.completed))
   throw new Error("profile_completion_unavailable")
  if(state.required&&!state.completed){
   const {data:ok,error:markError}=await withRequestDeadline(5000,signal=>
    db.rpc("upt_mark_own_profile_complete").retry(false).abortSignal(signal))
   if(markError!==null||ok!==true)throw new Error("profile_completion_rejected")
  }
  // Never remove the previous photo in the migration candidate: other user
  // records may still reference it and cleanup is not part of this transaction.
 }catch(error){
  // A transport failure during the update RPC is ambiguous: the server
  // may have committed the new profile/photo before the network broke. Never
  // delete a photo once a profile RPC was ATTEMPTED, even if it reports an error.
  if(uploadedPath&&!profileRpcStarted){
   const target=uploadedPath
   await withRequestDeadline(3000,()=>db.storage.from("profile-photos").remove([target])).catch(()=>{})
  }
  if(profileCommitted)throw new Error("profile_partially_saved")
  if(profileRpcStarted)throw new Error("profile_write_uncertain")
  throw error
 }
}
