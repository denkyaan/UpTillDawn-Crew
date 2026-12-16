export function safePushEndpoint(value:string){
  try{
    const url=new URL(value)
    if(url.protocol!=="https:"||url.username||url.password)return false
    const host=url.hostname.replace(/^\[|\]$/g,"").toLowerCase()
    if(!host||host.includes(":"))return false
    if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)||/^\d+$/.test(host))return false
    if(host==="localhost"||host.endsWith(".localhost")||host.endsWith(".local")||host.endsWith(".internal")||host.endsWith(".home.arpa"))return false
    if(!/^[a-z0-9.-]+$/.test(host)||!host.includes(".")||host.startsWith(".")||host.endsWith(".")||host.includes(".."))return false
    return true
  }catch{return false}
}

/** Only this database receipt confirms that a device registration was saved. */
export function validPushSubscriptionId(value:unknown):value is string{
 return typeof value==='string'&&value.length===36&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
}

export function confirmedPushUnreadCount(value:unknown):number|null{
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null
}
