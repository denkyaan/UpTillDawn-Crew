const eventUuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** An unconfirmed event page must offer retry, not an empty list or a broken export. */
export function confirmedPayrollEventPage(result:{data:unknown;error:unknown;count:number|null}|null,max:number,offset:number):{id:string;name:string}[]|null{
 if(result?.error!==null||!Array.isArray(result.data)||result.count===null||!Number.isSafeInteger(result.count)||result.count<0||
  result.data.length!==Math.min(max,Math.max(0,result.count-offset)))return null
 const seen=new Set<string>()
 for(const row of result.data){
  if(typeof row?.id!=='string'||!eventUuid.test(row.id)||typeof row.name!=='string'||!row.name.trim())return null
  const key=row.id.toLowerCase()
  if(seen.has(key))return null
  seen.add(key)
 }
 return result.data
}
