const unavailable = new Error('Overview observation unavailable')

/** An omitted or malformed projection is not a verified empty list. */
export function confirmDashboardRows<T>(
 result:{data:T[]|null;error:unknown}|undefined,
 accepts:(row:T)=>boolean,
):{data:T[];error:unknown}{
 if(!result||result.error||!Array.isArray(result.data)||!result.data.every(row=>
  row!==null&&typeof row==='object'&&!Array.isArray(row)&&accepts(row),
 ))return {data:[],error:result?.error||unavailable}
 return {data:result.data,error:null}
}

/** HEAD queries only establish a count when the backend returned an exact total. */
export function confirmDashboardCount(result:{count?:unknown;error:unknown}|undefined){
 const count=result?.count
 return result&&!result.error&&typeof count==='number'&&Number.isSafeInteger(count)&&count>=0
  ?{count,error:null}:{count:null,error:result?.error||unavailable}
}

export function dashboardFields(row:object, ...fields:string[]){
 const record=row as Record<string,unknown>
 return fields.every(field=>typeof record[field]==='string'&&record[field].trim().length>0)
}

export function dashboardDates(...values:unknown[]){
 return values.every(value=>typeof value==='string'&&Number.isFinite(Date.parse(value)))
}
