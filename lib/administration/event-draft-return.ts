const eventRegisterPath='/portals/administration/modules/events'

export function selectedAdministrationDraft(value:unknown):string|null{
 return typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)?value.toLowerCase():null
}

/** A committed draft stays discoverable without relying on the latest 50 rows. */
export function administrationDraftReturnPath(savedId:unknown):string{
 const id=selectedAdministrationDraft(savedId)
 return id?eventRegisterPath+'?draft='+id:eventRegisterPath
}
