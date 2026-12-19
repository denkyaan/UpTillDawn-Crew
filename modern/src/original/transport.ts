import {encode,decode} from '../../../lib/migration/wire'
import {activeUiLocale} from '../../../lib/locale-preferences.ts'
import {crewConfirmationCopy} from '../../../lib/crew/crew-confirmation-copy.ts'
const unknownActionOutcome=()=>Error(crewConfirmationCopy[activeUiLocale()],{cause:'crew_confirmation_unconfirmed'})
export async function invokeOriginalAction(id:string,args:unknown[]):Promise<unknown>{
 const body=new FormData();body.set('_id',id);body.set('_args',JSON.stringify(encode(args,body)))
 // Routing hint permits bounded native parsing without buffering every original upload.
 // It is NEVER an authorization: the server checks the signed _id inside the
 // multipart body and the original admin/RLS grants before any write.
 let response:Response,result:unknown
 try{
  response=await fetch('/api/migration/actions',{method:'POST',body,headers:{'X-UpTillDawn-Action-Hint':id},credentials:'same-origin',redirect:'error'})
  result=await response.json()
 }catch{throw unknownActionOutcome()}
 if(!result||typeof result!=='object'||Array.isArray(result))throw unknownActionOutcome()
 const receipt=result as Record<string,unknown>
 if(!response.ok){
  if(typeof receipt.error!=='string'||!receipt.error.trim())throw unknownActionOutcome()
  throw Error(receipt.error,{cause:typeof receipt.code==='string'?receipt.code:undefined})
 }
 if('error' in receipt||'code' in receipt)throw unknownActionOutcome()
 if('redirect' in receipt){
  const to=receipt.redirect
  if('value' in receipt||'refresh' in receipt||typeof to!=='string'||
   !to.startsWith('/')||to.startsWith('//')||to.includes('\\'))throw unknownActionOutcome()
  if(id.startsWith('lib/actions/auth.ts#')||id.startsWith('lib/actions/god-mode.ts#'))window.location.assign(to)
  else window.dispatchEvent(new CustomEvent('upt-source-navigate',{detail:to}))
  return
 }
 if(!('value' in receipt)||('refresh' in receipt&&typeof receipt.refresh!=='boolean'))throw unknownActionOutcome()
 let value:unknown
 try{value=decode(receipt.value,new FormData())}catch{throw unknownActionOutcome()}
 if(receipt.refresh===true)window.dispatchEvent(new Event('upt-source-refresh'))
 return value
}
export async function invokeOriginalRead(id:string,args:unknown[]):Promise<unknown>{
 // Original view-data uses POST for a strictly read-only DTO. For the
 // integration readiness panel, allow ONE delayed retry of a transient
 // upstream gateway failure. This preserves the original page and avoids
 // an immediate retry storm against the Free-plan legacy Main Worker.
 const body=JSON.stringify({id,args})
 const controller=new AbortController(),{signal}=controller
 const timer=setTimeout(()=>controller.abort(),id==='portal-preference'?1800:12_000)
 let retry=id==='external-services-view'
 try{
  while(!signal.aborted){
   const response=await fetch('/api/migration/view-data',{method:'POST',credentials:'same-origin',
    redirect:'error',headers:{'Content-Type':'application/json'},body,signal}).catch(()=>null)
   if(response?.ok){
    const result:unknown=await response.json()
    signal.throwIfAborted()
    if(result&&typeof result==='object'&&'value' in result)return result.value
    break
   }
   if(!retry||signal.aborted||(response&&![502,503,504].includes(response.status)))break
   retry=false
   await new Promise<void>(resolve=>{setTimeout(resolve,1800);signal.addEventListener('abort',()=>resolve(),{once:true})})
  }
 }catch{/* Keep transport and parsing details private. */}
 finally{clearTimeout(timer)}
 throw Error('De gegevens konden niet worden geladen.')
}
