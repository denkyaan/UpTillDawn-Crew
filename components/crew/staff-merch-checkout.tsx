'use client'

import {MerchTileRegister,type MerchOrder} from './paper-bar-register'
import {useStaffRegister,type StaffRegisterProps} from './use-staff-register'
import {staffRegisterPhotoUrl} from '../../lib/venue/staff-register-photo'
import {StaffMerchReceiptDetails} from './staff-register-receipt-details'
import {StaffUnbookedResolution} from './staff-unbooked-resolution'
import {StaffInterruptedTender} from './staff-interrupted-tender'

const copy={
 nl:['Kassa Merch','Kassa controleren…','Deze kassa is niet bevestigd.','De vorige afrekening is niet bevestigd. Controleer het ontvangstbewijs; reken niet opnieuw af.','Opnieuw controleren','Ontvangst geboekt','Ontvangstbewijs','Volgende bestelling','In deze kassa is alleen cash beschikbaar.'],
 en:['Merch register','Checking register…','This register could not be confirmed.','The previous checkout is unconfirmed. Check the receipt; do not check out again.','Check again','Checkout recorded','Receipt','Next order','Only cash is available at this register.'],
 fr:['Caisse merchandising','Vérification de la caisse…','Cette caisse n’a pas pu être confirmée.','L’encaissement précédent n’est pas confirmé. Vérifiez le reçu sans encaisser à nouveau.','Vérifier à nouveau','Encaissement enregistré','Reçu','Commande suivante','Cette caisse accepte uniquement les espèces.'],
 de:['Merch-Kasse','Kasse wird geprüft…','Diese Kasse konnte nicht bestätigt werden.','Die vorige Buchung ist unbestätigt. Prüfe den Beleg, ohne erneut abzurechnen.','Erneut prüfen','Buchung erfasst','Beleg','Nächste Bestellung','An dieser Kasse ist nur Barzahlung verfügbar.'],
} as const
type Props=StaffRegisterProps<'merch'>&{locale:keyof typeof copy}

/** No provider is connected by this view. Only a signed host can confirm cash. */
export function StaffMerchCheckout(props:Props){
 const {scope,actorId}=props
 return <MerchSession key={[actorId,scope.eventId,scope.workplaceId,scope.workSessionId].join(':')} {...props}/>
}

function MerchSession(props:Props){
 const {locale}=props
 const {state,busy,retry,verifyCatalogue,releaseTender,resolveInterruptedTender,submit,next,closeUnbooked}=useStaffRegister(props,receipt=>Boolean(receipt.merchSummary))
 const [title,checking,unavailable,uncertain,recheck,recorded,receiptLabel,nextLabel,cashOnly]=copy[locale]
 const receipt=state.kind==='confirmed'?state.receipt.merchSummary:null
 function submitMerch(order:MerchOrder){
  if(order.tender!=='cash')return Promise.resolve(false)
  return submit({station:'merch',receivedCents:order.totalCents,
   tiles:order.lines.map(line=>({tileId:line.productId,quantity:line.quantity,unitCents:line.price}))})
 }
 return <section aria-label={title} aria-busy={busy} className="space-y-3">
  <h2 className="text-xl font-black">{title}</h2>
  {state.kind==='checking'&&<p role="status">{checking}</p>}
  {state.kind==='tender-recovery'&&<StaffInterruptedTender locale={locale} paper={false} busy={busy} resolve={resolveInterruptedTender}/>}
  {(state.kind==='unavailable'||state.kind==='uncertain'||state.kind==='previous-session'||state.kind==='previous-session-closeable')&&<><p role="alert">{state.kind==='unavailable'?unavailable:uncertain}</p>
   <button type="button" disabled={busy} onClick={()=>void retry()}>{recheck}</button></>}
  {(state.kind==='uncertain'||state.kind==='closed-unbooked'||state.kind==='previous-session'||state.kind==='previous-session-closeable')&&<StaffUnbookedResolution locale={locale}
   closed={state.kind==='closed-unbooked'} previousShift={state.kind==='previous-session'} previousShiftCloseable={state.kind==='previous-session-closeable'} busy={busy} close={closeUnbooked} next={()=>void next()}/>}
  {state.kind==='ready'&&<><p>{cashOnly}</p><MerchTileRegister locale={locale} cashOnly
   products={state.catalogue.tiles.map(tile=>({id:tile.id,name:tile.name,color:tile.color??undefined,menu:tile.menu,priceCents:tile.price,available:tile.available,imageSrc:tile.hasPhoto?staffRegisterPhotoUrl(props.scope,tile.id):undefined}))}
   checkCash={lines=>verifyCatalogue(latest=>lines.every(line=>latest.tiles.some(tile=>
    tile.id===line.productId&&tile.price===line.price&&tile.available>=line.quantity)))}
   releaseTender={releaseTender} recordOrder={submitMerch}/></>}
  {receipt&&state.kind==='confirmed'&&<>
   <p role="status">{recorded}</p>
   <p>{receiptLabel}: <output data-staff-merch-receipt>{state.receipt.receiptId}</output></p>
   <StaffMerchReceiptDetails locale={locale} receipt={receipt}/>
   <button type="button" disabled={busy} onClick={()=>void next()}>{nextLabel}</button>
  </>}
 </section>
}
