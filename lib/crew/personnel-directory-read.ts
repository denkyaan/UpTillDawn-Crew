import {withRequestDeadline} from '../request-deadline.ts'
import {readCompleteRowPages} from '../complete-row-pages.ts'
import {signedDirectoryPhotoUrls,type BatchSigner,type DirectoryPhotoMember} from './signed-directory-photo-urls.ts'

type Read<T>=(signal:AbortSignal)=>PromiseLike<{data:T|null;error:unknown}>
export async function readPersonnelDirectory<T>(load:Read<T>){
 try{
  return await withRequestDeadline(6500,load)
 }catch{return {data:null,error:true}}
}

export function readPersonnelDirectoryPages<Row extends {id:string;user_id:string}>(
 load:(from:number,to:number,signal:AbortSignal)=>PromiseLike<{data:Row[]|null;error:unknown;count:number|null}>,
){
 return readPersonnelDirectory(async signal=>({
  data:await readCompleteRowPages((from,to)=>load(from,to,signal),row=>
   typeof row?.user_id==='string'&&row.user_id?row.id:null,'personnel_directory_pages_unavailable',signal),
  error:null,
 }))
}

export async function loadPersonnelDirectoryPhotos(members:readonly DirectoryPhotoMember[],sign:BatchSigner){
 try{
  return await withRequestDeadline(1200,signal=>signedDirectoryPhotoUrls(members,sign,signal,300))
 }catch{return {} as Record<string,string>}
}
