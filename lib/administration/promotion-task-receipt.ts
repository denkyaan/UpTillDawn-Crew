type Receipt={data:unknown;error:unknown}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// These task RPCs return a UUID, unlike the independent void removal RPC.
export async function promotionTaskWriteFeedback(attempt:()=>PromiseLike<Receipt>,expected?:string,withVersion=false){
 try{
  const {data,error}=await attempt()
  if(error){
   const code=typeof error==='object'&&'code' in error?error.code:undefined
   return withVersion&&code==='40001'?'conflict':'save'
  }
  return typeof data==='string'&&uuid.test(data)&&(!expected||data===expected.toLowerCase())?undefined:'unconfirmed'
 }catch{return 'unconfirmed'}
}
