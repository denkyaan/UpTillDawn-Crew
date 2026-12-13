import {boundedQueries} from './bounded-queries.ts'

type NamesResponse={data:{id:string;name:string}[]|null;error:unknown}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function providerEventNameKey(ids:readonly string[]){
 return [...new Set(ids.filter(id=>uuid.test(id)))].sort().join(',')
}

/** Read labels for only the events referred to by signed mappings and visible
 * report rows. Treat events missing from RLS as unknown, not as fresh labels. */
export async function readProviderEventNames(
 key:string,read:(ids:string[])=>PromiseLike<NamesResponse>,
):Promise<Map<string,string>>{
 const ids=key?key.split(','):[]
 if(key!==providerEventNameKey(ids))throw Error('Invalid event name scope')
 if(!ids.length)return new Map()
 const expected=new Set(ids)
 const queries=Array.from({length:Math.ceil(ids.length/64)},(_,i)=>({
  then(resolve,reject){return read(ids.slice(i*64,(i+1)*64)).then(resolve,reject)},
 } satisfies PromiseLike<NamesResponse>))
 const pages=await boundedQueries(queries,2)
 const names=new Map<string,string>()
 for(const page of pages){
  if(page.error||!Array.isArray(page.data))throw Error('Event names unavailable')
  for(const item of page.data){
   if(!item||!expected.has(item.id)||typeof item.name!=='string'||!item.name.trim()||names.has(item.id))
    throw Error('Unconfirmed event names')
   names.set(item.id,item.name)
  }
 }
 return names
}
