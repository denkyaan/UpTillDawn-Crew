import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {eventArtistId} from '../events/event-artist-workspace.ts'

type RegisterRow = {id:string;artist_name:string;status:string;event_id:string|null;follow_up_at?:string|null;performance_at?:string|null}
const knownDate=(value:unknown)=>postgresJsonTimestamp(value)!==null

/** Keep each register independently recoverable; transport success is not a valid row list. */
export function confirmedArtistRegister<T extends RegisterRow>(
 observation:{data:T[]|null;error:unknown}|null, maximum:number, followUps:boolean,
):T[]|null{
 if(observation?.error!==null||!Array.isArray(observation.data)||observation.data.length>maximum)return null
 const seen=new Set<string>()
 for(const row of observation.data){
  const id=eventArtistId(row?.id)
  if(!id||seen.has(id)||typeof row.artist_name!=='string'||!row.artist_name.trim()||
   typeof row.status!=='string'||!row.status.trim()||(row.event_id!==null&&!eventArtistId(row.event_id))||
   (followUps?(!knownDate(row.follow_up_at)||!['enquiry','negotiating'].includes(row.status)):
    (row.performance_at!==null&&!knownDate(row.performance_at))))return null
  seen.add(id)
 }
 return observation.data
}
