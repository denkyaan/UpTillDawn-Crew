type ConfirmedStatus = 'submitted' | 'approved' | 'rejected' | 'locked'
type TimesheetRow = {id:string; event_id:string; user_id:string; status:string}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export function timesheetActionReceipt(
 expected:ConfirmedStatus, knownSheetId:string|null, response:{data?:unknown;error?:unknown}|null,
):string|null {
 if(!response||response.error)return null
 if(expected!=='submitted')return response.data===null?knownSheetId:null
 const id=response.data
 return typeof id==='string'&&uuid.test(id)&&(!knownSheetId||knownSheetId===id)?id:null
}

export function confirmsTimesheetAction(
 row:TimesheetRow|null|undefined, sheetId:string|null, eventId:string, userId:string, expected:ConfirmedStatus,
):boolean {
 return !!row&&!!sheetId&&row.id===sheetId&&row.event_id===eventId&&row.user_id===userId&&row.status===expected
}
