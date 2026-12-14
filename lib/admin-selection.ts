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
