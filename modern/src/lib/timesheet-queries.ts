import {supabase} from "./supabase"

export type Timesheet={
 id:string;event_id:string;user_id:string;status:string;
 submitted_at:string|null;reviewed_at:string|null;
 rejection_reason:string|null;locked_at:string|null;created_at:string
}
const columns="id,event_id,user_id,status,submitted_at,reviewed_at,rejection_reason,locked_at,created_at"
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const statuses=new Set(["open","submitted","approved","rejected","locked"])
const isUuid=(value:unknown):value is string=>typeof value==="string"&&uuid.test(value)
function exactTimesheetRows(data:unknown,ownId?:string):data is Timesheet[]{
 if(!Array.isArray(data))return false
 const seen=new Set<string>()
 return data.every(row=>{
  if(!row||!isUuid(row.id)||!isUuid(row.event_id)||!isUuid(row.user_id)||
   (ownId!==undefined&&row.user_id!==ownId)||!statuses.has(row.status)||typeof row.created_at!=="string"||
   ![row.submitted_at,row.reviewed_at,row.rejection_reason,row.locked_at].every(x=>x===null||typeof x==="string")||
   seen.has(row.id))return false
  seen.add(row.id)
  return true
 })
}
export async function loadOwnTimesheets(uid:string,signal:AbortSignal):Promise<Timesheet[]>{
 const {data,error}=await supabase().from("timesheets").select(columns)
  .eq("user_id",uid).order("created_at",{ascending:false}).limit(80).abortSignal(signal)
 if(error||!exactTimesheetRows(data,uid))throw new Error("timesheet_read_denied")
 return data
}
export async function loadReviewerTimesheets(signal:AbortSignal):Promise<Timesheet[]>{
 // Server RLS + upt_review_timesheet RPC independently check reviewer scope,
 // team assignment, timesheet state and prohibit approving your own hours.
 const {data,error}=await supabase().from("timesheets").select(columns)
  .order("created_at",{ascending:false}).limit(80).abortSignal(signal)
 if(error||!exactTimesheetRows(data))throw new Error("timesheet_review_read_denied")
 return data
}
