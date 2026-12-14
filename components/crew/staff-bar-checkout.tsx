'use client'

import {useEffect,useRef} from 'react'
import {PaperBarRegister,type BarOrder} from './paper-bar-register'
import {StaffBarReceiptDetails} from './staff-register-receipt-details'
import {useStaffRegister,type StaffRegisterProps} from './use-staff-register'
import {staffRegisterPhotoUrl} from '../../lib/venue/staff-register-photo'
import {StaffUnbookedResolution} from './staff-unbooked-resolution'
import {StaffInterruptedTender} from './staff-interrupted-tender'

type Props=StaffRegisterProps<'bar'>&{locale:keyof typeof copy}
const copy={
 nl:['Kassa Drank','Kassa controleren…','De kassa van deze werkplek kon niet worden bevestigd.','De vorige afrekening is niet bevestigd. Controleer het ontvangstbewijs; reken niet opnieuw af.','Opnieuw controleren','Ontvangst geboekt','Ontvangstbewijs','Volgende bestelling'],
 en:['Drinks register','Checking register…','This workplace register could not be confirmed.','The previous checkout is unconfirmed. Check the receipt; do not check out again.','Check again','Checkout recorded','Receipt','Next order'],
 fr:['Caisse boissons','Vérification de la caisse…','La caisse de ce poste n’a pas pu être confirmée.','L’encaissement précédent n’est pas confirmé. Vérifiez le reçu sans encaisser à nouveau.','Vérifier à nouveau','Encaissement enregistré','Reçu','Commande suivante'],
 de:['Getränkekasse','Kasse wird geprüft…','Die Kasse dieses Arbeitsplatzes konnte nicht bestätigt werden.','Die vorige Buchung ist unbestätigt. Prüfe den Beleg, ohne erneut abzurechnen.','Erneut prüfen','Buchung erfasst','Beleg','Nächste Bestellung'],
} as const

/** Shared operator view. An authorized host must supply exact signed scope
 * and its own transport; this module exposes no server or payment operation. */
export function StaffBarCheckout(props:Props){
 const {scope,actorId}=props
 return <BarSession key={[actorId,scope.eventId,scope.workplaceId,scope.workSessionId].join(':')} {...props}/>
}

function BarSession(props:Props){
 const {locale}=props
 const {state,busy,retry:checkReceipt,verifyCatalogue,releaseTender,resolveInterruptedTender,submit,next:nextOrder,closeUnbooked}=useStaffRegister(props,receipt=>Boolean(receipt.barSummary))
 const [title,checking,unavailable,uncertain,retry,recorded,receiptLabel,next]=copy[locale]
 const heading=useRef<HTMLHeadingElement>(null)
 const receiptStatus=useRef<HTMLParagraphElement>(null)
 const checkoutFocus=useRef<Element|null>(null)
 useEffect(()=>{
  if(state.kind!=='confirmed')return
  const source=checkoutFocus.current
  checkoutFocus.current=null
  if(source&&!source.isConnected&&source.ownerDocument.activeElement===source.ownerDocument.body)
   receiptStatus.current?.focus()
 },[state.kind])

 function submitBar(order:BarOrder){
  const active=heading.current?.ownerDocument.activeElement
  checkoutFocus.current=active&&heading.current?.parentElement?.contains(active)?active:null
  return submit({station:'bar',receivedHalfUnits:2*order.collected,receivedHalfPieces:order.receivedHalfPieces,
   tiles:order.lines.map(line=>({tileId:line.productId,quantity:line.quantity,unitVouchers:line.price})),...(order.ecoCup?{ecoCup:order.ecoCup}:{})})
 }

 return <section aria-label={title} aria-busy={busy} className="space-y-3">
  <h2 ref={heading} tabIndex={-1} className="text-xl font-black">{title}</h2>
  {state.kind==='checking'&&<p role="status">{checking}</p>}
  {state.kind==='tender-recovery'&&<StaffInterruptedTender locale={locale} paper={true} busy={busy} resolve={resolveInterruptedTender}/>}
  {(state.kind==='unavailable'||state.kind==='uncertain'||state.kind==='previous-session'||state.kind==='previous-session-closeable')&&<><p role="alert">{state.kind==='unavailable'?unavailable:uncertain}</p>
   <button type="button" disabled={busy} onClick={()=>void checkReceipt()}>{retry}</button></>}
  {(state.kind==='uncertain'||state.kind==='closed-unbooked'||state.kind==='previous-session'||state.kind==='previous-session-closeable')&&<StaffUnbookedResolution locale={locale}
   closed={state.kind==='closed-unbooked'} previousShift={state.kind==='previous-session'} previousShiftCloseable={state.kind==='previous-session-closeable'} busy={busy} close={closeUnbooked} next={()=>void nextOrder()}/>}
  {state.kind==='ready'&&<PaperBarRegister locale={locale} voucherPolicy={state.catalogue.tariff}
   products={state.catalogue.tiles.map(tile=>({id:tile.id,name:tile.name,color:tile.color??undefined,menu:tile.menu,vouchers:tile.price,available:tile.available,imageSrc:tile.hasPhoto?staffRegisterPhotoUrl(props.scope,tile.id):undefined}))}
   checkVouchers={(lines,policy)=>verifyCatalogue(latest=>Boolean(policy&&
    latest.tariff.allowHalf===policy.allowHalf&&latest.tariff.vouchersPerStrip===policy.vouchersPerStrip&&
    latest.tariff.ecoCup?.revision===policy.ecoCup?.revision&&latest.tariff.ecoCup?.unitHalfUnits===policy.ecoCup?.unitHalfUnits&&
    lines.every(line=>latest.tiles.some(tile=>tile.id===line.productId&&tile.price===line.price&&tile.available>=line.quantity&&
     state.catalogue.tiles.some(original=>original.id===tile.id&&original.menu===tile.menu)))))}
   releaseTender={releaseTender} recordOrder={submitBar}/>}
  {state.kind==='confirmed'&&<><p ref={receiptStatus} tabIndex={-1} role="status">{recorded}</p>
   <p>{receiptLabel}: <output data-staff-bar-receipt>{state.receipt.receiptId}</output></p>
   {state.receipt.barSummary&&<StaffBarReceiptDetails locale={locale} receipt={state.receipt.barSummary}/>}
   <button type="button" disabled={busy} onClick={()=>{heading.current?.focus();void nextOrder()}}>{next}</button></>}
 </section>
}
