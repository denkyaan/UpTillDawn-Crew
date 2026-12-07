type Session={id:string;event_id:string;user_id:string;started_at:string;ended_at:string|null}
type Drive=Session&{work_session_id:string;actual_km:number|null}
type DriveTotal={userId:string;eventSeconds:number;drivingSeconds:number;recordedKmCents:number;unmeasured:number;rides:number}
type Accumulator=Omit<DriveTotal,'eventSeconds'|'drivingSeconds'>&{workMs:number;driveMs:number}

export function summarizeTimesheetDriving(workRows:readonly Session[],driveRows:readonly Drive[],eventId:string,userIds:readonly string[],now=Date.now()):DriveTotal[]|null {
 const visible=new Set(userIds)
 const parents=new Map<string,{userId:string;start:number;end:number;closed:boolean;rides:{start:number;end:number}[]}>()
 const totals=new Map<string,Accumulator>()
 const span=(row:Session)=>{
  if(row?.event_id!==eventId||!visible.has(row.user_id)||typeof row.started_at!=='string'||
   (row.ended_at!==null&&typeof row.ended_at!=='string'))return null
  const start=Date.parse(row.started_at),end=row.ended_at===null?now:Date.parse(row.ended_at)
  return Number.isFinite(start)&&Number.isFinite(end)&&start<=end?{start,end}:null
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
  if(!time||!parent||row.user_id!==parent.userId||time.start<parent.start||time.end>parent.end||
   parent.closed&&row.ended_at===null||km!==null&&(typeof km!=='number'||!Number.isFinite(km)||km<0||km>99999999.99))return null
  parent.rides.push(time)
  const total=totals.get(row.user_id)??{userId:row.user_id,workMs:0,driveMs:0,recordedKmCents:0,unmeasured:0,rides:0}
  total.driveMs+=time.end-time.start
  total.recordedKmCents+=km===null?0:Math.round(km*100)
  total.unmeasured+=row.ended_at!==null&&km===null?1:0
  total.rides++
  totals.set(row.user_id,total)
 }
 for(const parent of parents.values()){
  const total=totals.get(parent.userId)
  if(!total)continue
  let previous=parent.start
  for(const ride of parent.rides.sort((a,b)=>a.start-b.start||a.end-b.end)){
   if(ride.start<previous)return null
   previous=ride.end
  }
  total.workMs+=parent.end-parent.start
 }
 return Array.from(totals.values(),({workMs,driveMs,...total})=>({...total,eventSeconds:(workMs-driveMs)/1000,drivingSeconds:driveMs/1000}))
}
