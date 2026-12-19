import {createClient} from "@/lib/supabase/crew-server"
import {fetchFacebookEventInfo} from "@/lib/facebook-event"
import {withRequestDeadline} from "@/lib/request-deadline"

export const runtime="nodejs"

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}})
const unavailable=()=>reply({error:"Facebook-import tijdelijk niet beschikbaar. Probeer opnieuw."},503)

export async function GET(request:Request){
 try{
  return await withRequestDeadline(9_000,async signal=>{
   const {s,result:{data:{user},error:sessionError}}=await withRequestDeadline(4_000,async attempt=>{
    const s=await createClient()
    attempt.throwIfAborted()
    return {s,result:await s.auth.getUser()}
   },signal)
   signal.throwIfAborted()
   if(sessionError&&(sessionError.status===0||Number(sessionError.status)>=500))return unavailable()
   if(sessionError||!user)return reply({error:"Aanmelden vereist."},401)

   const [approval,permission]=await withRequestDeadline(4_000,attempt=>Promise.all([
    s.rpc("upt_is_approved").retry(false).abortSignal(attempt),
    s.rpc("upt_is_admin",{uid:user.id}).retry(false).abortSignal(attempt),
   ]),signal)
   signal.throwIfAborted()
   if(approval.error||permission.error||typeof approval.data!=="boolean"||
      typeof permission.data!=="boolean")return unavailable()
   if(!approval.data||!permission.data)return reply({error:"Geen toegang."},403)

   const url=new URL(request.url).searchParams.get("url")?.trim()||""
   try{return reply({event:await fetchFacebookEventInfo(url,signal)})}
   catch(error){
    signal.throwIfAborted()
    return reply({error:error instanceof Error?error.message:"Facebook-evenement kon niet worden geïmporteerd."},422)
   }
  },request.signal)
 }catch{return unavailable()}
}
