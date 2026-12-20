import {withRequestDeadline} from '../request-deadline.ts'

export const financeDraftAttemptField='finance_draft_attempt'
const attemptId=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export const validFinanceDraftAttempt=(value:unknown):value is string=>typeof value==='string'&&attemptId.test(value)
export type FinanceDraftAttemptResult='saved'|'rejected'|'unconfirmed'
type RecordValue=string|number|null
type WriteResult={data?:unknown;error?:unknown}

/** A response can be lost after the database commits. Only this actor's
 * original, exactly matching draft confirms a previous attempt. */
export async function confirmFinanceDraftAttempt(
 expected:Record<string,RecordValue>&{id:string},
 actorId:string,
 insert:(signal:AbortSignal)=>PromiseLike<WriteResult>,
 read:(signal:AbortSignal)=>PromiseLike<WriteResult>,
 parent?:AbortSignal,
):Promise<FinanceDraftAttemptResult>{
 try{
  const result=await withRequestDeadline(7000,insert,parent)
  if(result?.error===null&&Array.isArray(result.data)&&result.data.length===1&&result.data[0]?.id===expected.id)return 'saved'
  const code=(result?.error as {code?:unknown}|null)?.code
  if(code==='23502'||code==='23503'||code==='23514'||code==='42501'||code==='22P02')return 'rejected'
 }catch{/* The transaction may have committed; check the same identifier. */}
 try{
  const result=await withRequestDeadline(3500,read,parent)
  const row=result?.data as Record<string,unknown>|null
  if(result?.error!==null||!row||Array.isArray(row)||row.created_by!==actorId)return 'unconfirmed'
  return Object.entries(expected).every(([key,value])=>row[key]===value)?'saved':'unconfirmed'
 }catch{return 'unconfirmed'}
}
