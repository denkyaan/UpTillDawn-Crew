import {withRequestDeadline} from './request-deadline.ts'

type Read<T>={data:T[]|null;error:unknown}
export function dashboardOverviewRead<T>(
 start:(signal:AbortSignal)=>PromiseLike<Read<T>>,
 valid:(row:T)=>boolean,key:(row:T)=>string,
):PromiseLike<Read<T>>{
 const unavailable={data:null,error:{code:'dashboard_overview_unavailable'}}
 // Keep construction lazy so the existing group concurrency limit is respected.
 return {then(resolve,reject){
  return withRequestDeadline(3500,async signal=>{
   const read=await start(signal)
   if(read?.error!==null||!Array.isArray(read.data))return unavailable
   const seen=new Set<string>()
   for(const row of read.data){
    if(!row||!valid(row))return unavailable
    const id=key(row).toLowerCase()
    if(seen.has(id))return unavailable
    seen.add(id)
   }
   return read
  }).catch(()=>unavailable).then(resolve,reject)
 }}
}

export const dashboardId=(id:unknown):id is string=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
export function dashboardPeriod(start:unknown,end:unknown){
 return typeof start==='string'&&typeof end==='string'&&Date.parse(start)<Date.parse(end)
}
