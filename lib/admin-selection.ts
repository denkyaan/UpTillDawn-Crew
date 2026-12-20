export type AdminSelection={
  eventId:string|null
  workplaceId:string|null
  userId:string|null
  shiftId:string|null
  focus:string|null
}
export type AdminSelectionPatch=Partial<AdminSelection>
export const EMPTY_ADMIN_SELECTION:AdminSelection={eventId:null,workplaceId:null,userId:null,shiftId:null,focus:null}

function selectionId(value:unknown){
  return typeof value==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)?value.toLowerCase():null
}

export function mergeAdminSelection(current:AdminSelection,patch:AdminSelectionPatch):AdminSelection{
  const previousEvent=selectionId(current.eventId)
  const eventId=patch.eventId===undefined?previousEvent:selectionId(patch.eventId)
  const {workplaceId,userId,shiftId,focus}={...(eventId===previousEvent?current:EMPTY_ADMIN_SELECTION),...patch}
  return {eventId,workplaceId:selectionId(workplaceId),userId:selectionId(userId),shiftId:selectionId(shiftId),focus:typeof focus==="string"?focus:null}
}

export function restoreAdminSelection(raw:unknown,url:AdminSelectionPatch){
  const value=raw&&typeof raw==="object"&&!Array.isArray(raw)
    ?raw as AdminSelectionPatch&{scoped?:number}:{}
  // Older saves can associate event B with a workplace from event A.
  const saved=value.eventId&&value.scoped!==1?{eventId:value.eventId}:value
  return mergeAdminSelection(mergeAdminSelection(EMPTY_ADMIN_SELECTION,saved),url)
}

export function adminSelectionFromLocation({pathname,search}:{pathname:string;search:string}):AdminSelection{
  const params=new URLSearchParams(search)
  const commandEvent=pathname.match(/^\/(?:portals\/administration\/modules\/)?events\/([0-9a-f-]{36})\/command\/?$/i)?.[1]??null
  return {
    eventId:commandEvent??params.get("event"),workplaceId:params.get("workplace"),
    userId:params.get("user"),shiftId:params.get("shift"),focus:params.get("focus"),
  }
}

const contextQueryKeys=[
 ["eventId","event"],["workplaceId","workplace"],["userId","user"],["shiftId","shift"],["focus","focus"],
] as const

/** Keep explicit destination context above the remembered event, without
 * carrying a prior event's workplace or person into the selected event. */
export function adminSelectionHref(base:string,current:AdminSelection,patch:AdminSelectionPatch={}):string{
 const hashIndex=base.indexOf("#")
 const hash=hashIndex<0?"":base.slice(hashIndex)
 const path=hashIndex<0?base:base.slice(0,hashIndex)
 const queryIndex=path.indexOf("?")
 const pathname=queryIndex<0?path:path.slice(0,queryIndex)
 const params=new URLSearchParams(queryIndex<0?"":path.slice(queryIndex+1))
 const explicit:AdminSelectionPatch={}
 for(const [key,param] of contextQueryKeys)
  if(params.has(param))explicit[key]=params.get(param)
 const commandEvent=adminSelectionFromLocation({pathname,search:""}).eventId
 const selection=mergeAdminSelection(mergeAdminSelection(current,{...explicit,...(commandEvent?{eventId:commandEvent}:{})}),
  {...patch,...(commandEvent?{eventId:commandEvent}:{})})
 for(const [key,param] of contextQueryKeys){
  const value=selection[key]
  if(value)params.set(param,value)
  else params.delete(param)
 }
 const query=params.toString()
 return pathname+(query?"?"+query:"")+hash
}
