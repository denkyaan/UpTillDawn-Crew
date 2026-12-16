import {readStrictJson} from './strict-json-body.ts'

export async function readGodRequestJson(request:Request,maxBytes:number){
 try{return await readStrictJson(request,maxBytes,{timeoutMs:8000,signal:request.signal})}
 catch(error){
  if(error instanceof Error&&['too_large','body_incomplete'].includes(error.message))throw error
  if(request.signal.aborted||(error instanceof DOMException&&error.name==='TimeoutError'))throw new Error('body_incomplete')
  throw new Error('invalid_json')
 }
}
export function godRequestJsonFailure(error:unknown){
 const reason=error instanceof Error?error.message:''
 return reason==='too_large'?{status:413,copy:'Aanvraag te groot.'}:
  reason==='body_incomplete'?{status:408,copy:'Aanvraag niet volledig ontvangen. Probeer opnieuw.'}:
   {status:400,copy:'Ongeldige aanvraag.'}
}
