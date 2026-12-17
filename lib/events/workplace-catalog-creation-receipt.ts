import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

import {workplaceCatalogUnconfirmedCopy as messages} from './workplace-catalog-creation-copy.ts'

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const rejected=new Set(['P0001','42501','23503','23505','23514'])
export class WorkplaceCatalogCreationUnconfirmed extends Error{
 constructor(){super(messages.nl,{cause:'workplace_catalog_creation_unconfirmed'});this.name='WorkplaceCatalogCreationUnconfirmed'}
}

type CatalogWrite=(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>
type ReceiptOptions={signal?:AbortSignal;budget?:number}
async function confirmCatalogReceipt<T>(
 write:CatalogWrite, matches:(data:unknown)=>data is T,{signal,budget=8000}:ReceiptOptions,
){
 try{
  const {data,error}=await withRequestDeadline(budget,write,signal)
  if(error===null&&matches(data))return {data}
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return null
 }catch{/* A transport interruption never confirms the write or its rejection. */}
 throw new WorkplaceCatalogCreationUnconfirmed()
}

export async function confirmWorkplaceCatalogCreation(write:CatalogWrite,options:ReceiptOptions={}){
 const result=await confirmCatalogReceipt(write,(data):data is string=>
  typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000',options)
 return result?.data??null
}

export async function confirmWorkplaceCatalogUpdate(write:CatalogWrite,options:ReceiptOptions={}){
 return Boolean(await confirmCatalogReceipt(write,(data):data is null=>data===null,options))
}

export function workplaceCatalogCreationUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'workplace_catalog_creation_unconfirmed',error:messages[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
