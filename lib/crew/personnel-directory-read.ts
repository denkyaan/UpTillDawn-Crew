import {withRequestDeadline} from '../request-deadline.ts'
import {signedDirectoryPhotoUrls,type BatchSigner,type DirectoryPhotoMember} from './signed-directory-photo-urls.ts'

type Read<T>=(signal:AbortSignal)=>PromiseLike<{data:T|null;error:unknown}>
export async function readPersonnelDirectory<T>(load:Read<T>){
 try{
  return await withRequestDeadline(6500,load)
 }catch{return {data:null,error:true}}
}

export async function loadPersonnelDirectoryPhotos(members:readonly DirectoryPhotoMember[],sign:BatchSigner){
 try{
  return await withRequestDeadline(1200,signal=>signedDirectoryPhotoUrls(members,sign,signal,300))
 }catch{return {} as Record<string,string>}
}
