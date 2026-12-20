import {readBoundedFormData} from '../bounded-form-data.ts'
import {withRequestDeadline} from '../request-deadline.ts'

export async function readTicketImportForm(request:Request){
 try{
  return {ok:true as const,form:await withRequestDeadline(12_000,
   signal=>readBoundedFormData(request,2_100_000,false,signal),request.signal)}
 }catch(error){
  if(error instanceof Error&&error.message==='too_large')return {ok:false as const,error:'file_too_large',status:413}
  if(request.signal.aborted||error instanceof Error&&error.name==='TimeoutError')
   return {ok:false as const,error:'import_interrupted',status:503}
  return {ok:false as const,error:'invalid_file',status:400}
 }
}

/** Keep invoice CSV reads bounded independently of their smaller upload limit. */
export async function readInvoiceImportForm(request:Request){
 try{
  return {ok:true as const,form:await withRequestDeadline(10_000,
   signal=>readBoundedFormData(request,115_000,false,signal),request.signal)}
 }catch(error){
  if(request.signal.aborted||error instanceof Error&&error.name==='TimeoutError')
   return {ok:false as const,error:'import_interrupted',status:503}
  return {ok:false as const,error:'invalid_or_too_large_upload',status:413}
 }
}
