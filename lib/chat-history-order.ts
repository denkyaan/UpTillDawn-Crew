type HistoryPoint={id:string;created_at:string}
const timestamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function subMillisecond(value:string){
 return Number((timestamp.exec(value)?.[1]??'').padEnd(6,'0').slice(3))
}
export function compareChatHistory(a:HistoryPoint,b:HistoryPoint){
 return Date.parse(a.created_at)-Date.parse(b.created_at)||
  subMillisecond(a.created_at)-subMillisecond(b.created_at)||
  (a.id<b.id?-1:a.id>b.id?1:0)
}

/** The two cursor columns must match the database ordering in both reads. */
export function olderChatHistoryFilter(point:HistoryPoint){
 const {id,created_at:time}=point
 if(!uuid.test(id)||!timestamp.test(time)||!Number.isFinite(Date.parse(time)))
  throw Error('Invalid chat history cursor')
 return `created_at.lt.${time},and(created_at.eq.${time},id.lt.${id})`
}
