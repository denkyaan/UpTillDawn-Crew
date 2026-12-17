import {readProviderMappingRows,type ProviderMappingRow} from './provider-event-mapping.ts'

const fields='id,provider,external_event_id,event_id,enabled,created_at'
const pageSize=200
const limit=2000
type MappingRow=ProviderMappingRow&{created_at:string}
function hasRecordedTimestamp(row:ProviderMappingRow):row is MappingRow{
 const timestamp=(row as {created_at?:unknown}).created_at
 return typeof timestamp==='string'&&Number.isFinite(Date.parse(timestamp))
}
type Page={data:unknown;error:unknown;count:number|null}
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
   if(error||count===null||!Number.isSafeInteger(count)||count<0||count>limit)return null
   const page=readProviderMappingRows(data)
   expected??=count
   if(page===null||count!==expected||page.length!==Math.min(pageSize,expected-offset))return null
   for(const row of page){
    const id=row.id.toLowerCase()
    if(!hasRecordedTimestamp(row)||ids.has(id))return null
    ids.add(id)
    rows.push(row)
   }
   if(rows.length===expected)return rows
  }
 }catch{return null}
 return null
}
