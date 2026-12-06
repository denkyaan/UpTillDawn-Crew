const fields='id,provider,external_event_id,event_id,enabled,created_at'
const pageSize=200
const limit=2000
type MappingRow={id:string;provider:string;external_event_id:string;event_id:string;enabled:boolean;created_at:string}
type Page={data:ReadonlyArray<MappingRow>|null;error:unknown;count:number|null}
type Query={
 order(column:'created_at'|'id',options:{ascending:false}):Query
 range(from:number,to:number):PromiseLike<Page>
}
type MappingClient={
 from(table:'admin_provider_event_mappings'):{select(selection:typeof fields,options:{count:'exact'}):Query}
}

/** Same RLS-signed list in both runtimes. Never return an incomplete list as a
 * successful empty/partial snapshot. Activation itself still rechecks the DB. */
export async function readProviderMappingSnapshot(db:MappingClient):Promise<MappingRow[]|null>{
 const rows:MappingRow[]=[]
 const ids=new Set<string>()
 let expected:number|null=null
 try{
  for(let offset=0;offset<limit;offset+=pageSize){
   const {data,error,count}=await db.from('admin_provider_event_mappings').select(fields,{count:'exact'})
    .order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+pageSize-1)
   if(error||!data||count===null||!Number.isSafeInteger(count)||count<0||count>limit)return null
   expected??=count
   if(count!==expected||data.length!==Math.min(pageSize,expected-offset))return null
   for(const row of data){
    if(!row||typeof row.id!=='string'||ids.has(row.id))return null
    ids.add(row.id)
    rows.push(row)
   }
   if(rows.length===expected)return rows
  }
 }catch{return null}
 return null
}
