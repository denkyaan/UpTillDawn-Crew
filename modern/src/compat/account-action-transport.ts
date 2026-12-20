import {withRequestDeadline} from "@/lib/request-deadline"

export type AccountActionResult={error?:string;code?:string;success?:boolean;redirectTo?:string;message?:string;sessionWarning?:'other_devices'|'this_device'}

export async function postAccountAction(action:string,form:FormData):Promise<AccountActionResult>{
 const body=new FormData()
 for(const [key,value] of form)body.append(key,value)
 body.set("_action",action)
 body.set("_callback_origin",window.location.origin)
 return withRequestDeadline(12_000,async signal=>{
  const response=await fetch("/api/auth/account-action",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{Accept:"application/json"},body,signal})
  if(!response.ok)throw Error("AUTH_TRANSPORT_UNAVAILABLE")
  const result=await response.json() as AccountActionResult|null
  const hasError=typeof result?.error==="string"&&result.error.trim().length>0
  // Only accept one confirmed outcome; otherwise sign-out can navigate on a failed receipt.
  const confirmedSuccess=result?.success===true&&result.error==null
  const confirmedFailure=(result?.success===undefined||result.success===false)&&hasError
  if(!result||(!confirmedSuccess&&!confirmedFailure))throw Error("AUTH_RESULT_UNCONFIRMED")
  if(action==='signUp'&&confirmedSuccess&&result.redirectTo!=='/verify-email'&&result.redirectTo!=='/pending-approval')
   throw Error("AUTH_RESULT_UNCONFIRMED")
  return result
 })
}
