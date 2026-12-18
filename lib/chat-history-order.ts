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

type FocusedChatRow={
 id:string;channel_id:string;body:string|null;content:string|null;sender_id:string|null;moderated_at:string|null
}

/** A missing row is conclusive only on a successful scoped read. */
export function confirmedFocusedChatMessage(value:unknown,id:string,channel:string):FocusedChatRow|null{
 if(value===null)return null
 const row=value as FocusedChatRow|undefined
 if(row?.id!==id||row.channel_id!==channel||
    [row.body,row.content,row.sender_id,row.moderated_at].some(field=>field!==null&&typeof field!=='string'))
  throw Error('CHAT_FOCUS_UNCONFIRMED')
 return row
}
