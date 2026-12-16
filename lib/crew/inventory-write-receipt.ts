import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const messages={
 nl:'Opslaan is niet bevestigd. Controleer de inventaris voordat je opnieuw opslaat.',
 fr:'L’enregistrement n’est pas confirmé. Vérifiez l’inventaire avant de réessayer.',
 en:'Saving was not confirmed. Check the inventory before trying again.',
 de:'Das Speichern ist nicht bestätigt. Prüfe den Bestand, bevor du es erneut versuchst.',
} as const
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const rejected=new Set(['P0001','42501','23503','23505','23514'])
export class InventoryWriteUnconfirmed extends Error{
 constructor(){super(messages.nl,{cause:'inventory_write_unconfirmed'});this.name='InventoryWriteUnconfirmed'}
}

export async function confirmInventoryWrite(
 write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,signal?:AbortSignal,
){
 try{
  const {data,error}=await withRequestDeadline(8000,write,signal)
  if(!error&&typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000')return data
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return null
 }catch{/* An uncertain write must not trigger another stock movement. */}
 throw new InventoryWriteUnconfirmed()
}

export const requiresInventoryWriteReceipt=(rpc:string)=>rpc==='upt_create_inventory_item'||
 rpc==='upt_issue_inventory'||rpc==='upt_request_inventory_settlement'

export function inventoryWriteUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'inventory_write_unconfirmed',error:messages[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
