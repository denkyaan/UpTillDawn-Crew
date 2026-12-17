const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
type Pair={event_id:string;user_id:string}
type Availability=Pair&{response:string;setup_available:boolean|null;breakdown_available:boolean|null;queue_joined_at:string|null}
type Read<T>={data:T[]|null;error:unknown}

function observePairs<T extends Pair>({data,error}:Read<T>,valid?:(row:T)=>boolean):T[]|null{
 if(error!==null||!Array.isArray(data))return null
 const seen=new Set<string>()
 for(const row of data){
  if(!row||typeof row.event_id!=='string'||typeof row.user_id!=='string'||!uuid.test(row.event_id)||!uuid.test(row.user_id)||
    (valid&&!valid(row)))return null
  const key=row.event_id.toLowerCase()+':'+row.user_id.toLowerCase()
  if(seen.has(key))return null
  seen.add(key)
 }
 return data
}

export function observeEventMembership<T extends Pair>(read:Read<T>){
 return observePairs(read)
}
export function observeEventAvailability<T extends Availability>(read:Read<T>,expectedUser?:string){
 return observePairs(read,row=>
  (!expectedUser||row.user_id===expectedUser)&&(row.response==='can'||row.response==='cannot')&&
  (row.setup_available===null||typeof row.setup_available==='boolean')&&
  (row.breakdown_available===null||typeof row.breakdown_available==='boolean')&&
  (row.queue_joined_at===null||(typeof row.queue_joined_at==='string'&&Number.isFinite(Date.parse(row.queue_joined_at)))))
}
