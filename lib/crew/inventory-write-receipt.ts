import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

export const inventoryWriteUnconfirmedCopy={
 nl:'Opslaan is niet bevestigd. Controleer de inventaris voordat je opnieuw opslaat.',
 fr:'L’enregistrement n’est pas confirmé. Vérifiez l’inventaire avant de réessayer.',
 en:'Saving was not confirmed. Check the inventory before trying again.',
 de:'Das Speichern ist nicht bestätigt. Prüfe den Bestand, bevor du es erneut versuchst.',
} as const
export const inventoryAccessUnavailableCopy={
 nl:'De toegang kon niet worden gecontroleerd. Er is niets opgeslagen. Probeer opnieuw.',
 fr:'L’accès n’a pas pu être vérifié. Rien n’a été enregistré. Réessayez.',
 en:'Access could not be verified. Nothing was saved. Try again.',
 de:'Der Zugriff konnte nicht geprüft werden. Es wurde nichts gespeichert. Versuche es erneut.',
} as const
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const rejected=new Set(['P0001','42501','23503','23505','23514'])
export class InventoryWriteUnconfirmed extends Error{
 constructor(){super(inventoryWriteUnconfirmedCopy.nl,{cause:'inventory_write_unconfirmed'});this.name='InventoryWriteUnconfirmed'}
}

type StockWrite=(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>
async function confirmStockReceipt<T>(
 write:StockWrite, match:(data:unknown)=>data is T,signal?:AbortSignal,
){
 try{
  const {data,error}=await withRequestDeadline(8000,write,signal)
  if(error===null&&match(data))return {data}
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return null
 }catch{/* An uncertain write must not trigger another stock movement. */}
 throw new InventoryWriteUnconfirmed()
}

export async function confirmInventoryWrite(write:StockWrite,signal?:AbortSignal){
 const receipt=await confirmStockReceipt(write,(data):data is string=>
  typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000',signal)
 return receipt?.data??null
}

export async function confirmVoidInventoryWrite(write:StockWrite,signal?:AbortSignal){
 return Boolean(await confirmStockReceipt(write,(data):data is null=>data===null,signal))
}

// These PostgREST functions return void. Anything but a confirmed null
// response is ambiguous; never repeat a movement after losing its response.
export const requiresVoidInventoryReceipt=(rpc:string)=>rpc==='upt_set_inventory_asset_details'||rpc==='upt_cancel_inventory_settlement'||
 rpc==='upt_report_workplace_inventory_condition'||rpc==='upt_restock_inventory_item'||rpc==='upt_restore_inventory_quantity'||
 rpc==='upt_settle_inventory_issue'||rpc==='upt_decide_inventory_settlement'

export const requiresInventoryWriteReceipt=(rpc:string)=>rpc==='upt_create_inventory_item'||
 rpc==='upt_issue_inventory'||rpc==='upt_request_inventory_settlement'

export function inventoryWriteUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'inventory_write_unconfirmed',error:inventoryWriteUnconfirmedCopy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
