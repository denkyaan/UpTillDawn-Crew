import {authRequestOrigin} from '@/lib/request-origin'
import {NextRequest,NextResponse} from 'next/server'
import {signIn} from '@/lib/actions/auth'
import {readBoundedFormData} from '@/lib/bounded-form-data'
import {withRequestDeadline} from '@/lib/request-deadline'

export const dynamic='force-dynamic'
const NO_STORE={'Cache-Control':'private, no-store'} as const

function reject(status:number,code:string){
 return NextResponse.json({error:'Aanmelden kon niet worden verwerkt.',code},
  {status,headers:NO_STORE})
}

/** Dedicated POST transport for build-time public login HTML.
 * The existing server action owns all password, approval, Maker/role,
 * portal assignment, security notification and Supabase cookie logic.
 * The browser never receives privileged credentials or any role decision.
 */
export async function POST(request:NextRequest){
 if(!authRequestOrigin(request,process.env.NEXT_PUBLIC_APP_URL))
  return reject(403,'invalid_origin')
 const contentType=request.headers.get('content-type')||''
 if(!contentType.toLowerCase().startsWith('multipart/form-data;'))
  return reject(415,'invalid_content_type')
 const length=Number(request.headers.get('content-length')||0)
 if(!Number.isFinite(length)||length>16_384)return reject(413,'form_too_large')

 let form:FormData
 try{form=await withRequestDeadline(8_000,signal=>readBoundedFormData(request,16_384,false,signal),request.signal)}
 catch(error){
  if(request.signal.aborted||error instanceof DOMException&&error.name==='TimeoutError')return reject(503,'login_temporarily_unavailable')
  return error instanceof Error&&error.message==='too_large'
   ?reject(413,'form_too_large'):reject(400,'invalid_form')
 }
 try{
  const portal=String(form.get('portal')??'')
  if(!['staff','responsible','promotion','administration','admin'].includes(portal))
   return reject(403,'invalid_portal')
  const username=String(form.get('email')??'')
  const password=String(form.get('password')??'')
  if(username.length>320||password.length>1024)return reject(413,'form_too_large')
  // Server-side authorization remains a single source of truth.
  const result=await signIn(form)
  return NextResponse.json(result,{headers:NO_STORE})
 }catch{
  return reject(503,'login_temporarily_unavailable')
 }
}
