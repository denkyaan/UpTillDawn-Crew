'use client'

import {useId,useRef,useState} from 'react'
import {staffCashReturn} from './staff-cash-return-copy'
import {TokenAmountTile} from './paper-token-register'
import {useStaffRegister,type StaffRegisterProps} from './use-staff-register'
import {useStaffRegisterTenderGuard} from './staff-register-tender-guard'
import {StaffUnbookedResolution} from './staff-unbooked-resolution'
import {StaffInterruptedTender} from './staff-interrupted-tender'
import {changeTokenBasket,tokenBasketFor} from '../../lib/venue/paper-token-register'
import {prepareTokenCashOrder,tokenCashQuote} from '../../lib/venue/token-cash-checkout'
import {voucherHandout} from '../../lib/venue/voucher-handout'
import type {RegisterOrder} from '../../lib/venue/register-checkout-intent'

const copy={
 nl:['Kassa Tokens','Kassa controleren…','Deze kassa is niet bevestigd.','De vorige afrekening is niet bevestigd. Controleer het ontvangstbewijs; reken niet opnieuw af.','Opnieuw controleren','Ontvangst geboekt','Ontvangstbewijs','Volgende bestelling','Tik om op te tellen. Houd ingedrukt of druk op min om af te trekken.','Aantal','Minimum','Totaal','Cash ontvangen','Bonnetjes','Wissen','Afrekenen','Bevestig ontvangen cash','Kies een bedrag voor hele bonnetjes.','Deze bestelling overschrijdt de limiet. Verlaag het aantal.','Dit bedrag ligt onder het minimum.'],
 en:['Tokens register','Checking register…','This register could not be confirmed.','The previous checkout is unconfirmed. Check the receipt; do not check out again.','Check again','Checkout recorded','Receipt','Next order','Tap to add. Hold or press minus to subtract.','Quantity','Minimum','Total','Cash received','Vouchers','Clear','Checkout','Confirm cash received','Choose an amount for whole vouchers.','This order exceeds the limit. Reduce the quantity.','This amount is below the minimum.'],
 fr:['Caisse jetons','Vérification de la caisse…','Cette caisse n’a pas pu être confirmée.','L’encaissement précédent n’est pas confirmé. Vérifiez le reçu sans encaisser à nouveau.','Vérifier à nouveau','Encaissement enregistré','Reçu','Commande suivante','Touchez pour ajouter. Maintenez ou appuyez sur moins pour déduire.','Quantité','Minimum','Total','Espèces reçues','Tickets','Effacer','Encaisser','Confirmer les espèces reçues','Choisissez un montant pour des tickets entiers.','La commande dépasse la limite. Réduisez la quantité.','Ce montant est inférieur au minimum.'],
 de:['Tokenkasse','Kasse wird geprüft…','Diese Kasse konnte nicht bestätigt werden.','Die vorige Buchung ist unbestätigt. Prüfe den Beleg, ohne erneut abzurechnen.','Erneut prüfen','Buchung erfasst','Beleg','Nächste Bestellung','Tippe zum Addieren. Halte gedrückt oder drücke Minus zum Abziehen.','Menge','Mindestbetrag','Gesamt','Bar erhalten','Bons','Leeren','Abrechnen','Bargeldempfang bestätigen','Wähle einen Betrag für ganze Bons.','Diese Bestellung überschreitet das Limit. Verringere die Menge.','Dieser Betrag liegt unter dem Mindestbetrag.'],
} as const
const tenderStatus={
 nl:{unavailable:'Kassa niet bevestigd. Neem geen cash aan. Je keuze blijft staan; probeer opnieuw.',changed:'Het tarief is gewijzigd. Stel de bestelling opnieuw samen voordat je cash aanneemt.'},
 en:{unavailable:'Register not confirmed. Do not take cash. Your selection is kept; try again.',changed:'The tariff has changed. Rebuild the order before taking cash.'},
 fr:{unavailable:'Caisse non confirmée. Ne prenez pas d’espèces. Votre sélection est conservée ; réessayez.',changed:'Le tarif a changé. Recomposez la commande avant de prendre des espèces.'},
 de:{unavailable:'Kasse nicht bestätigt. Nimm kein Bargeld an. Deine Auswahl bleibt erhalten; versuche es erneut.',changed:'Der Tarif hat sich geändert. Stelle die Bestellung neu zusammen, bevor du Bargeld annimmst.'},
} as const
const rejectedAmount={
 nl:{explain:'Het extra bedrag is niet toegevoegd: de bestelling zou de limiet overschrijden.',keep:'Behoud huidig bedrag'},
 en:{explain:'The extra amount was not added: the order would exceed the limit.',keep:'Keep current amount'},
 fr:{explain:'Le montant supplémentaire n’a pas été ajouté : la commande dépasserait la limite.',keep:'Conserver le montant actuel'},
 de:{explain:'Der Zusatzbetrag wurde nicht hinzugefügt: Die Bestellung würde das Limit überschreiten.',keep:'Aktuellen Betrag behalten'},
} as const
type Locale=keyof typeof copy
type Props=StaffRegisterProps<'tokens'>&{locale:Locale}
const eur=(locale:Locale,n:number)=>new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-IE',de:'de-BE'}[locale],{style:'currency',currency:'EUR'}).format(n/100)

