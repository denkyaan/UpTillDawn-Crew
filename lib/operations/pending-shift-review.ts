type ReviewPage<Row>={data:Row[]|null;error:unknown}
const pageSize=100
const maxPages=4

/** Page only pending work, oldest first. Count the sentinel only after the
 * last full page; a truncated result must never be shown as the complete queue. */
export async function pendingShiftReviews<Row extends {id:string}>(load:(from:number,to:number)=>PromiseLike<ReviewPage<Row>>){
 const rows=new Map<string,Row>()
 for(let page=0;page<maxPages;page++){
  const from=page*pageSize
  const last=page===maxPages-1
  const result=await load(from,from+pageSize-(last?0:1))
  if(result.error||!result.data)return {data:[],unavailable:true,hasMore:false}
  for(const row of result.data.slice(0,pageSize))rows.set(row.id,row)
  if(result.data.length<pageSize||last)
   return {data:[...rows.values()],unavailable:false,hasMore:result.data.length>pageSize}
 }
 return {data:[],unavailable:true,hasMore:false}
}
