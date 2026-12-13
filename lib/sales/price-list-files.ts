import {browserTimeoutSignal} from '../browser-timeout-signal.ts'
import type {SupabaseClient} from '@supabase/supabase-js'
import type {Database} from '@/types/crew-database'
import {signedWorkMedia} from '../crew/signed-work-media.ts'

type File={id:string;workplaceId:string;name:string;url:string|null}
export type PriceListFiles={complete:boolean;files:File[]}
export const unavailablePriceListFiles:PriceListFiles={complete:false,files:[]}
const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const maxDocuments=1000

/** Only the signed caller's existing RLS visibility, on the selected event and desks. */
export async function readPriceListFiles(db:SupabaseClient<Database>,eventId:string,workplaceIds:string[]):Promise<PriceListFiles>{
 if(!idPattern.test(eventId)||!workplaceIds.length||!workplaceIds.every(id=>idPattern.test(id)))return unavailablePriceListFiles
 const desks=new Set(workplaceIds)
 try{
  const {data,error,count}=await db.from('event_documents')
   .select('id,event_id,workplace_id,kind,is_active,title,file_name,storage_path',{count:'exact'})
   .eq('event_id',eventId).eq('kind','technical').eq('is_active',true).like('title','Prijslijst ·%')
   .in('workplace_id',[...desks]).order('created_at',{ascending:false}).order('id').limit(maxDocuments)
   .abortSignal(browserTimeoutSignal(6000))
  if(error||!Array.isArray(data)||data.length>maxDocuments)return unavailablePriceListFiles
  const seen=new Set<string>()
  const rows:Array<Omit<File,'url'>&{path:string}>=[]
  for(const row of data){
   if(!row||typeof row.id!=='string'||!idPattern.test(row.id)||seen.has(row.id)||row.event_id!==eventId||
     typeof row.workplace_id!=='string'||!desks.has(row.workplace_id)||row.kind!=='technical'||row.is_active!==true||
     typeof row.title!=='string'||!row.title.startsWith('Prijslijst ·')||
     typeof row.file_name!=='string'||!row.file_name.trim()||
     typeof row.storage_path!=='string'||!row.storage_path.trim())return unavailablePriceListFiles
   seen.add(row.id)
   rows.push({id:row.id,workplaceId:row.workplace_id,name:row.file_name,path:row.storage_path})
  }
  const urls=await signedWorkMedia(rows.map(row=>row.path),(paths,seconds)=>db.storage.from('work-media').createSignedUrls(paths,seconds))
  return {complete:count===rows.length,files:rows.map(({path,...file})=>({...file,url:urls.get(path)??null}))}
 }catch{return unavailablePriceListFiles}
}
