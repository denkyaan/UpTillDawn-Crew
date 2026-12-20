import {bookingNoteHistoryLimit,confirmedBookingNoteHistory} from "@/lib/administration/booking-note-history"
import {isBookingNotesStatus} from "@/lib/administration/booking-notes-status"
import {readBookingNotesPayload} from "@/lib/administration/booking-notes-payload"
import {bookingNoteChoicesPageSize,readBookingNoteChoiceRows} from "@/lib/administration/booking-note-choices"
import {z} from "zod"
import {withRequestDeadline} from "@/lib/request-deadline"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {canOpenPortal,type PortalAssignment} from "@/lib/portal-access"
export const runtime="nodejs"
const schema=z.object({
 bookingId:z.string().uuid(),
 expectedNotes:z.string().max(5000).nullable(),
 notes:z.string().trim().max(5000),
 confirmed:z.literal(true)
}).strict()
export async function GET(request:Request){
 const user=await getCurrentUser()
 if(!user)return Response.json({error:"Unauthorized"},{status:401})
 if((!user.approved||user.account_blocked)&&!user.isOwner)return Response.json({error:"Forbidden"},{status:403})
 const bookingId=new URL(request.url).searchParams.get("bookingId")
 if(bookingId&&!z.string().uuid().safeParse(bookingId).success)return Response.json({error:"Invalid booking"},{status:400})
 const db=await createClient()
 if(!user.isAdmin&&!user.isOwner){
  const {data,error}=await db.rpc("upt_my_portal_assignments")
  if(error||!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))return Response.json({error:"Forbidden"},{status:403})
 }
 if(!bookingId){
  const params=new URL(request.url).searchParams
  const search=(params.get("search")??"").trim()
  const page=Number(params.get("page")??"0")
  if(search.length>80||!Number.isSafeInteger(page)||page<0||page>1000)return Response.json({error:"Invalid search"},{status:400})
  const term=search.replace(/[%,_*\\]/g,"").trim()
  if(search&&!term)return Response.json({error:"Invalid search"},{status:400})
  const pageSize=bookingNoteChoicesPageSize
  let query=db.from("admin_artist_bookings").select("id,artist_name,status").neq("status","cancelled")
  if(term)query=query.ilike("artist_name",`%${term}%`)
  const result=await withRequestDeadline(6000,signal=>query.order("artist_name",{ascending:true})
   .order("id",{ascending:true}).range(page*pageSize,(page+1)*pageSize).retry(false).abortSignal(signal),request.signal).catch(()=>null)
  const rows=result&&!result.error?readBookingNoteChoiceRows(result.data,pageSize+1):null
  if(!rows)return Response.json({error:"Read failed"},{status:503,headers:{"Cache-Control":"private, no-store"}})
  return Response.json({bookings:rows.slice(0,pageSize),hasMore:rows.length>pageSize,page},{headers:{"Cache-Control":"private, no-store"}})
 }
 const selected=await withRequestDeadline(3500,signal=>db.from("admin_artist_bookings").select("id,artist_name,status,internal_notes")
  .eq("id",bookingId).retry(false).abortSignal(signal).maybeSingle(),request.signal).catch(()=>null)
 if(!selected)return Response.json({error:"Read unavailable"},{status:503})
 const {data,error}=selected
 if(error!==null)return Response.json({error:"Read failed"},{status:500})
 if(data===null)return Response.json({error:"Not found"},{status:404})
 if(data?.id!==bookingId.toLowerCase()||!isBookingNotesStatus(data.status)||
  typeof data.artist_name!=="string"||!data.artist_name.trim()||
  (data.internal_notes!==null&&typeof data.internal_notes!=="string"))return Response.json({error:"Read failed"},{status:500})
 // History is optional: don't hide already confirmed notes when its read stalls or fails.
 const audit=await withRequestDeadline(2500,signal=>db.from("admin_artist_booking_note_audit" as "admin_artist_bookings")
  .select("id,booking_id,actor_id,changed_at,previous_length,new_length").filter("booking_id","eq",bookingId)
  .order("changed_at",{ascending:false}).limit(bookingNoteHistoryLimit)
  .retry(false).abortSignal(signal),request.signal).catch(()=>null)
 return Response.json({booking:data,audit:audit?.error===null?confirmedBookingNoteHistory(audit.data,bookingId):null},{headers:{"Cache-Control":"private, no-store"}})
}
export async function POST(request:Request){
 const origin=request.headers.get("origin")
 if(request.headers.get("sec-fetch-site")==="cross-site"||(origin&&origin!==new URL(request.url).origin))return Response.json({error:"Forbidden"},{status:403})
 const user=await getCurrentUser()
 if(!user)return Response.json({error:"Unauthorized"},{status:401})
 if((!user.approved||user.account_blocked)&&!user.isOwner)return Response.json({error:"Forbidden"},{status:403})
 const db=await createClient()
 if(!user.isAdmin&&!user.isOwner){
  const {data,error}=await db.rpc("upt_my_portal_assignments")
  if(error||!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))return Response.json({error:"Forbidden"},{status:403})
 }
 const parsed=schema.safeParse(await readBookingNotesPayload(request,"save").catch(()=>null))
 if(!parsed.success)return Response.json({error:"Invalid request"},{status:400})
 const {bookingId,expectedNotes,notes}=parsed.data
 const selected=await withRequestDeadline(3500,signal=>db.from("admin_artist_bookings").select("id,status,internal_notes")
  .eq("id",bookingId).retry(false).abortSignal(signal).maybeSingle(),request.signal).catch(()=>null)
 if(!selected)return Response.json({error:"Read unavailable"},{status:503})
 const {data:booking,error:readError}=selected
 if(readError!==null)return Response.json({error:"Read failed"},{status:500})
 if(booking===null)return Response.json({error:"Not found"},{status:404})
 if(booking?.id!==bookingId.toLowerCase()||!isBookingNotesStatus(booking.status)||
  (booking.internal_notes!==null&&typeof booking.internal_notes!=="string"))return Response.json({error:"Read failed"},{status:500})
 if(booking.status==="cancelled")return Response.json({error:"Cancelled booking is locked"},{status:409})
 if(booking.internal_notes!==expectedNotes)return Response.json({error:"Notes changed; refresh before saving"},{status:409})
 // Never let AI-assisted edits overwrite communication audit entries embedded in notes.
 const auditLine=/^\[\d{4}-\d{2}-\d{2}T.*\] \[(email_sent|reply_received|follow_up)\] \[[0-9a-f-]{36}\] /
 if(notes.split("\n").some(line=>auditLine.test(line)))return Response.json({error:"Communication history is immutable"},{status:400})
 const preserved=(booking.internal_notes??"").split("\n").filter(line=>auditLine.test(line))
 const newNotes=[notes,...preserved].filter(Boolean).join("\n")
 if(newNotes.length>5000)return Response.json({error:"Notes too long"},{status:400})
 if(newNotes===(booking.internal_notes??""))return Response.json({saved:false,unchanged:true,bookingId})
 const receipt=await withRequestDeadline(6500,signal=>{
  const query=db.from("admin_artist_bookings").update({internal_notes:newNotes||null,updated_at:new Date().toISOString()}).eq("id",bookingId).eq("status",booking.status)
  return (expectedNotes===null?query.is("internal_notes",null):query.eq("internal_notes",expectedNotes))
   .select("id").retry(false).abortSignal(signal).maybeSingle()
 },request.signal).catch(()=>null)
 if(!receipt)return Response.json({error:"Write not confirmed"},{status:503})
 const {data:updated,error:writeError}=receipt
 if(writeError!==null)return Response.json({error:"Write failed"},{status:500})
 if(updated===null)return Response.json({error:"Notes changed; refresh before saving"},{status:409})
 if(updated?.id!==bookingId.toLowerCase())return Response.json({error:"Write failed"},{status:500})
 return Response.json({saved:true,bookingId})
}
