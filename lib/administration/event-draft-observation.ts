import {orderedPostgresJsonPeriod} from "../postgres-json-timestamp.ts"

type DraftFields={name:unknown;start_at:unknown;end_at:unknown;venue:unknown;address:unknown;latitude:unknown;longitude:unknown}
const nullableText=(value:unknown)=>value===null||typeof value==="string"
const coordinate=(value:unknown,limit:number)=>typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<=limit

/** Never interpret an absent location field as an explicitly cleared value. */
export function canPrefillAdministrationDraft(row:DraftFields){
 return typeof row.name==="string"&&row.name.trim().length>0&&orderedPostgresJsonPeriod(row.start_at,row.end_at)&&
  nullableText(row.venue)&&nullableText(row.address)&&
  ((row.latitude===null&&row.longitude===null)||(coordinate(row.latitude,90)&&coordinate(row.longitude,180)))
}
