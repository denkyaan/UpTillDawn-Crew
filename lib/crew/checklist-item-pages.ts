/** Keep each query below the database row and URL limits. Never treat a partial
 * read as a complete checklist: missing required items affect completion. */
const CHECKLIST_BATCH_SIZE=50
const ITEM_PAGE_SIZE=100
export async function readChecklistItemPages<Row extends {id:string;checklist_id:string}>(
 checklistIds:readonly string[],
 read:(ids:string[],from:number,to:number)=>PromiseLike<{data:Row[]|null;error:unknown}>,
):Promise<Row[]>{
 const rows:Row[]=[]
 const seen=new Set<string>()
 const ids=[...new Set(checklistIds)]
 for(let start=0;start<ids.length;start+=CHECKLIST_BATCH_SIZE){
  const batch=ids.slice(start,start+CHECKLIST_BATCH_SIZE)
  const expected=new Set(batch)
  for(let offset=0;;offset+=ITEM_PAGE_SIZE){
   const {data,error}=await read(batch,offset,offset+ITEM_PAGE_SIZE-1)
   if(error||!Array.isArray(data)||data.length>ITEM_PAGE_SIZE)throw new Error('Checklist items unavailable')
   for(const row of data){
    if(!row||typeof row.id!=='string'||!row.id.trim()||!expected.has(row.checklist_id)||seen.has(row.id))throw new Error('Checklist items unavailable')
    seen.add(row.id)
    rows.push(row)
   }
   if(data.length<ITEM_PAGE_SIZE)break
  }
 }
 return rows
}
