import {readBoundedFormData} from '../bounded-form-data.ts'
import {withRequestDeadline} from '../request-deadline.ts'

/** Allow a bounded multipart upload before mapping lookup or database work. */
export async function readProviderCsvUpload(request:Request){
 try{
  return {form:await withRequestDeadline(12_000,signal=>readBoundedFormData(request,1_100_000,false,signal),request.signal)} as const
 }catch(error){
  if(request.signal.aborted||(error instanceof DOMException&&error.name==='TimeoutError'))
   return {status:408,error:'upload_interrupted'} as const
  if(error instanceof Error&&error.message==='too_large')return {status:413,error:'file_too_large'} as const
  return {status:400,error:'invalid_file'} as const
 }
}
