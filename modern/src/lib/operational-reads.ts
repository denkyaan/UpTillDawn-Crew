import {confirmedProfileCompletion} from "../shared/profile-completion.ts"
import {supabase} from "./supabase"

// Data API requests carry the signed user's JWT. Supabase RLS determines row
// access, including the administrative and time-based operational windows.
// Avoid all-purpose select('*'), globally cached PII and unbounded data sets.
export type ShiftLabel={id:string;name:string|null}
export type Shift={id:string;event_id:string;workplace_id:string|null;role_name:string|null;scheduled_start:string;scheduled_end:string;status:string;response_status:string|null;shift_kind:string|null;confirmed_at:string|null;events?:ShiftLabel|null;workplaces?:ShiftLabel|null}
export type CheckIn={id:string;event_id:string;workplace_id:string|null;type:string|null;status:string;requested_at:string|null;decided_at:string|null}
export type WorkSession={id:string;event_id:string;shift_id:string|null;started_at:string|null;ended_at:string|null;status:string}
export type CheckOut={id:string;event_id:string;status:string;requested_at:string|null;decided_at:string|null}
export type Workplace={id:string;event_id:string;name:string;description:string|null;minimum_staff:number|null;target_staff:number|null;is_active:boolean}
export type InventoryItem={id:string;event_id:string|null;workplace_id:string|null;name:string;category:string|null;available_quantity:number;total_quantity:number;missing_quantity:number;damaged_quantity:number;is_active:boolean}
export type Incident={id:string;event_id:string;workplace_id:string|null;reporter_id:string|null;description:string|null;message:string|null;status:string;created_at:string;urgency:string|null}
export type Briefing={id:string;event_id:string;workplace_id:string|null;title:string;body:string;version:number;required:boolean;updated_at:string}
export type Acknowledgement={briefing_id:string;version:number;acknowledged_at:string}
export type Notification={id:string;title:string;body:string;kind:string;read_at:string|null;created_at:string;link:string|null}
export type FinancialDocument={id:string;kind:string;document_number:string|null;issue_date:string|null;due_date:string|null;currency:string;gross_amount:number;status:string;peppol_status:string|null;event_id:string|null}
export type FinancialPayment={id:string;document_id:string;amount:number;paid_on:string;created_at:string}
export type Profile={id:string;email:string|null;full_name:string|null;phone_number:string|null;home_address:string|null;date_of_birth:string|null;profile_photo_url:string|null;national_register_number:string|null;iban:string|null;app_profile_completed:boolean}
export type ResponsibleAssignment={id:string;event_id:string;workplace_id:string;user_id:string}
export type PromotionTask={id:string;task_id:string;event_id:string|null;title:string;description:string|null;status:string;confirmed_at:string|null}

