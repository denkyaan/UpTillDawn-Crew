import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

type Instant={instant:number;subMillisecond:number}
type Span={start:Instant;end:Instant}
const compare=(a:Instant,b:Instant)=>a.instant-b.instant||a.subMillisecond-b.subMillisecond
const micros=({start,end}:Span)=>(end.instant-start.instant)*1000+end.subMillisecond-start.subMillisecond
const spanOrder=(a:Span,b:Span)=>compare(a.start,b.start)||compare(a.end,b.end)

type Session={id:string;event_id:string;user_id:string;started_at:string;ended_at:string|null}
type Drive=Session&{work_session_id:string;actual_km:number|null}
type DriveTotal={userId:string;eventSeconds:number;drivingSeconds:number;recordedKmCents:number;unmeasured:number;rides:number}
type Accumulator=Omit<DriveTotal,'eventSeconds'|'drivingSeconds'>&{workUs:number;driveUs:number}

export function summarizeTimesheetDriving(workRows:readonly Session[],driveRows:readonly Drive[],eventId:string,userIds:readonly string[],now=Date.now()):DriveTotal[]|null {
 const visible=new Set(userIds)
 const parents=new Map<string,Span&{userId:string;closed:boolean;rides:Span[]}>()
 const rideIds=new Set<string>()
 const totals=new Map<string,Accumulator>()
 const span=(row:Session)=>{
  if(row?.event_id!==eventId||!visible.has(row.user_id)||typeof row.id!=='string'||!row.id.trim())return null
  const start=postgresJsonTimestamp(row.started_at)
  const end=row.ended_at===null&&Number.isSafeInteger(now)?{instant:now,subMillisecond:0}:postgresJsonTimestamp(row.ended_at)
  return start&&end&&compare(start,end)<=0&&Number.isSafeInteger(micros({start,end}))?{start,end}:null
 }
 for(const row of workRows){
  const time=span(row)
  if(!time||parents.has(row.id))return null
  parents.set(row.id,{...time,userId:row.user_id,closed:row.ended_at!==null,rides:[]})
 }
 for(const row of driveRows){
  const time=span(row)
  const parent=parents.get(row?.work_session_id)
  const km=row?.actual_km
  if(!time||!parent||rideIds.has(row.id)||row.user_id!==parent.userId||compare(time.start,parent.start)<0||compare(time.end,parent.end)>0||
   parent.closed&&row.ended_at===null||km!==null&&(typeof km!=='number'||!Number.isFinite(km)||km<0||km>99999999.99))return null
  rideIds.add(row.id)
  parent.rides.push(time)
  const total=totals.get(row.user_id)??{userId:row.user_id,workUs:0,driveUs:0,recordedKmCents:0,unmeasured:0,rides:0}
  total.driveUs+=micros(time)
  total.recordedKmCents+=km===null?0:Math.round(km*100)
  total.unmeasured+=row.ended_at!==null&&km===null?1:0
  total.rides++
  totals.set(row.user_id,total)
 }
 const workByDriver=new Map<string,Span[]>()
 for(const parent of parents.values()){
  const total=totals.get(parent.userId)
  if(!total)continue
  let previous=parent.start
  for(const ride of parent.rides.sort(spanOrder)){
   if(compare(ride.start,previous)<0)return null
   previous=ride.end
  }
  total.workUs+=micros(parent)
  if(!Number.isSafeInteger(total.workUs)||!Number.isSafeInteger(total.driveUs))return null
  const windows=workByDriver.get(parent.userId)??[]
  windows.push(parent)
  workByDriver.set(parent.userId,windows)
 }
 for(const windows of workByDriver.values()){
  let previous:Instant|null=null
  for(const window of windows.sort(spanOrder)){
   if(previous&&compare(window.start,previous)<0)return null
   previous=window.end
  }
 }
 return Array.from(totals.values(),({workUs,driveUs,...total})=>({...total,eventSeconds:(workUs-driveUs)/1e6,drivingSeconds:driveUs/1e6}))
}
