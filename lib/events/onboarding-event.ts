type AssignedEvent={id:string;start_at:string;end_at:string;status?:string|null}
const finished=new Set(['closed','completed','cancelled','archived'])

// Callers hand in only the actor's assigned, readable events. An explicitly
// selected past event is still reachable without becoming the default.
export function chooseOnboardingEvent<T extends AssignedEvent>(events:readonly T[],requested:string|undefined,now:number):T|undefined{
 if(requested!==undefined)return typeof requested==='string'
  ?events.find(event=>event.id===requested.toLowerCase()):undefined
 const ordered=events.flatMap(event=>{
  const start=Date.parse(event.start_at),end=Date.parse(event.end_at)
  return !finished.has(event.status??'')&&Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end>now
   ?[{event,start}]:[]
 }).sort((a,b)=>a.start-b.start||a.event.id.localeCompare(b.event.id))
 return (ordered.find(item=>item.start<=now)??ordered.find(item=>item.start>now))?.event
}
