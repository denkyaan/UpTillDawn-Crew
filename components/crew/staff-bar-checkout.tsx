'use client'

import {PaperBarRegister,type BarOrder} from './paper-bar-register'
import {voucherHandout} from '../../lib/venue/voucher-handout'
import {useStaffRegister,type StaffRegisterProps} from './use-staff-register'
import {staffRegisterPhotoUrl} from '../../lib/venue/staff-register-photo'
import {StaffUnbookedResolution} from './staff-unbooked-resolution'

type Props=StaffRegisterProps<'bar'>&{locale:keyof typeof copy}
const copy={
 nl:['Kassa Drank','Kassa controleren…','De kassa van deze werkplek kon niet worden bevestigd.','De vorige afrekening is niet bevestigd. Controleer het ontvangstbewijs; reken niet opnieuw af.','Opnieuw controleren','Ontvangst geboekt','Ontvangstbewijs','Volgende bestelling','Totaal ontvangen'],
 en:['Drinks register','Checking register…','This workplace register could not be confirmed.','The previous checkout is unconfirmed. Check the receipt; do not check out again.','Check again','Checkout recorded','Receipt','Next order','Total received'],
 fr:['Caisse boissons','Vérification de la caisse…','La caisse de ce poste n’a pas pu être confirmée.','L’encaissement précédent n’est pas confirmé. Vérifiez le reçu sans encaisser à nouveau.','Vérifier à nouveau','Encaissement enregistré','Reçu','Commande suivante','Total reçu'],
 de:['Getränkekasse','Kasse wird geprüft…','Die Kasse dieses Arbeitsplatzes konnte nicht bestätigt werden.','Die vorige Buchung ist unbestätigt. Prüfe den Beleg, ohne erneut abzurechnen.','Erneut prüfen','Buchung erfasst','Beleg','Nächste Bestellung','Insgesamt erhalten'],
} as const

const cupReceipt={
 nl:['Bekerwaarborg','Ingeleverde bekers of eco-tokens'],en:['Cup deposit','Returned cups or eco tokens'],
 fr:['Consigne des gobelets','Gobelets ou jetons éco rendus'],de:['Becherpfand','Zurückgegebene Becher oder Öko-Token'],
} as const
const physicalHalves={
 nl:['Ingeleverde halve bonnen','Niet bewaard op deze bon'],
 en:['Physical half vouchers received','Not stored on this receipt'],
 fr:['Demi-tickets physiques reçus','Non conservé sur ce reçu'],
 de:['Physische halbe Bons erhalten','Auf diesem Beleg nicht gespeichert'],
} as const

/** Shared operator view. An authorized host must supply exact signed scope
 * and its own transport; this module exposes no server or payment operation. */
export function StaffBarCheckout(props:Props){
 const {scope,actorId}=props
 return <BarSession key={[actorId,scope.eventId,scope.workplaceId,scope.workSessionId].join(':')} {...props}/>
}

function BarSession(props:Props){
 const {locale}=props
 const {state,busy,retry:checkReceipt,submit,next:nextOrder,closeUnbooked}=useStaffRegister(props,receipt=>Boolean(receipt.barSummary))
 const [title,checking,unavailable,uncertain,retry,recorded,receiptLabel,next,totalLabel]=copy[locale]

 function submitBar(order:BarOrder){
  return submit({station:'bar',receivedHalfUnits:2*order.collected,receivedHalfPieces:order.receivedHalfPieces,
   tiles:order.lines.map(line=>({tileId:line.productId,quantity:line.quantity})),...(order.ecoCup?{ecoCup:order.ecoCup}:{})})
 }

 return <section aria-label={title} aria-busy={busy} className="space-y-3">
  <h2 className="text-xl font-black">{title}</h2>
  {state.kind==='checking'&&<p role="status">{checking}</p>}
  {(state.kind==='unavailable'||state.kind==='uncertain')&&<><p role="alert">{state.kind==='unavailable'?unavailable:uncertain}</p>
   <button type="button" disabled={busy} onClick={()=>void checkReceipt()}>{retry}</button></>}
  {(state.kind==='uncertain'||state.kind==='closed-unbooked')&&<StaffUnbookedResolution locale={locale}
   closed={state.kind==='closed-unbooked'} busy={busy} close={closeUnbooked} next={()=>void nextOrder()}/>}
  {state.kind==='ready'&&<PaperBarRegister locale={locale} voucherPolicy={state.catalogue.tariff}
   products={state.catalogue.tiles.map(tile=>({id:tile.id,name:tile.name,color:tile.color??undefined,menu:tile.menu,vouchers:tile.price,available:tile.available,imageSrc:tile.hasPhoto?staffRegisterPhotoUrl(props.scope,tile.id):undefined}))}
   recordOrder={submitBar}/>}
  {state.kind==='confirmed'&&<><p role="status">{recorded}</p>
   <p>{receiptLabel}: <output data-staff-bar-receipt>{state.receipt.receiptId}</output></p>
   {state.receipt.barSummary&&<>
    <ul data-staff-bar-lines>{state.receipt.barSummary.lines.map(line=><li key={line.tileId}>{line.quantity}× {line.label}</li>)}</ul>
    {state.receipt.barSummary.ecoCup&&<dl data-staff-bar-eco>
     <dt>{cupReceipt[locale][0]}</dt><dd>{voucherHandout(locale,state.receipt.barSummary.ecoCup.eligible*state.receipt.barSummary.ecoCup.unitHalfUnits/2)}</dd>
     <dt>{cupReceipt[locale][1]}</dt><dd>{state.receipt.barSummary.ecoCup.returned} · {voucherHandout(locale,state.receipt.barSummary.ecoCup.returned*state.receipt.barSummary.ecoCup.unitHalfUnits/2)}</dd>
    </dl>}
    <p>{totalLabel}: <output data-staff-bar-total>{voucherHandout(locale,state.receipt.barSummary.receivedHalfUnits/2)}</output></p>
    <p>{physicalHalves[locale][0]}: <output data-staff-bar-half-pieces>
     {state.receipt.barSummary.receivedHalfPieces??physicalHalves[locale][1]}
    </output></p>
   </>}
   <button type="button" disabled={busy} onClick={()=>void nextOrder()}>{next}</button></>}
 </section>
}
