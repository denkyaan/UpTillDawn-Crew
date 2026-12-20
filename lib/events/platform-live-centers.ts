import {withRequestDeadline} from '../request-deadline.ts'

export const unavailablePlatformLiveCenters={
 nl:'Niet alle live evenementen zijn geladen.',
 fr:'Certains événements en cours sont indisponibles.',
 en:'Some live events could not be loaded.',
 de:'Einige laufende Events fehlen.',
} as const

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const text=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0

function centerSummary(value:unknown,expectedId:string){
 if(!object(value)||!object(value.event)||value.event.id!==expectedId||
  !text(value.event.name)||!text(value.event.status)||!Array.isArray(value.workplaces))return null
 const workplaces=[]
 const ids=new Set<string>()
 for(const row of value.workplaces){
  if(!object(row)||!text(row.id)||ids.has(row.id)||!text(row.name)||!count(row.minimumStaff)||
   !count(row.targetStaff)||!count(row.activeStaff)||!count(row.openIncidents)||
   !count(row.lowInventory)||!Array.isArray(row.responsibles))return null
  ids.add(row.id)
  workplaces.push({id:row.id,name:row.name,minimumStaff:row.minimumStaff,targetStaff:row.targetStaff,
   activeStaff:row.activeStaff,openIncidents:row.openIncidents,lowInventory:row.lowInventory,
   responsibleCount:row.responsibles.length})
 }
 return {event:{id:expectedId,name:value.event.name,status:value.event.status},workplaces}
}

export async function platformLiveCenters(
 eventIds:readonly string[],
 read:(id:string,signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
 budget=3500,
){
 const rows=await Promise.all([...new Set(eventIds)].slice(0,4).map(async id=>{
  try{
   const result=await withRequestDeadline(budget,signal=>read(id,signal))
   return result.error===null?centerSummary(result.data,id):null
  }catch{return null}
 }))
 return {centers:rows.filter(row=>row!==null),unavailable:rows.includes(null)}
}
