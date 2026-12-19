'use client'

import {useId,useRef,useState} from 'react'
import {moveBarTilePress,releaseBarTilePress,type BarTilePress} from '../../lib/venue/bar-tile-gesture'
import {changeTokenBasket,tokenBasketFor,tokenQuote,type TokenSettings} from '../../lib/venue/paper-token-register'
import {voucherHandout} from '../../lib/venue/voucher-handout'
import styles from './paper-bar-register.module.css'

type Locale='nl'|'en'|'fr'|'de'
const labels={
 nl:['Tokens','Tik om op te tellen. Houd een tegel ingedrukt of druk op min om die één keer af te trekken.','Totaal','Bonnetjes','Minimum','Het bedrag komt niet overeen met een geheel aantal bonnetjes. Kies een ander bedrag.','Wissen','Aantal','Oefenafrekening','Oefening: geen betaling of uitgifte.'],
 en:['Tokens','Tap to add. Hold a tile or press minus to subtract it once.','Total','Vouchers','Minimum','This amount does not buy a whole number of vouchers. Choose a different amount.','Clear','Quantity','Practice checkout','Practice only: no payment or issuance.'],
 fr:['Jetons','Touchez pour ajouter. Maintenez une tuile ou appuyez sur moins pour la déduire une fois.','Total','Tickets','Minimum','Ce montant ne correspond pas à un nombre entier de tickets. Choisissez un autre montant.','Effacer','Quantité','Caisse de test','Test uniquement : aucun paiement ni ticket délivré.'],
 de:['Token','Tippe zum Addieren. Halte eine Kachel gedrückt oder drücke Minus, um sie einmal abzuziehen.','Gesamt','Bons','Mindestbetrag','Dieser Betrag ergibt keine ganze Anzahl Bons. Wähle einen anderen Betrag.','Leeren','Menge','Testkasse','Nur zum Üben: keine Zahlung oder Ausgabe.'],
} as const

export function TokenAmountTile({amount,count,quantity,helpId,change}:{
 amount:string;count:number;quantity:string;helpId:string;change:(delta:1|-1)=>void
}){
 const press=useRef<BarTilePress|null>(null)
 const suppressed=useRef(false)
 return <button type="button" className={styles.tile} data-selected={count>0} aria-describedby={helpId}
  aria-label={amount+', '+quantity+': '+count}
  onPointerDown={event=>{
   if(!event.isPrimary||event.button!==0)return
   suppressed.current=false
   press.current={id:event.pointerId,time:performance.now(),x:event.clientX,y:event.clientY,moved:false}
  }}
  onPointerMove={event=>{press.current=moveBarTilePress(press.current,event.pointerId,event.clientX,event.clientY)}}
  onPointerLeave={event=>{
   const active=press.current
   if(active?.id===event.pointerId)press.current={...active,moved:true}
  }}
  onPointerCancel={event=>{if(press.current?.id===event.pointerId){press.current=null;suppressed.current=true}}}
  onPointerUp={event=>{
   const box=event.currentTarget.getBoundingClientRect()
   const inside=event.clientX>=box.left&&event.clientX<=box.right&&event.clientY>=box.top&&event.clientY<=box.bottom
   const action=releaseBarTilePress(press.current,event.pointerId,performance.now(),inside)
   if(action==='unrelated')return
   press.current=null
   suppressed.current=action!=='tap'
   if(action==='remove')change(-1)
  }}
  onClick={event=>{if(event.detail===0||!suppressed.current)change(1)}}
  onKeyDown={event=>{if(event.key==='-'&&!event.repeat){event.preventDefault();change(-1)}}}
  onContextMenu={event=>event.preventDefault()}>
  {count>0&&<span className={styles.count} aria-hidden="true">{count}</span>}
  <span className={styles.name}>{amount}</span>
 </button>
}

const simulationNotice={
 nl:'Oefenbonnetjes tellen alleen mee in deze oefenshift. Geen echte betaling of uitgifte.',
 en:'Practice vouchers count only in this practice shift. No real payment or issuance.',
 fr:'Les tickets de test comptent uniquement dans ce service d’essai. Aucun vrai paiement ni ticket délivré.',
 de:'Testbons zählen nur in dieser Testschicht. Keine echte Zahlung oder Ausgabe.',
} as const
const stillNeeded={
 nl:(amount:string)=>`Voeg nog minstens ${amount} toe om het minimumbedrag te bereiken.`,
 en:(amount:string)=>`Add at least ${amount} more to reach the minimum purchase.`,
 fr:(amount:string)=>`Ajoutez au moins ${amount} pour atteindre le montant minimum.`,
 de:(amount:string)=>`Füge noch mindestens ${amount} hinzu, um den Mindestbetrag zu erreichen.`,
} as const
const overLimit={nl:"Bedrag niet toegevoegd: bestellimiet bereikt.",en:"Amount not added: order limit reached.",fr:"Montant non ajouté : limite de commande atteinte.",de:"Betrag nicht hinzugefügt: Bestelllimit erreicht."} as const
const simulationRejected={
 nl:'De oefenkassa heeft deze uitgifte niet verwerkt.',
 en:'The practice register did not record this handout.',
 fr:'La caisse de test n’a pas enregistré cette distribution.',
 de:'Die Testkasse hat diese Ausgabe nicht erfasst.',
} as const

