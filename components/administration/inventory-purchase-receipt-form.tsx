'use client'

import {useActionState,useState} from 'react'
import {inventoryPurchaseQuantity} from '@/lib/administration/inventory-purchase-input'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:['De voorraadboeking is niet bevestigd. Controleer de inventaris vóór je opnieuw probeert.','Bevestig dezelfde ontvangst opnieuw','Ontvangst geboekt.','Ontvangst geweigerd. Controleer de factuur en het resterende aantal.','Voorraad boeken…'],
 fr:['La réception n’est pas confirmée. Vérifiez le stock avant de réessayer.','Reconfirmer la même réception','Réception enregistrée.','Réception refusée. Vérifiez la facture et la quantité restante.','Enregistrement…'],
 en:['The receipt is unconfirmed. Check inventory before trying again.','Reconfirm the same receipt','Receipt recorded.','Receipt declined. Check the invoice and remaining quantity.','Saving stock…'],
 de:['Der Eingang ist nicht bestätigt. Prüfe den Bestand, bevor du es erneut versuchst.','Denselben Wareneingang erneut bestätigen','Wareneingang gebucht.','Eingang abgelehnt. Prüfe die Rechnung und die Restmenge.','Bestand buchen…'],
} as const
type Draft={request:string;item:string;quantity:string}
type State={kind:'ready'|'saved'|'rejected'|'unknown';draft?:Draft}

export function InventoryPurchaseReceiptForm({receiveAction,request,line,options,max,locale,labels}:{
 receiveAction:(form:FormData)=>Promise<void>;request:string;line:string;max:number;locale:SupportedUiLocale
 options:readonly {id:string;name:string}[];labels:{item:string;quantity:string;receive:string}
}){
 const [item,setItem]=useState(options[0]?.id??'')
 const [quantity,setQuantity]=useState('1')
 const [state,submit,pending]=useActionState<State,FormData>(async(previous)=>{
  if(previous.kind==='saved')return previous
  const draft=previous.kind==='unknown'&&previous.draft?previous.draft:{request,item,quantity}
  const units=inventoryPurchaseQuantity(draft.quantity)
  if(previous.kind!=='unknown'&&(units===null||units>max))return {kind:'rejected'}
  const form=new FormData()
  for(const [name,value] of Object.entries({...draft,line}))form.set(name,value)
  try{
   await receiveAction(form)
   return {kind:'saved'}
  }catch(error){
   if(error instanceof Error&&error.cause==='platform_operation_rejected')return {kind:'rejected'}
   return {kind:'unknown',draft}
  }
 },{kind:'ready'})
 const [unknown,retry,saved,rejected,saving]=copy[locale]
 if(state.kind==='saved')return <p role="status" className="mt-2 text-sm">{saved}</p>
 return <form action={submit} className="mt-2 flex flex-wrap items-end gap-3">
  <label className="grid gap-1 text-sm">{labels.item}<select required name="item" value={item} disabled={pending||state.kind==='unknown'} onChange={event=>setItem(event.target.value)} className="rounded-lg border bg-background p-2">{options.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}</select></label>
  <label className="grid gap-1 text-sm">{labels.quantity}<input required type="number" min={1} max={max} value={quantity} disabled={pending||state.kind==='unknown'} onChange={event=>setQuantity(event.target.value)} name="quantity" className="w-28 rounded-lg border bg-background p-2"/></label>
  <button type="submit" disabled={pending} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">{pending?saving:state.kind==='unknown'?retry:labels.receive}</button>
  {state.kind==='unknown'&&<p role="alert" className="basis-full text-sm text-amber-500">{unknown}</p>}
  {state.kind==='rejected'&&<p role="alert" className="basis-full text-sm text-amber-500">{rejected}</p>}
 </form>
}
