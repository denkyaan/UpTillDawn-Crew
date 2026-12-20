/** Keep an explicit Storage refusal closed, but never confuse a service
 * interruption or an incomplete reply with a safety hold. */
export function readDocumentSigningReceipt(reply: {
 data?: {signedUrl?: string}|null
 error?: {status?: number;statusCode?: string}|null
}|null|undefined): {url?:string;retry:boolean} {
 if(!reply?.error&&typeof reply?.data?.signedUrl==='string'&&reply.data.signedUrl.trim()){
  return {url:reply.data.signedUrl,retry:false}
 }
 const status=reply?.error?.status
 const code=reply?.error?.statusCode
 if(status===401||status===403||status===404||
   (status===400&&(code==='401'||code==='403'||code==='404'||code==='AccessDenied'||code==='NoSuchKey'))){
  return {retry:false}
 }
 return {retry:true}
}