export function StaffTokenCheckout(props:Props){
 const {scope,actorId}=props
 return <TokenSession key={[actorId,scope.eventId,scope.workplaceId,scope.workSessionId].join(':')} {...props}/>
}

function TokenSession(props:Props){
 const {locale}=props
 const {state,busy,retry,verifyCatalogue,releaseTender,resolveInterruptedTender,submit,next,closeUnbooked}=useStaffRegister(props,receipt=>Boolean(receipt.tokenSummary))
 const [title,checking,unavailable,uncertain,recheck,recorded,receiptLabel,nextLabel,,,,total,cash,vouchers]=copy[locale]
 const receipt=state.kind==='confirmed'?state.receipt.tokenSummary:null
 const [notice,setNotice]=useState<keyof typeof tenderStatus[Locale]|null>(null)
 const tariff=state.kind==='ready'?state.catalogue.tariff:null
 const tariffKey=tariff?JSON.stringify(tariff):''
 async function verifyTender(){
  setNotice(null)
  const verdict=await verifyCatalogue(latest=>JSON.stringify(latest.tariff)===tariffKey)
  if(verdict==='matching')return true
  setNotice(verdict)
  return false
 }
 return <section aria-label={title} aria-busy={busy} className="space-y-3">
  <h2 className="text-xl font-black">{title}</h2>
  {state.kind==='checking'&&<p role="status">{checking}</p>}
  {state.kind==='tender-recovery'&&<StaffInterruptedTender locale={locale} paper={false} busy={busy} resolve={resolveInterruptedTender}/>}
  {(state.kind==='unavailable'||state.kind==='uncertain'||state.kind==='previous-session'||state.kind==='previous-session-closeable')&&<><p role="alert">{state.kind==='unavailable'?unavailable:uncertain}</p>
   <button type="button" disabled={busy} onClick={()=>void retry()}>{recheck}</button></>}
  {(state.kind==='uncertain'||state.kind==='closed-unbooked'||state.kind==='previous-session'||state.kind==='previous-session-closeable')&&<StaffUnbookedResolution locale={locale}
   closed={state.kind==='closed-unbooked'} previousShift={state.kind==='previous-session'} previousShiftCloseable={state.kind==='previous-session-closeable'} busy={busy} close={closeUnbooked} next={()=>void next()}/>}
  {tariff&&notice&&<p role="alert" data-staff-token-tender-status={notice}>{tenderStatus[locale][notice]}</p>}
  {tariff&&<TokenBasket key={tariffKey} tariff={tariff} locale={locale} busy={busy} verifyTender={verifyTender} releaseTender={releaseTender} submit={submit}/>}
  {receipt&&state.kind==='confirmed'&&<>
   <p role="status">{recorded}</p>
   <p>{receiptLabel}: <output data-staff-token-receipt>{state.receipt.receiptId}</output></p>
   <p>{vouchers}: <output data-staff-token-handout>{voucherHandout(locale,receipt.vouchers,receipt.vouchersPerStrip)}</output></p>
   <p>{total}: <output data-staff-token-gross>{eur(locale,receipt.grossCents)}</output></p>
   <p>{cash}: <output data-staff-token-cash>{eur(locale,receipt.cashCents)}</output></p>
   <button type="button" disabled={busy} onClick={()=>void next()}>{nextLabel}</button>
  </>}
 </section>
}

