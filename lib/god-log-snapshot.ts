type LogRow=Record<string,unknown>
type LogSnapshot={errors:LogRow[];recovery:LogRow[];audit:LogRow[]}

function record(value:unknown):value is LogRow{
 return value!==null&&typeof value==='object'&&!Array.isArray(value)
}

function rows(value:unknown,limit:number,fields:readonly string[],date:string):value is LogRow[]{
 return Array.isArray(value)&&value.length<=limit&&value.every(row=>record(row)&&
  fields.every(key=>typeof row[key]==='string')&&
  typeof row[date]==='string'&&Number.isFinite(Date.parse(row[date])))
}

// Empty sources must be explicitly present. Never turn a partial result into an empty log.
export function isGodLogSnapshot(value:unknown,limit:number):value is LogSnapshot{
 return record(value)&&
  rows(value.errors,limit,['id','route','status','error_message'],'created_at')&&
  rows(value.recovery,limit,['id','check_type','status'],'checked_at')&&
  rows(value.audit,limit,['id','action','entity_type'],'created_at')
}
