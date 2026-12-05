type SignedRow={path?:string|null;signedUrl?:string|null;error?:string|null}
type SignWorkMedia=(paths:string[],seconds:number)=>Promise<{data:SignedRow[]|null;error:unknown}>

/** Media is optional for reading an instruction. Never block its text or
 * controls on Storage, and never fall back to a public or unscoped URL. */
export async function signedWorkMedia(
 rawPaths:readonly string[],sign:SignWorkMedia,timeoutMs=2500,
):Promise<Map<string,string>>{
 const paths=[...new Set(rawPaths.filter(Boolean))]
 const urls=new Map<string,string>()
 if(!paths.length)return urls
 let timer:ReturnType<typeof setTimeout>|undefined
 let expired=false
 const stop=new Promise<void>(resolve=>{
  timer=setTimeout(()=>{expired=true;resolve()},timeoutMs)
 })
 const collect=async()=>{
  for(let offset=0;offset<paths.length&&!expired;offset+=80){
   const batch=paths.slice(offset,offset+80)
   let result:Awaited<ReturnType<SignWorkMedia>>
   try{result=await sign(batch,300)}catch{continue}
   if(expired||result.error||!result.data)continue
   const allowed=new Set(batch)
   for(const row of result.data)
    if(!row.error&&row.path&&row.signedUrl&&allowed.has(row.path))urls.set(row.path,row.signedUrl)
  }
 }
 try{await Promise.race([collect(),stop])}
 finally{if(timer!==undefined)clearTimeout(timer)}
 return urls
}
