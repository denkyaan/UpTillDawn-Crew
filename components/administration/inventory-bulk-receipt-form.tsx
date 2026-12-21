'use client'

import {useActionState,useState} from 'react'
import {receiveAdminInventoryBatch,type BulkReceiptState} from '@/lib/actions/admin-inventory-batch'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import type {InventoryReceiptProposal} from '@/lib/administration/inventory-receipt-matching'

const copy={
 nl:{review:'Controleer elke materiaalnaam en hoeveelheid vóór de voorraadboeking.',confirm:'Ik heb de voorstellen gecontroleerd en keur deze ontvangst goed.',submit:'Alle voorgestelde materialen ontvangen',loading:'Voorraad boeken…',done:'Ontvangen regels',invalid:'Ongeldige aanvraag of bevestiging ontbreekt.',rejected:'Ontvangst geweigerd. Controleer resterende aantallen en factuurstatus; de transactie is teruggedraaid.',denied:'Alleen Admin kan ontvangsten boeken.'},
 fr:{review:'Vérifiez chaque article et quantité avant de mettre le stock à jour.',confirm:'J’ai vérifié les lignes et j’approuve cette réception.',submit:'Réceptionner tous les articles proposés',loading:'Enregistrement…',done:'Lignes reçues',invalid:'Demande invalide ou confirmation manquante.',rejected:'Réception refusée. Vérifiez les quantités et la facture; la transaction a été annulée.',denied:'Seul Admin peut enregistrer les réceptions.'},
 en:{review:'Check each item and quantity before changing inventory.',confirm:'I checked the suggestions and approve this receipt.',submit:'Receive all suggested items',loading:'Saving stock…',done:'Received lines',invalid:'Invalid request or missing confirmation.',rejected:'Receipt rejected. Check the remaining quantities and invoice approval; the transaction was rolled back.',denied:'Only Admin can post inventory receipts.'},
 de:{review:'Alle Artikel und Mengen vor der Lagerbuchung prüfen.',confirm:'Ich habe die Vorschläge geprüft und genehmige den Wareneingang.',submit:'Alle vorgeschlagenen Artikel übernehmen',loading:'Bestand buchen…',done:'Erhaltene Positionen',invalid:'Ungültige Anfrage oder Bestätigung fehlt.',rejected:'Wareneingang abgelehnt. Mengen und Rechnung prüfen; die Transaktion wurde zurückgesetzt.',denied:'Nur Admin darf Wareneingänge buchen.'},
} as const

const recovery={
 nl:['De voorraadboeking is niet bevestigd. Controleer eerst of deze ontvangst al geboekt is.','Ontvangst controleren','Nog geen boeking aangetroffen. Je kunt exact dezelfde ontvangst opnieuw bevestigen. Die kan maar één keer worden geboekt.','Bevestig dezelfde ontvangst opnieuw'],
 en:['The stock update is unconfirmed. First check whether this receipt was already posted.','Check receipt','No booking has been found yet. You can reconfirm the exact same receipt. It can only be posted once.','Reconfirm the same receipt'],
 fr:['La mise à jour du stock n’est pas confirmée. Vérifiez d’abord si cette réception a été enregistrée.','Vérifier la réception','Aucune écriture trouvée pour le moment. Vous pouvez reconfirmer cette même réception. Elle ne peut être enregistrée qu’une fois.','Reconfirmer la même réception'],
 de:['Die Bestandsbuchung ist nicht bestätigt. Prüfe zuerst, ob dieser Wareneingang bereits gebucht wurde.','Wareneingang prüfen','Noch keine Buchung gefunden. Du kannst denselben Wareneingang erneut bestätigen. Er wird höchstens einmal gebucht.','Denselben Wareneingang erneut bestätigen'],
} as const

const refreshSuggestions={
 nl:'Voorstellen vernieuwen',
 fr:'Actualiser les suggestions',
 en:'Refresh suggestions',
 de:'Vorschläge aktualisieren',
} as const

export function InventoryBulkReceiptForm({
 request,document:invoiceId,proposals,locale,
}:{request:string;document:string;proposals:readonly InventoryReceiptProposal[];locale:SupportedUiLocale}){
 // Keep the original request and lines even if a refresh brings new props
 // while this form is resolving a possibly committed receipt.
 const [batch]=useState(()=>({request,invoiceId,rows:JSON.stringify(proposals.map(row=>({line:row.line,item:row.item,quantity:row.quantity}))),proposals}))
 const [state,action,pending]=useActionState<BulkReceiptState,FormData>(async(previous,form)=>{
  const check=form.get('intent')==='check'
  if(previous.ok||previous.code==='rejected'||previous.code==='unknown'&&!check)return previous
  form.set('request',batch.request)
  form.set('document',batch.invoiceId)
  form.set('rows',batch.rows)
  try{
   const next=await receiveAdminInventoryBatch(previous,form)
   // Never interpret a partial gateway response as a rejection or success.
   if(next?.ok===true&&next.code===null&&next.count===batch.proposals.length)return next
   if(next?.ok===false&&next.count===0&&
    (check?next.code==='not_found':next.code!==null&&['invalid','rejected','denied','unknown'].includes(next.code)))return next
   return {ok:false,count:0,code:'unknown'}
  }catch{return {ok:false,count:0,code:'unknown'}}
 },{ok:false,count:0,code:null})
 const t=copy[locale]
 const [unconfirmed,checkReceipt,notFound,reconfirm]=recovery[locale]
 return <form action={action} className="space-y-3" data-bulk-inventory-receipt>
  <p className="text-xs text-muted-foreground">{t.review}</p>
  <ul className="divide-y text-sm">{batch.proposals.map(row=><li key={row.line}
   className="flex flex-wrap justify-between gap-2 py-2">
   <span>{row.description} → {row.itemName}</span>
   <b>{row.quantity}</b>
  </li>)}</ul>
  {!state.ok&&state.code!=='unknown'&&state.code!=='rejected'&&<>
   <label className="flex items-start gap-2 text-sm">
    <input type="checkbox" name="confirm" value="yes" required className="mt-1"/>
    <span>{t.confirm}</span>
   </label>
   <button type="submit" disabled={pending}
    className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
    {state.code==='not_found'?(pending?t.loading:reconfirm):(pending?t.loading:t.submit)}
   </button>
  </>}
  {(state.ok||state.code==='rejected')&&<a href="" className="text-sm underline">{refreshSuggestions[locale]}</a>}
  {state.ok&&<p role="status" aria-live="polite" className="text-sm text-emerald-500">{t.done}: {state.count}</p>}
  {state.code==='unknown'&&<p role="alert" className="text-sm text-amber-500">{unconfirmed}</p>}
  {state.code==='not_found'&&<p role="status" className="text-sm text-amber-500">{notFound}</p>}
  {(state.code==='unknown'||state.code==='not_found')&&<button type="submit" name="intent" value="check"
   formNoValidate disabled={pending} className="text-sm underline">{checkReceipt}</button>}
  {state.code&&state.code!=='unknown'&&state.code!=='not_found'&&<p role="alert" aria-live="assertive" className="text-sm text-amber-500">{t[state.code]}</p>}
 </form>
}
