import {withRequestDeadline} from '../request-deadline.ts'

type Result={data:unknown;error:unknown}
type Attachment={
 document_id:string;storage_path:string;original_name:string;mime_type:string
 size_bytes:number;uploaded_by:string;sha256:string
}
type Query={
 eq(name:string,value:string):Query
 retry(enabled:boolean):Query
 abortSignal(signal:AbortSignal):Query
 maybeSingle():PromiseLike<Result>
}
export type FinancialAttachmentDb={from(relation:'admin_financial_attachments'):{select(columns:string):Query}}
const fields=['document_id','storage_path','original_name','mime_type','size_bytes','uploaded_by','sha256'] as const
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

/** An uncertain response is not a storage rollback. Verify exact metadata
 * with the same signed scope before telling the user the file is attached. */
export async function confirmFinancialAttachment(
 db:FinancialAttachmentDb,attachment:Attachment,insert:()=>PromiseLike<{error:unknown}>,
):Promise<'saved'|'duplicate'|'unconfirmed'>{
 try{
  const result=await withRequestDeadline(8000,insert)
  if(result?.error===null)return 'saved'
  // Only the explicit database uniqueness rejection permits deleting the
  // new object. Its upload used a fresh random path and upsert was disabled.
  if(result?.error&&typeof result.error==='object'&&'code' in result.error&&result.error.code==='23505')return 'duplicate'
 }catch{/* The metadata statement may have committed. */}
 try{
  const result=await withRequestDeadline(6000,signal=>db.from('admin_financial_attachments')
   .select('id,'+fields.join(','))
   .eq('document_id',attachment.document_id).eq('sha256',attachment.sha256)
   .eq('storage_path',attachment.storage_path).eq('uploaded_by',attachment.uploaded_by)
   .retry(false).abortSignal(signal).maybeSingle())
  const row=typeof result.data==='object'&&result.data!==null?result.data as Partial<Attachment>&{id?:unknown}:null
  if(result.error===null&&row&&typeof row.id==='string'&&uuid.test(row.id)&&
   fields.every(field=>row[field]===attachment[field]))return 'saved'
 }catch{/* Keep the object intact rather than claiming success or deleting it. */}
 return 'unconfirmed'
}
