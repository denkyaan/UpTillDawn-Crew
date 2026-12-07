'use client'

import {MerchTileRegister,type MerchOrder} from './paper-bar-register'
import {useStaffRegister,type StaffRegisterProps} from './use-staff-register'
import {staffRegisterPhotoUrl} from '../../lib/venue/staff-register-photo'
import {StaffUnbookedResolution} from './staff-unbooked-resolution'

const copy={
 nl:['Kassa Merch','Kassa controleren…','Deze kassa is niet bevestigd.','De vorige afrekening is niet bevestigd. Controleer het ontvangstbewijs; reken niet opnieuw af.','Opnieuw controleren','Ontvangst geboekt','Ontvangstbewijs','Volgende bestelling','Oorspronkelijk bedrag','Cash ontvangen','In deze kassa is alleen cash beschikbaar.'],
 en:['Merch register','Checking register…','This register could not be confirmed.','The previous checkout is unconfirmed. Check the receipt; do not check out again.','Check again','Checkout recorded','Receipt','Next order','Original amount','Cash received','Only cash is available at this register.'],
 fr:['Caisse merchandising','Vérification de la caisse…','Cette caisse n’a pas pu être confirmée.','L’encaissement précédent n’est pas confirmé. Vérifiez le reçu sans encaisser à nouveau.','Vérifier à nouveau','Encaissement enregistré','Reçu','Commande suivante','Montant d’origine','Espèces reçues','Cette caisse accepte uniquement les espèces.'],
 de:['Merch-Kasse','Kasse wird geprüft…','Diese Kasse konnte nicht bestätigt werden.','Die vorige Buchung ist unbestätigt. Prüfe den Beleg, ohne erneut abzurechnen.','Erneut prüfen','Buchung erfasst','Beleg','Nächste Bestellung','Ursprünglicher Betrag','Bar erhalten','An dieser Kasse ist nur Barzahlung verfügbar.'],
} as const
type Props=StaffRegisterProps<'merch'>&{locale:keyof typeof copy}

/** No provider is connected by this view. Only a signed host can confirm cash. */
export function StaffMerchCheckout(props:Props){
 const {scope,actorId}=props
 return <MerchSession key={[actorId,scope.eventId,scope.workplaceId,scope.workSessionId].join(':')} {...props}/>
}

function MerchSession(props:Props){
 const {locale}=props
 const {state,busy,retry,submit,next,closeUnbooked}=useStaffRegister(props,receipt=>Boolean(receipt.merchSummary))
 const [title,checking,unavailable,uncertain,recheck,recorded,receiptLabel,nextLabel,gross,cash,cashOnly]=copy[locale]
 const euros=new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-IE',de:'de-BE'}[locale],{style:'currency',currency:'EUR'})
 const receipt=state.kind==='confirmed'?state.receipt.merchSummary:null
 function submitMerch(order:MerchOrder){
  if(order.tender!=='cash')return Promise.resolve(false)
  return submit({station:'merch',receivedCents:order.totalCents,
   tiles:order.lines.map(line=>({tileId:line.productId,quantity:line.quantity}))})
 }
 return <section aria-label={title} aria-busy={busy} className="space-y-3">
  <h2 className="text-xl font-black">{title}</h2>
  {state.kind==='checking'&&<p role="status">{checking}</p>}
  {(state.kind==='unavailable'||state.kind==='uncertain')&&<><p role="alert">{state.kind==='unavailable'?unavailable:uncertain}</p>
   <button type="button" disabled={busy} onClick={()=>void retry()}>{recheck}</button></>}
  {(state.kind==='uncertain'||state.kind==='closed-unbooked')&&<StaffUnbookedResolution locale={locale}
   closed={state.kind==='closed-unbooked'} busy={busy} close={closeUnbooked} next={()=>void next()}/>}
  {state.kind==='ready'&&<><p>{cashOnly}</p><MerchTileRegister locale={locale} cashOnly
   products={state.catalogue.tiles.map(tile=>({id:tile.id,name:tile.name,color:tile.color??undefined,menu:tile.menu,priceCents:tile.price,available:tile.available,imageSrc:tile.hasPhoto?staffRegisterPhotoUrl(props.scope,tile.id):undefined}))}
   recordOrder={submitMerch}/></>}
  {receipt&&state.kind==='confirmed'&&<>
   <p role="status">{recorded}</p>
   <p>{receiptLabel}: <output data-staff-merch-receipt>{state.receipt.receiptId}</output></p>
   <ul data-staff-merch-lines>{receipt.lines.map(line=><li key={line.tileId}>{line.quantity}× {line.label}</li>)}</ul>
   <p>{gross}: <output data-staff-merch-gross>{euros.format(receipt.grossCents/100)}</output></p>
   <p>{cash}: <output data-staff-merch-cash>{euros.format(receipt.cashCents/100)}</output></p>
   <button type="button" disabled={busy} onClick={()=>void next()}>{nextLabel}</button>
  </>}
 </section>
}
