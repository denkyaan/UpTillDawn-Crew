type IncidentObservation<T>={data:T[]|null;error:unknown}

export function observeIncidentRows<T>(
 {data,error}:IncidentObservation<T>,valid:(row:T)=>boolean,
):T[]|null{
 if(error!==null||!Array.isArray(data)||data.some(row=>!row||typeof row!=='object'||Array.isArray(row)||!valid(row)))return null
 return data
}

export const hasHelpId=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
