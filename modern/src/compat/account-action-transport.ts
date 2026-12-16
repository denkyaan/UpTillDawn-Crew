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
  if(!result||(result.success!==true&&(typeof result.error!=="string"||!result.error)))throw Error("AUTH_RESULT_UNCONFIRMED")
  return result
 })
}
