const replyLimit=1200
const resultCodes=[
 'admitted','invalid_request','forbidden','unauthorized','not_configured',
 'provider_rejected','ticket_not_found','provider_denied','provider_auth_expired',
 'provider_auth_refreshing','provider_busy','provider_unavailable',
 'scanner_disabled','authorization_unavailable',
] as const
type KnownCode=typeof resultCodes[number]
const knownCodes=new Set<string>(resultCodes)

export async function readWeeztixScanReceipt(response:Response,signal?:AbortSignal):Promise<{ok:boolean;code:KnownCode|'unknown'}>{
 const declared=response.headers.get('content-length')
 const body=response.body
 if(!body)throw Error('invalid_provider_reply')
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>replyLimit)){
  void body.cancel().catch(()=>{})
  throw Error('invalid_provider_reply')
 }
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 const cancel=()=>{void reader.cancel().catch(()=>{})}
 signal?.addEventListener('abort',cancel,{once:true})
 let length=0,text=''
 try{
  signal?.throwIfAborted()
  for(;;){
   const part=await reader.read()
   signal?.throwIfAborted()
   if(part.done)break
   length+=part.value.byteLength
   if(length>replyLimit)throw Error('invalid_provider_reply')
   text+=decoder.decode(part.value,{stream:true})
  }
  const value:unknown=JSON.parse(text+decoder.decode())
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('invalid_provider_reply')
  const row=value as Record<string,unknown>
  if(typeof row.ok!=='boolean'||typeof row.code!=='string'||!knownCodes.has(row.code))throw Error('invalid_provider_reply')
  const ok=response.status===200&&row.ok&&row.code==='admitted'
  return {ok,code:(row.code==='admitted'&&!ok)||(!ok&&row.ok)?'unknown':row.code as KnownCode}
 }catch{
  cancel()
  throw Error('invalid_provider_reply')
 }finally{
  signal?.removeEventListener('abort',cancel)
  reader.releaseLock()
 }
}
