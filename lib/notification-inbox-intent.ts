import {parseAcceptLanguage,parseUiLocale} from './locale-preferences.ts'
import {withRequestDeadline} from './request-deadline.ts'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function notificationInboxIntent(fd?:FormData):{p_action:"read_all"|"dismiss_all"|"dismiss_one";p_notification?:string}{
 if(!fd||!Array.from(fd.keys()).length)return {p_action:"read_all"}
 const keys=Array.from(fd.keys())
 if(new Set(keys).size!==keys.length||keys.some(k=>!["notification_action","notification_id","confirm"].includes(k))||fd.get("confirm")!=="yes")
  throw Error("Notification confirmation required")
 const action=fd.get("notification_action"), id=fd.get("notification_id")
 if(action==="dismiss_all"&&id===null)return {p_action:"dismiss_all"}
 if(action==="dismiss_one"&&typeof id==="string"&&uuid.test(id))return {p_action:"dismiss_one",p_notification:id}
 throw Error("Invalid notification action")
}

// The account-scoped UPDATE returns an integer even when nothing changes.
// Missing/malformed results are not success and must not trigger a replay.
export function confirmedNotificationInboxCount(value:unknown,intent:ReturnType<typeof notificationInboxIntent>):boolean{
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=2_147_483_647&&
  (intent.p_action!=='dismiss_one'||value<=1)
}

const unconfirmedCopy={
 nl:'De wijziging is niet bevestigd. Controleer je inbox voordat je opnieuw probeert.',
 fr:'La modification n’est pas confirmée. Vérifiez votre boîte de réception avant de réessayer.',
 en:'The change was not confirmed. Check your inbox before trying again.',
 de:'Die Änderung ist nicht bestätigt. Prüfe deinen Posteingang vor einem erneuten Versuch.',
} as const

export class NotificationInboxWriteUnconfirmed extends Error{
 constructor(){super(unconfirmedCopy.nl,{cause:'notification_inbox_write_unconfirmed'})}
}

export function notificationInboxUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'notification_inbox_write_unconfirmed',error:unconfirmedCopy[locale]},
  {status:503,headers:{'Cache-Control':'private, no-store'}})
}

type InboxWriteResult={data:unknown;error:unknown}
type InboxWriteQuery<T extends InboxWriteResult>=PromiseLike<T>&{
 retry?:(enabled:false)=>InboxWriteQuery<T>
 abortSignal?:(signal:AbortSignal)=>PromiseLike<T>
}

export async function requestNotificationInboxUpdate<T extends InboxWriteResult>(apply:()=>InboxWriteQuery<T>,parent?:AbortSignal):Promise<T>{
 try{
  const reply=await withRequestDeadline(8000,signal=>{
   const pending=apply()
   const once=pending.retry?.(false)??pending
   return once.abortSignal?.(signal)??once
  },parent)
  if(!reply||(reply.error!==null&&(typeof reply.error!=='object'||Array.isArray(reply.error))))
   throw new NotificationInboxWriteUnconfirmed()
  return reply
 }catch{throw new NotificationInboxWriteUnconfirmed()}
}
