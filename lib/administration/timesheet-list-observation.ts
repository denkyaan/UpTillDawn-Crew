export function confirmTimesheetList<T>(rows:T[]|null,error:unknown):T[]|null{
 if(error||!Array.isArray(rows)||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))return null
 return rows
}

export function confirmTimesheetTotal(count:number|null,page:number,pageSize:number,rowCount:number):number|null{
 if(count===null||!Number.isSafeInteger(count)||count<0)return null
 const offset=(page-1)*pageSize
 if(rowCount>0?count<offset+rowCount:count>offset)return null
 return count
}
