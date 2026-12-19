const identifier=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const instant=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value))
const rowRecord=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)

type CandidateReply<T>={data:T[]|null;error:unknown}
const workplaceScopeRow=(row:unknown)=>rowRecord(row)&&identifier(row.event_id)&&identifier(row.workplace_id)
export function confirmedOwnWorkplaceRows<T>(reply:CandidateReply<T>,shifts:boolean):T[]|null{
 if(reply.error||!Array.isArray(reply.data))return null
 return reply.data.every(row=>workplaceScopeRow(row)&&(!shifts||
  (rowRecord(row)&&instant(row.scheduled_start)&&instant(row.scheduled_end)&&
   Date.parse(row.scheduled_end)>Date.parse(row.scheduled_start))))?reply.data:null
}
export const ownWorkplaceRetryCopy={
 nl:['Je werkplektoewijzingen konden niet worden bevestigd.','Opnieuw proberen'],
 fr:['Vos affectations aux postes n’ont pas pu être confirmées.','Réessayer'],
 en:['Your workplace assignments could not be confirmed.','Try again'],
 de:['Deine Arbeitsplatzzuweisungen konnten nicht bestätigt werden.','Erneut versuchen'],
} as const
