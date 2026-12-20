import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const digest=/^[0-9a-f]{64}$/
export type DrawerScope={eventId:string;workplaceId:string|null}
export type DrawerWindow={id:string;workplaceId:string;station:'tokens'|'merch';startsAt:string;endsAt:string;canChange?:boolean}
export type DrawerDesk=Pick<DrawerWindow,'workplaceId'|'station'>
export type DrawerListing={status:'inactive'|'limit-exceeded'}|{status:'listed';windows:DrawerWindow[];hasOrphans:boolean;desks:DrawerDesk[]}
type Totals={receiptCount:number;bookedCents:number}
export type DrawerResult={status:'window-open'|'unattributed-history'|'limit-exceeded'}|
 ({status:'ready';fingerprint:string}&Totals)|
 ({status:'confirmed';requestId:string;confirmedAt:string;openingCents:number;countedCents:number;differenceCents:number}&Totals)

function object(value:unknown):Record<string,unknown>|null{
 return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null
}
const id=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)
const station=(value:unknown):value is DrawerWindow['station']=>value==='tokens'||value==='merch'
const instant=(value:unknown):value is string=>postgresJsonTimestamp(value)!==null
function compareDrawerTime(left:unknown,right:unknown){
 const a=postgresJsonTimestamp(left),b=postgresJsonTimestamp(right)
 return a&&b?(a.instant-b.instant||a.subMillisecond-b.subMillisecond):null
}
function orderedDrawerPeriod(start:string,end:string){
 const order=compareDrawerTime(start,end)
 return order!==null&&order<0
}
const cent=(value:unknown,max:number):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=max

export function parseDrawerListing(value:unknown,scope:DrawerScope):DrawerListing|null{
 const data=object(value)
 if(!data||data.eventId!==scope.eventId||data.workplaceId!==scope.workplaceId)return null
 if(data.status==='inactive'||data.status==='limit-exceeded')return {status:data.status}
 if(data.status!=='listed'||!Array.isArray(data.windows)||data.windows.length>500||typeof data.hasOrphans!=='boolean')return null
 const windows:DrawerWindow[]=[]
 const seen=new Set<string>()
 for(const raw of data.windows){
  const row=object(raw)
  if(!row||!id(row.id)||seen.has(row.id)||!id(row.workplaceId)||(scope.workplaceId&&scope.workplaceId!==row.workplaceId)||
    (row.canChange!==undefined&&typeof row.canChange!=='boolean')||!station(row.station)||typeof row.startsAt!=='string'||typeof row.endsAt!=='string'||!orderedDrawerPeriod(row.startsAt,row.endsAt))return null
  seen.add(row.id)
  windows.push({id:row.id,workplaceId:row.workplaceId,station:row.station,startsAt:row.startsAt,endsAt:row.endsAt,...(row.canChange===true?{canChange:true}:{})})
 }
 if(!Array.isArray(data.desks)||data.desks.length>500)return null
 const desks:DrawerDesk[]=[]
 const deskIds=new Set<string>()
 for(const raw of data.desks){
  const desk=object(raw)
  if(!desk||!id(desk.workplaceId)||!station(desk.station)||deskIds.has(desk.workplaceId)||
    (scope.workplaceId&&scope.workplaceId!==desk.workplaceId))return null
  deskIds.add(desk.workplaceId)
  desks.push({workplaceId:desk.workplaceId,station:desk.station})
 }
 return {status:'listed',windows,hasOrphans:data.hasOrphans,desks}
}

export function parseDrawerResult(value:unknown,eventId:string,window:DrawerWindow):DrawerResult|null{
 const row=object(value)
 if(!row||row.drawerWindowId!==window.id)return null
 if(row.eventId!==eventId||row.workplaceId!==window.workplaceId||row.station!==window.station)return null
 if(row.status==='window-open'||row.status==='unattributed-history'||row.status==='limit-exceeded')return {status:row.status}
 if(!cent(row.receiptCount,10000)||!cent(row.bookedCents,Number.MAX_SAFE_INTEGER-999999999))return null
 const totals={receiptCount:row.receiptCount,bookedCents:row.bookedCents}
 if(row.status==='ready'&&typeof row.fingerprint==='string'&&digest.test(row.fingerprint))
  return {status:row.status,fingerprint:row.fingerprint,...totals}
 if(row.status==='confirmed'&&id(row.requestId)&&instant(row.confirmedAt)&&cent(row.openingCents,999999999)&&cent(row.countedCents,999999999)&&
   row.differenceCents===row.countedCents-row.openingCents-row.bookedCents)
  return {status:row.status,requestId:row.requestId,confirmedAt:row.confirmedAt,openingCents:row.openingCents,countedCents:row.countedCents,differenceCents:row.differenceCents,...totals}
 return null
}

export function exactPlannedDrawer(value:unknown,eventId:string,expected:DrawerWindow):boolean{
 const row=object(value)
 return Boolean(row&&row.status==='planned'&&row.eventId===eventId&&row.id===expected.id&&
   row.workplaceId===expected.workplaceId&&row.station===expected.station&&
   compareDrawerTime(row.startsAt,expected.startsAt)===0&&compareDrawerTime(row.endsAt,expected.endsAt)===0)
}

export type DrawerChange={original:DrawerWindow;requestId:string;replacement:DrawerWindow|null}
export function exactDrawerChange(value:unknown,eventId:string,expected:DrawerChange):boolean{
 const row=object(value),{original,replacement,requestId}=expected
 if(!row||row.eventId!==eventId||row.workplaceId!==original.workplaceId||row.station!==original.station||
  row.originalId!==original.id||row.changeId!==requestId)return false
 if(!replacement)return row.status==='cancelled'&&row.startsAt===null&&row.endsAt===null
 return row.status==='corrected'&&compareDrawerTime(row.startsAt,replacement.startsAt)===0&&
  compareDrawerTime(row.endsAt,replacement.endsAt)===0
}