/** Isolated rehearsal only. No tender capture, payment acknowledgement or issuance endpoint. */
export function PaperTokenPractice({settings,locale,recordPracticeHandout}:{settings:TokenSettings;locale:Locale;recordPracticeHandout?:(vouchers:number)=>boolean}){
 const config=[settings.voucherCents,settings.vouchersPerStrip,settings.allowHalf,settings.minimumCents,...settings.amounts].join(':')
 return <PracticeBasket key={config} settings={settings} locale={locale} recordPracticeHandout={recordPracticeHandout}/>
}
function PracticeBasket({settings,locale,recordPracticeHandout}:{settings:TokenSettings;locale:Locale;recordPracticeHandout?:(vouchers:number)=>boolean}){
 const [{basket,rejected},setSelection]=useState(()=>({basket:tokenBasketFor(settings.amounts),rejected:false}))
 const [preview,setPreview]=useState<string|null>(null)
 const [failed,setFailed]=useState(false)
 const confirmedBasket=useRef(false)
 const helpId=useId()
 const [title,help,total,vouchers,minimum,remainder,clear,quantity,checkout,notice]=labels[locale]
 const euros=new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-IE',de:'de-BE'}[locale],{style:'currency',currency:'EUR',minimumFractionDigits:2})
 const euro=(n:number)=>euros.format(n/100)
 const displayNotice=recordPracticeHandout?simulationNotice[locale]:notice
 const quote=tokenQuote(settings,basket)
 const handOut=voucherHandout(locale,quote.vouchers,settings.vouchersPerStrip)
 const purchaseHint=quote.status==='below-minimum'&&quote.totalCents>0
  ?stillNeeded[locale](euro(settings.minimumCents-quote.totalCents))
  :null
 function resetBasket(){
  setPreview(null);setFailed(false);confirmedBasket.current=false
  setSelection({basket:tokenBasketFor(settings.amounts),rejected:false})
 }
 function checkOut(){
  if(quote.status!=='ready'||confirmedBasket.current)return
  if(recordPracticeHandout&&!recordPracticeHandout(quote.vouchers)){setFailed(true);return}
  if(recordPracticeHandout){
   confirmedBasket.current=true
   setSelection({basket:tokenBasketFor(settings.amounts),rejected:false})
  }
  setFailed(false);setPreview(handOut)
 }
 return <section className="space-y-3 rounded-xl border p-4" aria-label={title} data-token-register>
  <h2 className="font-bold">{title}</h2>
  <p>{displayNotice}</p>
  <p id={helpId}>{help}</p>
  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
   {settings.amounts.map((amount,index)=><TokenAmountTile key={amount} amount={euro(amount)} count={basket[index]}
    quantity={quantity} helpId={helpId} change={delta=>{setPreview(null);setFailed(false);confirmedBasket.current=false;setSelection(previous=>{
     const next=changeTokenBasket(settings,previous.basket,index,delta)
     return {basket:next,rejected:delta===1&&next===previous.basket}
    })}}/>)}
  </div>
  <p>{minimum}: {euro(settings.minimumCents)}</p>
  <div role="status">
   <p>{total}: <output data-token-total>{euro(quote.totalCents)}</output></p>
   <p>{vouchers}: <output data-token-vouchers>{handOut}</output></p>
   {purchaseHint&&<p data-token-minimum-needed>{purchaseHint}</p>}
  </div>
  {rejected&&<p role="alert" data-token-limit>{overLimit[locale]}</p>}
  {quote.status==='not-divisible'&&<p role="alert" data-token-whole-only>{remainder}</p>}
  <div className="flex flex-wrap gap-2">
   <button type="button" className="rounded border px-3 py-2" onClick={resetBasket}>{clear}</button>
   <button type="button" className="rounded border px-3 py-2 disabled:opacity-50" disabled={quote.status!=='ready'} onClick={checkOut}>{checkout}</button>
  </div>
  {failed&&<p role="alert">{simulationRejected[locale]}</p>}
  {preview&&<p role="status" data-token-practice-receipt>{preview}. {displayNotice}</p>}
 </section>
}