function failed(error:unknown,code:string):void{if(error)throw new Error(code)}
function confirmedOperationalRows<T>(reply:{data:unknown;error:unknown;status:number},limit:number,code:string):T[]{
 if(reply.error!==null)throw new Error(code)
 if(reply.status===204&&reply.data===null)return []
 if(!Array.isArray(reply.data)||reply.data.length>limit)throw new Error(code)
 const ids=new Set<string>()
 for(const value of reply.data as unknown[]){
  if(!value||typeof value!=="object"||!("id" in value)||
    typeof value.id!=="string"||!value.id.trim()||ids.has(value.id))throw new Error(code)
  ids.add(value.id)
 }
 return reply.data as T[]
}
export async function ownShifts(uid:string,signal:AbortSignal,includeLabels=false):Promise<Shift[]>{
 const projection="id,event_id,workplace_id,role_name,scheduled_start,scheduled_end,status,response_status,shift_kind,confirmed_at"
 // Incident selection needs names, but the normal shift read must stay small.
 const receipt=await supabase().from("shifts").select(includeLabels?projection+",events(id,name),workplaces(id,name)":projection)
  .eq("user_id",uid).neq("status","cancelled").order("scheduled_start",{ascending:false}).limit(80).abortSignal(signal)
 return confirmedOperationalRows<Shift>(receipt,80,"shifts_unavailable")
}
export async function ownCheckIns(uid:string,signal:AbortSignal):Promise<CheckIn[]>{
 const receipt=await supabase().from("check_ins").select("id,event_id,workplace_id,type,status,requested_at,decided_at")
  .eq("user_id",uid).order("created_at",{ascending:false}).limit(80).abortSignal(signal)
 return confirmedOperationalRows<CheckIn>(receipt,80,"checkins_unavailable")
}
export async function ownCheckOuts(uid:string,signal:AbortSignal):Promise<CheckOut[]>{
 const receipt=await supabase().from("check_outs")
  .select("id,event_id,status,requested_at,decided_at")
  .eq("user_id",uid).order("requested_at",{ascending:false}).limit(80).abortSignal(signal)
 return confirmedOperationalRows<CheckOut>(receipt,80,"checkouts_unavailable")
}
export async function ownHours(uid:string,signal:AbortSignal):Promise<WorkSession[]>{
 const receipt=await supabase().from("work_sessions").select("id,event_id,shift_id,started_at,ended_at,status")
  .eq("user_id",uid).order("created_at",{ascending:false}).limit(80).abortSignal(signal)
 return confirmedOperationalRows<WorkSession>(receipt,80,"hours_unavailable")
}
export async function ownProfile(uid:string,signal:AbortSignal):Promise<Profile|null>{
 // Public profiles has SELECT revoked in BOTH QA and production. Only the
 // already-authorized, self-scoped RPC may read private profile attributes.
 // Combine the details and completion status without a redundant third read.
 const db=supabase()
 const [{data:details,error:detailsError},{data:completion,error:completionError}]=await Promise.all([
  db.rpc("upt_own_profile_details").abortSignal(signal),
  db.rpc("upt_current_profile_completion").abortSignal(signal),
 ])
 if(detailsError||completionError)throw new Error("profile_unavailable")
 const state=confirmedProfileCompletion(completion)
 if(!Array.isArray(details)||details.length!==1||details[0]?.id!==uid||!state)
  throw new Error("profile_identity_unavailable")
 return {...details[0],app_profile_completed:state.completed} as Profile
}
export async function ownNotifications(uid:string,signal:AbortSignal):Promise<Notification[]>{
 const receipt=await supabase().from("crew_notifications").select("id,title,body,kind,read_at,created_at,link")
  .eq("user_id",uid).neq("kind","error_report").order("created_at",{ascending:false}).limit(70).abortSignal(signal)
 return confirmedOperationalRows<Notification>(receipt,70,"notifications_unavailable")
}
export async function allowedWorkplaces(signal:AbortSignal):Promise<Workplace[]>{
 const receipt=await supabase().from("workplaces").select("id,event_id,name,description,minimum_staff,target_staff,is_active")
  .eq("is_active",true).order("sort_order").limit(100).abortSignal(signal)
 return confirmedOperationalRows<Workplace>(receipt,100,"workplaces_unavailable")
}
export async function allowedInventory(signal:AbortSignal):Promise<InventoryItem[]>{
 const receipt=await supabase().from("inventory_items").select("id,event_id,workplace_id,name,category,available_quantity,total_quantity,missing_quantity,damaged_quantity,is_active")
  .eq("is_active",true).order("name").limit(100).abortSignal(signal)
 return confirmedOperationalRows<InventoryItem>(receipt,100,"inventory_unavailable")
}
export async function ownIncidents(uid:string,signal:AbortSignal):Promise<Incident[]>{
 const receipt=await supabase().from("incidents").select("id,event_id,workplace_id,reporter_id,description,message,status,created_at,urgency")
  .eq("reporter_id",uid).order("created_at",{ascending:false}).limit(60).abortSignal(signal)
 return confirmedOperationalRows<Incident>(receipt,60,"incidents_unavailable")
}
export async function allowedBriefings(signal:AbortSignal):Promise<Briefing[]>{
 const {data,error}=await supabase().from("briefings").select("id,event_id,workplace_id,title,body,version,required,updated_at")
  .order("updated_at",{ascending:false}).limit(80).abortSignal(signal)
 failed(error,"briefings_unavailable")
 return (data||[]) as Briefing[]
}
export async function ownAcknowledgements(uid:string,signal:AbortSignal):Promise<Acknowledgement[]>{
 const {data,error}=await supabase().from("briefing_acknowledgements").select("briefing_id,version,acknowledged_at")
  .eq("user_id",uid).limit(100).abortSignal(signal)
 failed(error,"briefing_state_unavailable")
 return (data||[]) as Acknowledgement[]
}
function confirmedResponsibleRows<T>(data:unknown,error:unknown,scope:"user_id"|"event_id",expected:string,code:string):T[]{
 if(error!==null||!Array.isArray(data))throw new Error(code)
 const ids=new Set<string>()
 for(const row of data){
  if(!row||typeof row!=="object"||Array.isArray(row)||typeof row.id!=="string"||
   !row.id||row[scope]!==expected||ids.has(row.id))throw new Error(code)
  ids.add(row.id)
 }
 return data as T[]
}
export async function responsibleAssignments(uid:string,signal:AbortSignal):Promise<ResponsibleAssignment[]>{
 const {data,error}=await supabase().from("responsible_assignments").select("id,event_id,workplace_id,user_id")
  .eq("user_id",uid).limit(90).abortSignal(signal)
 const code="responsible_assignments_unavailable"
 const rows=confirmedResponsibleRows<ResponsibleAssignment>(data,error,"user_id",uid,code)
 const pairs=new Map<string,Set<string>>()
 for(const row of rows){
  if(typeof row.event_id!=="string"||!row.event_id.trim()||
     typeof row.workplace_id!=="string"||!row.workplace_id.trim())throw new Error(code)
  const workplaces=pairs.get(row.event_id)??new Set<string>()
  if(workplaces.has(row.workplace_id))throw new Error(code)
  workplaces.add(row.workplace_id)
  pairs.set(row.event_id,workplaces)
 }
 return rows
}
export async function responsibleShifts(eventId:string,signal:AbortSignal):Promise<Shift[]>{
 // Event ID is selected from the verified responsibility assignments; RLS
 // independently enforces responsible/admin scope.
 const {data,error}=await supabase().from("shifts").select("id,event_id,workplace_id,role_name,scheduled_start,scheduled_end,status,response_status,shift_kind,confirmed_at")
  .eq("event_id",eventId).order("scheduled_start").limit(100).abortSignal(signal)
 return confirmedResponsibleRows<Shift>(data,error,"event_id",eventId,"responsible_shifts_unavailable")
}
export async function administrationDocuments(signal:AbortSignal):Promise<FinancialDocument[]>{
 const receipt=await supabase().from("admin_financial_documents").select("id,kind,document_number,issue_date,due_date,currency,gross_amount,status,peppol_status,event_id")
  .order("created_at",{ascending:false}).limit(100).abortSignal(signal)
 return confirmedOperationalRows<FinancialDocument>(receipt,100,"financial_documents_unavailable")
}
export async function administrationPayments(signal:AbortSignal):Promise<FinancialPayment[]>{
 const receipt=await supabase().from("admin_financial_payments").select("id,document_id,amount,paid_on,created_at")
  .order("created_at",{ascending:false}).limit(100).abortSignal(signal)
 return confirmedOperationalRows<FinancialPayment>(receipt,100,"financial_payments_unavailable")
}
export async function promotionTasks(uid:string,signal:AbortSignal):Promise<PromotionTask[]>{
 // Current user's assignment IDs are the only task actions exposed in this
 // portal. Never enumerate every promotion task or expose other users' work.
 const {data,error}=await supabase().from("task_assignments")
  .select("id,status,confirmed_at,tasks!inner(id,event_id,title,description,promotion_only)")
  .eq("user_id",uid).eq("tasks.promotion_only",true).order("created_at",{ascending:false})
  .limit(80).abortSignal(signal)
 failed(error,"promotion_assignments_unavailable")
 const rows=(data||[]) as unknown as {
  id:string;status:string;confirmed_at:string|null;
  tasks:{id:string;event_id:string|null;title:string;description:string|null}|null
 }[]
 if(rows.some(row=>!row.tasks))throw new Error("promotion_assignments_incomplete")
 return rows.map(row=>({
  id:row.id,task_id:row.tasks!.id,
  event_id:row.tasks!.event_id,title:row.tasks!.title,
  description:row.tasks!.description,status:row.status,
  confirmed_at:row.confirmed_at,
 }))
}
