import {withRequestDeadline} from './request-deadline.ts'

export const ERROR_REPORT_READ_UNAVAILABLE='Foutrapport is tijdelijk niet controleerbaar. Probeer opnieuw.'

/** A cancelled or failed read never proves that a previously stored report is missing. */
export async function confirmedErrorReportRead<T>(
 read:(signal:AbortSignal)=>PromiseLike<{data:T;error:unknown}>, parent?:AbortSignal,
):Promise<{data:T}|null>{
 try{
  const result=await withRequestDeadline(3500,read,parent)
  return result&&!result.error&&result.data!==undefined?{data:result.data}:null
 }catch{return null}
}
