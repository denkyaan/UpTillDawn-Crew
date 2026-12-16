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
