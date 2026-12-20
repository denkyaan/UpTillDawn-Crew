const timestamp=/^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):\d\d:\d\d(?:\.(\d{1,6}))?(?:Z|[+-]\d\d:\d\d)$/

/** Reject impossible dates that JavaScript would otherwise roll into the next month. */
export function postgresJsonTimestamp(value:unknown){
 if(typeof value!=='string')return null
 const parts=timestamp.exec(value)
 if(!parts||value.startsWith('0000-'))return null
 const instant=Date.parse(value)
 if(!Number.isFinite(instant))return null
 // A finite timestamp already proves that its date-only portion is parseable.
 if(!new Date(parts[1]).toISOString().startsWith(parts[1]))return null
 return {value,instant,subMillisecond:Number((parts[2]??'').padEnd(6,'0').slice(3))}
}

/** Order persisted instants without dropping PostgreSQL microseconds. */
export function comparePostgresJsonTimestamps(left:unknown,right:unknown):number|null{
 const a=postgresJsonTimestamp(left),b=postgresJsonTimestamp(right)
 if(a===null||b===null)return null
 return a.instant-b.instant||a.subMillisecond-b.subMillisecond
}

/** Match the exact persisted instant, including any PostgreSQL microseconds. */
export function samePostgresJsonTimestamp(left:unknown,right:unknown):boolean{
 return comparePostgresJsonTimestamps(left,right)===0
}

export function orderedPostgresJsonPeriod(start:unknown,end:unknown):boolean{
 const order=comparePostgresJsonTimestamps(start,end)
 return order!==null&&order<0
}
