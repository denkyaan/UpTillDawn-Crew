/**
 * RLS-preserving, bounded Supabase Storage requests for directory photos.
 * A single createSignedUrls request replaces N per-person createSignedUrl calls.
 * No public bucket fallback, no cached token reuse, no cross-directory signing.
 */
export type DirectoryPhotoMember={id:string;profile_photo_url?:string|null}
export type SignedPhotoRow={path:string|null;signedUrl:string|null;error:string|null}
export type SignedPhotoBatch={data:SignedPhotoRow[]|null;error:unknown}
export type BatchSigner=(paths:string[],expiresIn:number)=>Promise<SignedPhotoBatch>

export async function signedDirectoryPhotoUrls(
 members:readonly DirectoryPhotoMember[],
 signMany:BatchSigner,
 stop?:AbortSignal,
 expiresIn=3600,
):Promise<Record<string,string>>{
 const idsByPath=new Map<string,string[]>()
 for(const member of members){
  const path=member.profile_photo_url
  if(!path)continue
  const ids=idsByPath.get(path)
  if(ids)ids.push(member.id)
  else idsByPath.set(path,[member.id])
 }
 const signedByUser:Record<string,string>={}
 const paths=[...idsByPath.keys()]
 // Bound batch size to avoid large response bodies, while keeping every
 // authorized directory member eligible for the same private photo.
 for(let i=0;i<paths.length;i+=100){
  if(stop?.aborted)break
  let batch:SignedPhotoBatch|undefined
  try{
   if(!stop)batch=await signMany(paths.slice(i,i+100),expiresIn)
   else{
    const request=signMany(paths.slice(i,i+100),expiresIn)
    // Storage's batch API does not expose a caller signal. Stop waiting for
    // this optional batch and do not start a later one after the deadline.
    let abort=()=>{}
    const deadline=new Promise<undefined>(resolve=>{
     abort=()=>resolve(undefined)
     stop.addEventListener('abort',abort,{once:true})
     if(stop.aborted)abort()
    })
    try{batch=await Promise.race([request,deadline])}
    finally{stop.removeEventListener('abort',abort)}
   }
  }catch{continue}
  if(!batch)break
  if(batch.error||!batch.data)continue
  for(const row of batch.data){
   if(row.error||!row.path||!row.signedUrl)continue
   for(const id of idsByPath.get(row.path)||[])signedByUser[id]=row.signedUrl
  }
 }
 return signedByUser
}