function TokenBasket({tariff,locale,busy,verifyTender,releaseTender,submit}:{tariff:Parameters<typeof tokenCashQuote>[0];locale:Locale;busy:boolean;verifyTender:()=>Promise<boolean>;releaseTender:()=>void;submit:(order:RegisterOrder)=>Promise<boolean>}){
 const [{basket,rejected},setSelection]=useState(()=>({basket:tokenBasketFor(tariff.amounts),rejected:false}))
 const [confirm,setConfirm]=useState(false)
 const verifyingTender=useRef(false)
 useStaffRegisterTenderGuard(confirm)
 const id=useId()
 const [,,,,,,,,help,quantity,minimum,total,cash,vouchers,clear,checkout,confirmLabel,remainder,limit,below]=copy[locale]
 const quote=tokenCashQuote(tariff,basket)
 const amount=tariff.amounts.reduce((sum,cents,i)=>sum+cents*basket[i],0)
 const euro=(n:number)=>eur(locale,n)
 const settings={...tariff,allowHalf:false}
 function change(index:number,delta:1|-1){
  if(verifyingTender.current)return
  setSelection(previous=>{
   const next=changeTokenBasket(settings,previous.basket,index,delta)
   const unchanged=next[index]===previous.basket[index]
   if(delta===1&&unchanged){
    return previous.rejected?previous:{...previous,rejected:true}
   }
   return unchanged?previous:{basket:next,rejected:false}
  })
 }
 async function beginCheckout(){
  // Two rapid activations can arrive before React disables the button.
  // Ignore the second; it is not a failed catalogue or tender check.
  if(verifyingTender.current||busy||confirm||rejected||quote.status!=='ready')return
  verifyingTender.current=true
  try{if(await verifyTender())setConfirm(true)}
  finally{verifyingTender.current=false}
 }
 return <>
  <p id={id}>{help}</p>
  {!confirm&&<fieldset disabled={busy} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
   {tariff.amounts.map((cents,i)=><TokenAmountTile key={cents} amount={euro(cents)} count={basket[i]} quantity={quantity} helpId={id}
    change={delta=>change(i,delta)}/>)}
  </fieldset>}
  <p>{minimum}: {euro(tariff.minimumCents)}</p>
  <div role="status">
   <p>{total}: <output data-staff-token-preview>{euro(amount)}</output></p>
   {quote.status==='ready'&&<>
    <p>{vouchers}: <output data-staff-token-preview-handout>{voucherHandout(locale,quote.vouchers,tariff.vouchersPerStrip)}</output></p>
    {confirm&&<p>{cash}: <output data-staff-token-preview-cash>{euro(quote.cashCents)}</output></p>}
   </>}
   {quote.status==='not-divisible'&&<p data-staff-token-whole-only>{remainder}</p>}
   {quote.status==='limit'&&<p>{limit}</p>}
   {amount>0&&quote.status==='below-minimum'&&<p>{below}</p>}
  </div>
  {rejected&&!confirm&&<div data-staff-token-rejected-tile data-no-translate className="space-y-2 rounded-xl border p-3">
   <p role="alert">{rejectedAmount[locale].explain}</p>
   <button type="button" disabled={busy} className="rounded-lg border px-3 py-2" onClick={()=>setSelection(previous=>({...previous,rejected:false}))}>{rejectedAmount[locale].keep}</button>
  </div>}
  {confirm&&quote.status==='ready'?
   <><p id={id+'-cash-return'}>{staffCashReturn[locale][1]}</p>
    <button type="button" disabled={busy} aria-describedby={id+'-cash-return'}
     onClick={()=>{releaseTender();setConfirm(false)}}>{staffCashReturn[locale][0]}</button>
    <button type="button" disabled={busy} onClick={()=>{
     const order=prepareTokenCashOrder(tariff,basket,quote.cashCents)
     if(order)void submit(order)
    }}>{confirmLabel}</button></>:
   <><button type="button" disabled={busy} onClick={()=>{if(!verifyingTender.current)setSelection({basket:tokenBasketFor(tariff.amounts),rejected:false})}}>{clear}</button>
    <button type="button" disabled={busy||rejected||quote.status!=='ready'} onClick={()=>void beginCheckout()}>{checkout}</button></>}
 </>
}
