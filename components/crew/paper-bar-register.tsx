'use client'

import {staffCashReturn} from './staff-cash-return-copy'
import {useStaffRegisterTenderGuard} from './staff-register-tender-guard'
import {useEffect,useId,useRef,useState,type CSSProperties} from 'react'
import type {BarEcoPolicy} from '../../lib/venue/operator-register-catalogue'
import type {BarEcoMark} from '../../lib/venue/register-checkout-intent'
import {reconcileBarCups} from '../../lib/venue/eco-cup-credit'
import {barMenus,type BarMenu} from '../../lib/venue/paper-register'
import {barTileQuantity,moveBarTilePress,releaseBarTilePress,type BarTilePress} from '../../lib/venue/bar-tile-gesture'
import {merchLabels,merchMenus,merchTenderLabels,registerDisplayedTotal,type MerchMenu,type MerchTender} from '../../lib/venue/register-menu'
import {barVoucherHalfUnits,voucherHandout} from '../../lib/venue/voucher-handout'
import styles from './paper-bar-register.module.css'

type TileBase={id:string;name:string;description?:string;color?:string;available:number;imageSrc?:string}
type RegisterMenu=BarMenu|MerchMenu
type RegisterTile=TileBase&{menu:RegisterMenu;price:number;requiresCup?:boolean}
export type BarTile=TileBase&{menu:BarMenu;vouchers:number;requiresCup?:boolean}
export type MerchTile=TileBase&{menu:MerchMenu;priceCents:number}
type Line={productId:string;quantity:number}
export type BarOrder={lines:(Line&{price:number})[];collected:number;receivedHalfPieces:number;ecoCup?:BarEcoMark}
const emptyReceived={halfUnits:0,halfPieces:0}
export type MerchOrder={lines:(Line&{price:number})[];tender:MerchTender;totalCents:number}
type CompletedOrder={lines:(Line&{name:string})[];total:number;tender:MerchTender|null;cashGrossCents?:number;practiceCups?:number;received?:number;receivedHalfPieces?:number}
const words={
 nl:['Tik om toe te voegen. Houd ingedrukt of druk op min om er één weg te halen.','Geen producten in dit menu.','Uitverkocht','Afbreken','Afrekenen','bonnetje','bonnetjes','Bestelling niet geboekt. Probeer opnieuw.','Barkassa','Afgerekend','Totaal','Volgende'],
 en:['Tap to add. Hold or press minus to remove one.','No products in this menu.','Sold out','Cancel','Checkout','voucher','vouchers','Order not recorded. Try again.','Bar register','Order recorded','Total','Next'],
 fr:['Touchez pour ajouter. Maintenez ou appuyez sur moins pour en retirer un.','Aucun produit dans ce menu.','Épuisé','Annuler','Encaisser','ticket','tickets','Commande non enregistrée. Réessayez.','Caisse du bar','Commande encaissée','Total','Suivant'],
 de:['Tippen zum Hinzufügen. Halten oder Minus drücken, um eins zu entfernen.','Keine Produkte in diesem Menü.','Ausverkauft','Abbrechen','Abrechnen','Bon','Bons','Bestellung nicht verbucht. Erneut versuchen.','Barkasse','Abgerechnet','Gesamt','Weiter'],
} as const

const cupWords={
 nl:['Beker','Beker toevoegen','Beker wegnemen','Eén per drankje dat een beker nodig heeft. Kies zelf hoeveel bekers of eco-tokens zijn ingeleverd. In de oefenkassa verandert dit de prijs niet.'],
 en:['Cup','Add cup','Remove cup','One per drink that needs a cup. Mark how many cups or eco tokens were handed in. Practice prices do not change.'],
 fr:['Gobelet','Ajouter un gobelet','Retirer un gobelet','Un par boisson qui nécessite un gobelet. Indiquez les gobelets ou jetons éco rendus. Les prix de test restent identiques.'],
 de:['Becher','Becher hinzufügen','Becher abziehen','Einer pro Getränk mit Becherbedarf. Gib zurückgegebene Becher oder Öko-Token an. Die Testpreise bleiben unverändert.'],
} as const
const signedCupWords={
 nl:['Duid elke ingeleverde beker of eco-token aan. Dat trekt alleen de bijbehorende bekerprijs af, maximaal één per drankje.','Bekerwaarborg','Aftrek voor ingeleverde bekers of eco-tokens','Bestelling te groot. Verwijder enkele producten om af te rekenen.'],
 en:['Mark each returned cup or eco token. This removes only its cup deposit, at most one per drink.','Cup deposit','Deduction for returned cups or eco tokens','Order too large. Remove some products to check out.'],
 fr:['Indiquez chaque gobelet ou jeton éco rendu. Seule sa consigne est déduite, au maximum une par boisson.','Consigne des gobelets','Réduction pour les gobelets ou jetons éco rendus','Commande trop volumineuse. Retirez des produits pour encaisser.'],
 de:['Gib jeden zurückgegebenen Becher oder Öko-Token an. Nur das zugehörige Pfand wird abgezogen, höchstens einmal pro Getränk.','Becherpfand','Abzug für zurückgegebene Becher oder Öko-Token','Bestellung zu groß. Entferne einige Produkte, um abzurechnen.'],
} as const
const receiptWords={
 nl:['Te betalen','Ontvangen voor deze bestelling','Totaal ontvangen in deze shift','1 bonnetje ontvangen','1 strip ontvangen','1 halve bon ontvangen','Ontvangen wissen','Het ontvangen bedrag moet gelijk zijn aan het verschuldigde bedrag.'],
 en:['Due','Received for this order','Total received this shift','Receive 1 voucher','Receive 1 strip','Receive 1 half voucher','Clear received','The received amount must match the amount due.'],
 fr:['À payer','Reçu pour cette commande','Total reçu pendant ce service','Recevoir 1 ticket','Recevoir 1 bande','Recevoir 1 demi-ticket','Effacer le montant reçu','Le montant reçu doit correspondre au montant dû.'],
 de:['Zu zahlen','Für diese Bestellung erhalten','In dieser Schicht insgesamt erhalten','1 Bon annehmen','1 Streifen annehmen','1 halben Bon annehmen','Erhaltenen Betrag zurücksetzen','Der erhaltene Betrag muss dem fälligen Betrag entsprechen.'],
} as const
const halfPieceLabels={
 nl:['Halve bonnen geteld','Halve bonnen zijn niet meer toegestaan. Wis het ontvangen bedrag en tel opnieuw.'],
 en:['Half vouchers counted','Half vouchers are no longer allowed. Clear the received amount and count it again.'],
 fr:['Demi-tickets comptés','Les demi-tickets ne sont plus acceptés. Effacez le montant reçu et recomptez.'],
 de:['Gezählte halbe Bons','Halbe Bons sind nicht mehr erlaubt. Setze den erhaltenen Betrag zurück und zähle erneut.'],
} as const
const practiceShortage={
 nl:'Er zijn niet genoeg oefenbonnen in omloop. Geef eerst extra bonnetjes uit bij Tokens of verklein deze bestelling.',
 en:'Not enough practice vouchers are in circulation. Issue more at Tokens first, or reduce this order.',
 fr:'Il n’y a pas assez de tickets d’essai en circulation. Distribuez-en d’abord via Jetons ou réduisez cette commande.',
 de:'Es sind nicht genug Testbons im Umlauf. Gib zuerst mehr bei Token aus oder verkleinere diese Bestellung.',
} as const
const cashTotals={
 nl:['Totaal vóór afronding','Contant na afronding'],
 en:['Total before rounding','Cash after rounding'],
 fr:['Total avant arrondi','Espèces après arrondi'],
 de:['Gesamt vor Rundung','Barbetrag nach Rundung'],
} as const
const quantityLabels={nl:'Aantal',en:'Quantity',fr:'Quantité',de:'Menge'} as const

function Tile({product,count,disabled,change,soldOut,price,helpId,quantityLabel}:{
 product:RegisterTile; count:number; disabled:boolean; change:(delta:number)=>void; soldOut:string; price:string;helpId:string;quantityLabel:string
}){
 const press=useRef<BarTilePress|null>(null)
 const skipClick=useRef(false)
 const unavailable=product.available<1
 const accent=product.color&&/^#[a-f0-9]{6}$/i.test(product.color)?product.color:undefined
 const style=accent?{'--product-accent':accent} as CSSProperties:undefined
 return <button type="button" className={styles.tile} style={style} data-selected={count>0} disabled={disabled||(!count&&unavailable)}
  aria-label={[product.name,unavailable?soldOut:price,quantityLabel+': '+count].join(', ')} aria-describedby={helpId}
  onPointerDown={event=>{
   if(!event.isPrimary||event.button!==0)return
   skipClick.current=false
   press.current={id:event.pointerId,time:performance.now(),x:event.clientX,y:event.clientY,moved:false}
  }}
  onPointerMove={event=>{
   press.current=moveBarTilePress(press.current,event.pointerId,event.clientX,event.clientY)
  }}
  onPointerLeave={event=>{
   const active=press.current
   if(active?.id===event.pointerId)press.current={...active,moved:true}
  }}
  onPointerCancel={event=>{
   if(press.current?.id===event.pointerId){press.current=null;skipClick.current=true}
  }}
  onPointerUp={event=>{
   const bounds=event.currentTarget.getBoundingClientRect()
   const inside=event.clientX>=bounds.left&&event.clientX<=bounds.right&&event.clientY>=bounds.top&&event.clientY<=bounds.bottom
   const action=releaseBarTilePress(press.current,event.pointerId,performance.now(),inside)
   if(action==='unrelated')return
   press.current=null
   skipClick.current=action!=='tap'
   if(action==='remove')change(-1)
  }}
  onClick={event=>{
   if(event.detail>0&&skipClick.current)return
   change(1)
  }}
  onKeyDown={event=>{
   if(event.key==='-'&&!event.repeat){event.preventDefault();change(-1)}
  }}
  onContextMenu={event=>event.preventDefault()}>
  <RegisterTileFace product={product} price={unavailable?soldOut:price} count={count}/>
 </button>
}

export function RegisterTileFace({product,price,count=0}:{product:Pick<RegisterTile,'name'|'menu'|'description'|'imageSrc'>;price:string;count?:number}){
 const [failedPhoto,setFailedPhoto]=useState<string>()
 const imageSrc=product.imageSrc
 return <>  <span className={styles.photo} aria-hidden="true">{imageSrc&&imageSrc!==failedPhoto?
   // eslint-disable-next-line @next/next/no-img-element -- Catalogue images come from the authorized workpost model.
   <img alt="" src={imageSrc} draggable={false} loading="lazy" decoding="async" onError={()=>setFailedPhoto(imageSrc)}/>:
   product.menu==='food'?'🍽️':merchMenus.some(menu=>menu===product.menu)?'🛍️':'🥤'}</span>
  {count>0&&<span className={styles.count} aria-hidden="true">{count}</span>}
  <span className={styles.name}>{product.name}</span>
  <span className={styles.price}>{price}</span>
  {product.description&&<span className={styles.price}>{product.description}</span>}</>
}

type Locale=keyof typeof words
type VoucherPolicy={vouchersPerStrip:number;allowHalf:boolean;ecoCup?:BarEcoPolicy}
const barTenderWords={
 nl:['Controleer vóór ontvangst','Kassa niet bevestigd. Neem geen bonnetjes aan. De bestelling blijft staan.','De prijs, voorraad of bonregels zijn gewijzigd. Stel de bestelling opnieuw samen.','Tel ontvangen bonnetjes of geef ze eerst terug voordat je de bestelling wijzigt.','Geen bonnetjes ontvangen of bonnetjes teruggegeven'],
 en:['Check before accepting','Register not confirmed. Do not take vouchers. Your order is kept.','Prices, stock or voucher rules changed. Rebuild the order.','Count any vouchers taken or return them before changing the order.','No vouchers taken or vouchers returned'],
 fr:['Vérifier avant de recevoir','Caisse non confirmée. Ne prenez pas de tickets. Votre commande est conservée.','Les prix, le stock ou les règles ont changé. Recomposez la commande.','Comptez les tickets reçus ou rendez-les avant de modifier la commande.','Aucun ticket reçu ou tickets rendus'],
 de:['Vor Annahme prüfen','Kasse nicht bestätigt. Nimm keine Bons an. Deine Bestellung bleibt erhalten.','Preise, Bestand oder Bonregeln haben sich geändert. Stelle die Bestellung neu zusammen.','Zähle die erhaltenen Bons oder gib sie zurück, bevor du die Bestellung änderst.','Keine Bons angenommen oder Bons zurückgegeben'],
} as const
type VerifyTenderResult='matching'|'changed'|'unavailable'
type CheckVouchers=(lines:readonly (Line&{price:number})[],policy:VoucherPolicy|undefined)=>Promise<VerifyTenderResult>
type ReceiptProps={voucherPolicy?:VoucherPolicy;receivedShift?:number;availablePracticeVouchers?:number;checkVouchers?:CheckVouchers}
type BarProps=ReceiptProps&{products:readonly BarTile[];locale:Locale;preview?:boolean;cupPractice?:boolean;releaseTender?:()=>void;recordOrder:(order:BarOrder)=>Promise<boolean>}
const merchMethods=['cash','paypal_qr'] as const
const cashOnlyLabel={nl:'Cash',en:'Cash',fr:'Espèces',de:'Bar'} as const
const cashCheckoutLabel={nl:'Bevestig ontvangen cash',en:'Confirm cash received',fr:'Confirmer les espèces reçues',de:'Bargeldempfang bestätigen'} as const
const merchTenderStatus={
 nl:{unavailable:'Kassa niet bevestigd. Neem geen cash aan. Je keuze blijft staan; kies Cash om opnieuw te controleren.',changed:'De prijs of voorraad is gewijzigd. Stel de bestelling opnieuw samen voordat je cash aanneemt.'},
 en:{unavailable:'Register not confirmed. Do not take cash. Your selection is kept; select Cash to check again.',changed:'The price or stock changed. Rebuild the order before taking cash.'},
 fr:{unavailable:'Caisse non confirmée. Ne prenez pas d’espèces. Votre sélection est conservée ; choisissez Espèces pour réessayer.',changed:'Le prix ou le stock a changé. Recomposez la commande avant de prendre des espèces.'},
 de:{unavailable:'Kasse nicht bestätigt. Nimm kein Bargeld an. Deine Auswahl bleibt erhalten; wähle Bar, um erneut zu prüfen.',changed:'Preis oder Bestand hat sich geändert. Stelle die Bestellung neu zusammen, bevor du Bargeld annimmst.'},
} as const
type CheckCash=(lines:readonly (Line&{price:number})[])=>Promise<VerifyTenderResult>
type MerchProps={products:readonly MerchTile[];locale:Locale;preview?:boolean;cashOnly?:boolean;checkCash?:CheckCash;releaseTender?:()=>void;recordOrder:(order:MerchOrder)=>Promise<boolean>}
type RegisterProps={products:readonly RegisterTile[];locale:Locale;preview?:boolean;releaseTender?:()=>void}&(
 ({mode:'bar';recordOrder:BarProps['recordOrder'];cupPractice?:boolean}&ReceiptProps)|{mode:'merch';cashOnly?:boolean;checkCash?:CheckCash;recordOrder:MerchProps['recordOrder']}
)

/** UI only: true means the server confirmed a persisted order, never merely a selected payment method. */
export function PaperBarRegister({products,locale,recordOrder,preview,cupPractice,...receipt}:BarProps){
 return <TileRegister mode="bar" products={products.map(product=>({...product,price:product.vouchers}))} locale={locale} recordOrder={recordOrder} preview={preview} cupPractice={cupPractice} {...receipt}/>
}
export function MerchTileRegister({products,locale,recordOrder,preview,cashOnly,checkCash,releaseTender}:MerchProps){
 return <TileRegister mode="merch" products={products.map(product=>({...product,price:product.priceCents}))} locale={locale} recordOrder={recordOrder} preview={preview} cashOnly={cashOnly} checkCash={checkCash} releaseTender={releaseTender}/>
}
function TileRegister(props:RegisterProps){
 const {mode,products,locale}=props
 const menus=mode==='bar'?barMenus:merchMenus
 const [menu,setMenu]=useState<RegisterMenu>(menus[0])
 const [chosenTender,setTender]=useState<MerchTender|null>(null)
 const cashOnly=props.mode==='merch'&&props.cashOnly===true
 const checkCash=props.mode==='merch'&&cashOnly?props.checkCash:undefined
 const [cashNotice,setCashNotice]=useState<'changed'|'unavailable'|null>(null)
 const [verifiedCashOrder,setVerifiedCashOrder]=useState<string|null>(null)
 const [{basket,cups},setCart]=useState<{basket:ReadonlyMap<string,number>;cups:number}>(()=>({basket:new Map(),cups:0}))
 const [{halfUnits:receivedUnits,halfPieces:receivedHalfPieces},setReceived]=useState(emptyReceived)
 const checkVouchers=props.mode==='bar'&&!props.preview&&!props.cupPractice?props.checkVouchers:undefined
 const [vouchersVerified,setVouchersVerified]=useState(false)
 const [voucherNotice,setVoucherNotice]=useState<'changed'|'unavailable'|null>(null)
 // The customer may already have handed over vouchers before the first count tap.
 const voucherLocked=Boolean(checkVouchers&&vouchersVerified)
 const voucherDisabled=Boolean(checkVouchers&&!vouchersVerified)
 const [pending,setPending]=useState(false)
 const [failed,setFailed]=useState(false)
 const [completed,setCompleted]=useState<CompletedOrder|null>(null)
 const busy=useRef(false)
 const receiptHeading=useRef<HTMLHeadingElement>(null)
 const firstMenu=useRef<HTMLButtonElement>(null)
 const firstVoucherCount=useRef<HTMLButtonElement>(null)
 const voucherFocusSource=useRef<HTMLButtonElement|null>(null)
 const cashFocusSource=useRef<HTMLButtonElement|null>(null)
 const finishButton=useRef<HTMLButtonElement>(null)

 useEffect(()=>{
  if(pending||!voucherFocusSource.current)return
  const source=voucherFocusSource.current
  voucherFocusSource.current=null
  const active=source.ownerDocument.activeElement
  if(vouchersVerified&&(active===source||active===source.ownerDocument.body))firstVoucherCount.current?.focus()
 },[pending,vouchersVerified])
 const restoreMenuFocus=useRef(false)
 useEffect(()=>{
  if(completed)receiptHeading.current?.focus()
  else if(restoreMenuFocus.current){restoreMenuFocus.current=false;firstMenu.current?.focus()}
 },[completed])
 const helpId=useId()
 const [help,empty,soldOut,cancel,checkout,,,error,barTitle,recorded,totalLabel,next]=words[locale]
 const [dueLabel,receivedLabel,shiftLabel,oneLabel,stripLabel,halfLabel,clearReceivedLabel,mismatch]=receiptWords[locale]
 const [halfPiecesLabel,halvesDisallowed]=halfPieceLabels[locale]
 const voucherPolicy=props.mode==='bar'?props.voucherPolicy:undefined
 const allowHalf=voucherPolicy?.allowHalf===true
 const track=props.mode==='bar'&&!props.preview
 const receivedShift=props.mode==='bar'?props.receivedShift:undefined
 const title=mode==='bar'?barTitle:merchLabels[locale][4]
 const labels=mode==='bar'?['Softs','Strongs','Food']:merchLabels[locale].slice(0,3)
 const euros=new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-IE',de:'de-BE'}[locale],{style:'currency',currency:'EUR'})
 const price=(number:number)=>mode==='merch'?euros.format(number/100):voucherHandout(locale,number,voucherPolicy?.vouchersPerStrip)
 const lines=products.flatMap(product=>{
  const quantity=basket.get(product.id)??0
  return quantity>0?[{productId:product.id,name:product.name,quantity,price:product.price,available:product.available}]:[]
 })
 const cashLines=checkCash?lines.map(({productId,quantity,price})=>({productId,quantity,price})):[]
 const cashOrder=checkCash?JSON.stringify(cashLines):null
 const tender=cashOnly&&(chosenTender!=='cash'||checkCash&&verifiedCashOrder!==cashOrder)?null:chosenTender
 const cashLocked=Boolean(checkCash&&chosenTender==='cash'&&verifiedCashOrder!==null)
 useEffect(()=>{
  if(pending||!cashFocusSource.current)return
  const source=cashFocusSource.current
  cashFocusSource.current=null
  const active=source.ownerDocument.activeElement
  if(active!==source&&active!==source.ownerDocument.body)return
  // Cash precheck disables its button. Keep keyboard operators at the next
  // available action, without stealing focus if they moved elsewhere.
  if(cashLocked)finishButton.current?.focus()
  else if(source.isConnected&&!source.disabled)source.focus()
  else firstMenu.current?.focus()
 },[pending,cashLocked])

 useStaffRegisterTenderGuard(!completed&&(voucherLocked||cashLocked))
 const practice=props.mode==='bar'&&props.cupPractice===true
 const signedBar=track&&!practice
 const eco=(signedBar||practice)?voucherPolicy?.ecoCup:undefined
 const useCups=Boolean(eco)||practice
 const [cupLabel,addCup,removeCup,cupHelp]=cupWords[locale]
 const cupProducts=useCups?products.map(p=>({id:p.id,kind:p.menu==='food'?'food' as const:'drink' as const,requiresCup:p.requiresCup})):[]
 function matchCups(current:ReadonlyMap<string,number>,requested:number){
  return reconcileBarCups(cupProducts,[...current].map(([productId,quantity])=>({productId,quantity})),requested)
 }
 const settledCups=useCups?matchCups(basket,cups):null
 const canMarkCup=settledCups!==null&&settledCups.chargedCups<settledCups.drinksRequiringCup
 const [signedCupHelp,cupDepositLabel,cupReturnLabel,tooBigLabel]=signedCupWords[locale]
 const cupDeposit=eco&&settledCups?settledCups.drinksRequiringCup*eco.unitHalfUnits:0
 const cupDeduction=eco&&settledCups?settledCups.chargedCups*eco.unitHalfUnits:0
 const lineUnits=(n:number)=>mode==='bar'?barVoucherHalfUnits(n,allowHalf):Number.isSafeInteger(n)?n:null
 const accountingTotal=lines.reduce((sum,line)=>sum+line.quantity*(lineUnits(line.price)??0),0)+cupDeposit-cupDeduction
 const tooBig=(signedBar||Boolean(eco))&&(lines.length>100||accountingTotal>200_000||(eco!==undefined&&settledCups===null))
 const valid=!tooBig&&lines.length===basket.size&&(!cashOnly||lines.length<=100)&&lines.every(line=>
  line.quantity<=line.available&&(!(cashOnly||signedBar)||line.quantity<=1000)&&line.price>0&&lineUnits(line.price)!==null)
 const total=mode==='bar'?accountingTotal/2:accountingTotal
 const safe=Number.isSafeInteger(accountingTotal)&&total>0&&total<=(cashOnly?5_000_000:1_000_000_000)
 const invalidDenomination=track&&!allowHalf&&receivedHalfPieces>0
 const matched=!track||(!invalidDenomination&&receivedUnits===accountingTotal)
 const practiceStock=practice&&props.mode==='bar'?props.availablePracticeVouchers:undefined
 const shortage=practiceStock!==undefined&&safe&&valid&&total>practiceStock
 const canPay=!props.preview&&safe&&valid&&matched&&!shortage&&(mode==='bar'?!voucherDisabled:tender!==null)
 const displayedTotal=safe&&valid?registerDisplayedTotal(total,mode,tender):0
 const cashGrossCents=mode==='merch'&&tender==='cash'&&safe&&valid&&total!==displayedTotal?total:undefined
 const [grossLabel,cashLabel]=cashTotals[locale]
 function receive(amount:number){
  const units=lineUnits(amount)
  if(!track||!basket.size||busy.current||voucherDisabled||units===null||units<=0)return
  setFailed(false)
  // Two physical halves may add up to one voucher without becoming a whole piece.
  setReceived(previous=>previous.halfUnits+units<=(signedBar?200_000:2_000_000_000)?
   {halfUnits:previous.halfUnits+units,halfPieces:previous.halfPieces+(amount===.5?1:0)}:previous)
 }
 function changeCup(delta:number){
  if(!useCups||busy.current||voucherLocked)return
  if(checkVouchers){props.releaseTender?.();setVouchersVerified(false);setVoucherNotice(null)}
  setCart(previous=>({...previous,cups:matchCups(previous.basket,Math.max(0,Math.min(1000,previous.cups+delta)))?.chargedCups??0}))
 }
 function change(product:RegisterTile,delta:number){
  if(busy.current||voucherLocked||cashLocked)return
  if(checkVouchers){props.releaseTender?.();setVouchersVerified(false);setVoucherNotice(null)}
  if(checkCash){setTender(null);setVerifiedCashOrder(null);setCashNotice(null)}
  setFailed(false)
  setCart(previous=>{
   const current=previous.basket.get(product.id)??0
   const next=barTileQuantity(current,signedBar||cashOnly?Math.min(product.available,1000):product.available,delta)
   if(next===current)return previous
   const copy=new Map(previous.basket)
   if(next===0)copy.delete(product.id)
   else copy.set(product.id,next)
   return {basket:copy,cups:useCups?matchCups(copy,previous.cups)?.chargedCups??0:0}
  })
 }
 async function verifyVouchers(source:HTMLButtonElement){
  if(!checkVouchers||busy.current||voucherLocked||!safe||!valid)return
  voucherFocusSource.current=source.ownerDocument.activeElement===source?source:null
  busy.current=true
  setVoucherNotice(null)
  setVouchersVerified(false)
  setPending(true)
  try {
   const result=await checkVouchers(lines.map(({productId,quantity,price})=>({productId,quantity,price})),voucherPolicy)
   if(result==='matching')setVouchersVerified(true)
   else{
    setVoucherNotice(result)
    if(result==='changed')setCart({basket:new Map(),cups:0})
   }
  }catch{setVoucherNotice('unavailable')}
  finally{busy.current=false;setPending(false)}
 }
 async function selectTender(method:MerchTender,source:HTMLButtonElement){
  if(busy.current||cashLocked)return
  setFailed(false)
  if(!checkCash){setTender(method);return}
  if(!safe||!valid||method!=='cash')return
  cashFocusSource.current=source.ownerDocument.activeElement===source?source:null
  busy.current=true
  setTender(null)
  setVerifiedCashOrder(null)
  setCashNotice(null)
  setPending(true)
  try {
   const result=await checkCash(cashLines)
   if(result==='matching'){setVerifiedCashOrder(cashOrder);setTender(method)}
   else{
    setCashNotice(result)
    if(result==='changed')setCart({basket:new Map(),cups:0})
   }
  }catch{setCashNotice('unavailable')}
  finally{busy.current=false;setPending(false)}
 }
 async function finish(){
  if(!canPay||busy.current||completed)return
  busy.current=true
  setFailed(false)
  setPending(true)
  try {
   const sale={total:displayedTotal,tender:mode==='merch'?tender:null,cashGrossCents,lines:lines.map(({productId,name,quantity})=>({productId,name,quantity})),practiceCups:settledCups?.chargedCups,received:track?receivedUnits/2:undefined,receivedHalfPieces:track?receivedHalfPieces:undefined}
   const items=lines.map(({productId,quantity,price})=>({productId,quantity,price}))
   const saved=props.mode==='bar'?await props.recordOrder({collected:track?receivedUnits/2:total,receivedHalfPieces:track?receivedHalfPieces:0,lines:items,...(eco&&settledCups?{ecoCup:{revision:eco.revision,returned:settledCups.chargedCups}}:{})}):
    tender!==null&&await props.recordOrder({tender,totalCents:displayedTotal,lines:lines.map(({productId,quantity,price})=>({productId,quantity,price}))})
   if(saved){
    setCart({basket:new Map(),cups:0})
    setReceived(emptyReceived)
    setVouchersVerified(false)
    setCompleted(sale)
   }else setFailed(true)
  }catch{setFailed(true)}
  finally{busy.current=false;setPending(false)}
 }
 if(completed)return <section className={styles.register} aria-labelledby={helpId}>
  <h2 id={helpId} ref={receiptHeading} tabIndex={-1}>{recorded}</h2>
  <ul className={styles.receipt}>{completed.lines.map(line=><li key={line.productId}>
   <strong>{line.quantity}×</strong> {line.name}
  </li>)}</ul>
  {completed.practiceCups!==undefined&&<p>{cupLabel}: {completed.practiceCups}</p>}
  {completed.tender&&<p>{merchTenderLabels[completed.tender]}</p>}
  {completed.cashGrossCents!==undefined?<dl className={styles.voucherTotals} data-merch-receipt-cash>
   <dt>{grossLabel}</dt><dd data-merch-unrounded>{price(completed.cashGrossCents)}</dd>
   <dt>{cashLabel}</dt><dd className={styles.total} data-merch-rounded>{price(completed.total)}</dd>
  </dl>:<p className={styles.receiptTotal}><strong>{track?dueLabel:totalLabel}</strong> <span>{price(completed.total)}</span></p>}
  {completed.received!==undefined&&<p className={styles.receiptTotal}><strong>{receivedLabel}</strong> <span data-bar-receipt-collected>{price(completed.received)}</span></p>}
  {!!completed.receivedHalfPieces&&<p className={styles.receiptTotal}><strong>{halfPiecesLabel}</strong> <span data-bar-receipt-half-pieces>{completed.receivedHalfPieces}</span></p>}
  {receivedShift!==undefined&&<p className={styles.receiptTotal}><strong>{shiftLabel}</strong> <span data-bar-shift-collected>{price(receivedShift)}</span></p>}
  <footer className={styles.actions}>
   <button className={styles.next} type="button" onClick={()=>{restoreMenuFocus.current=true;setMenu(menus[0]);setTender(null);setCompleted(null)}}>{next}</button>
  </footer>
 </section>
 const visible=products.filter(product=>product.menu===menu)
 return <section className={styles.register} aria-label={title} aria-busy={pending}>
  <div className={styles.menus} aria-label={title} role="group">
   {menus.map((category,index)=><button type="button" key={category} data-menu={category} ref={index===0?firstMenu:undefined}
    aria-pressed={menu===category} onClick={()=>setMenu(category)}>
    {labels[index]}
   </button>)}
  </div>
  <p id={helpId} className={styles.help}>{help}</p>
  {visible.length?<div className={styles.grid}>{visible.map(product=><Tile key={product.id}
   product={product} count={basket.get(product.id)??0} disabled={pending||voucherLocked||cashLocked}
   change={delta=>change(product,delta)} price={price(product.price)} soldOut={soldOut} helpId={helpId} quantityLabel={quantityLabels[locale]}/>)}</div>:
   <p>{empty}</p>}
  {useCups&&<fieldset className={styles.cupPractice} aria-describedby={helpId+'-cup'}>
   <legend>{cupLabel}</legend>
   <div>
    <button type="button" aria-label={removeCup} disabled={pending||voucherLocked||!settledCups?.chargedCups} onClick={()=>changeCup(-1)}>−</button>
    <span aria-live="polite" data-practice-cups={practice?true:undefined} data-signed-cups={signedBar&&eco?true:undefined}>{settledCups?.chargedCups??0}</span>
    <button type="button" aria-label={addCup} disabled={pending||voucherLocked||!canMarkCup} onClick={()=>changeCup(1)}>+</button>
   </div>
   <p id={helpId+'-cup'} className={styles.help}>{eco?signedCupHelp:cupHelp}</p>
   {eco&&settledCups&&settledCups.drinksRequiringCup>0&&<dl className={styles.voucherTotals}>
    <dt>{cupDepositLabel}</dt><dd data-bar-cup-deposit>{price(cupDeposit/2)}</dd>
    <dt>{cupReturnLabel}</dt><dd data-bar-cup-deduction>{price(cupDeduction/2)}</dd>
   </dl>}
  </fieldset>}
  {track&&(basket.size>0||receivedUnits>0)&&<fieldset className={styles.cupPractice}>
   <legend>{receivedLabel}</legend>
   {checkVouchers&&!vouchersVerified&&<button type="button" disabled={pending||!safe||!valid} onClick={event=>void verifyVouchers(event.currentTarget)}>{barTenderWords[locale][0]}</button>}
   {voucherLocked&&<p className={styles.help}>{barTenderWords[locale][3]}</p>}
   <div className="flex flex-wrap">
    <button type="button" ref={firstVoucherCount} disabled={pending||voucherDisabled} aria-label={oneLabel} onClick={()=>receive(1)}>+ {price(1)}</button>
    {voucherPolicy&&voucherPolicy.vouchersPerStrip>1&&<button type="button" disabled={pending||voucherDisabled} aria-label={stripLabel} onClick={()=>receive(voucherPolicy.vouchersPerStrip)}>+ {price(voucherPolicy.vouchersPerStrip)}</button>}
    {allowHalf&&<button type="button" disabled={pending||voucherDisabled} aria-label={halfLabel} onClick={()=>receive(.5)}>+ {price(.5)}</button>}
    <button type="button" disabled={pending||!(checkVouchers?voucherLocked:receivedUnits>0)}
     onClick={()=>{if(!busy.current){props.releaseTender?.();setReceived(emptyReceived);setVouchersVerified(false);setFailed(false)}}}>
     {checkVouchers?barTenderWords[locale][4]:clearReceivedLabel}</button>
   </div>
   {receivedUnits>0&&!matched&&<p className={styles.help}>{invalidDenomination?halvesDisallowed:mismatch}</p>}
  </fieldset>}
  <footer className={styles.actions}>
   {failed&&<p role="alert">{error}</p>}
   {voucherNotice&&<p role="alert" data-staff-bar-tender-status={voucherNotice}>{barTenderWords[locale][voucherNotice==='changed'?2:1]}</p>}
   {cashNotice&&<p role="alert" data-staff-merch-tender-status={cashNotice}>{merchTenderStatus[locale][cashNotice]}</p>}
   {tooBig&&<p role="status">{tooBigLabel}</p>}
   {shortage&&<p role="status" id={helpId+'-shortage'}>{practiceShortage[locale]}</p>}
   {mode==='merch'&&!props.preview&&basket.size>0&&<div className={styles.tenders} role="group" aria-label={merchLabels[locale][3]}>
    {(cashOnly?merchMethods.slice(0,1):merchMethods).map(method=><button type="button" key={method} aria-pressed={tender===method}
     disabled={pending||cashLocked||Boolean(checkCash&&(!safe||!valid))} onClick={event=>void selectTender(method,event.currentTarget)}>{cashOnly?cashOnlyLabel[locale]:merchTenderLabels[method]}</button>)}
   </div>}
   {cashLocked&&<div data-staff-merch-cash-reset>
    <p id={helpId+'-cash-return'}>{staffCashReturn[locale][1]}</p>
    <button type="button" disabled={pending} aria-describedby={helpId+'-cash-return'} onClick={()=>{
     if(busy.current)return
     props.releaseTender?.();setTender(null);setVerifiedCashOrder(null);setCashNotice(null);setFailed(false)
    }}>{staffCashReturn[locale][0]}</button>
   </div>}
   {track?<dl className={styles.voucherTotals} aria-live="polite">
    <dt>{dueLabel}</dt><dd className={styles.total} data-bar-due>{price(displayedTotal)}</dd>
    <dt>{receivedLabel}</dt><dd data-bar-collected>{price(receivedUnits/2)}</dd>
    {receivedHalfPieces>0&&<><dt>{halfPiecesLabel}</dt><dd data-bar-half-pieces>{receivedHalfPieces}</dd></>}
    {receivedShift!==undefined&&<><dt>{shiftLabel}</dt><dd data-bar-shift-collected>{price(receivedShift)}</dd></>}
   </dl>:cashGrossCents!==undefined?<dl className={styles.voucherTotals} aria-live="polite" data-merch-matching-cash>
    <dt>{grossLabel}</dt><dd data-merch-unrounded>{price(cashGrossCents)}</dd>
    <dt>{cashLabel}</dt><dd><output className={styles.total} data-merch-rounded>{price(displayedTotal)}</output></dd>
   </dl>:<output className={styles.total}>{price(displayedTotal)}</output>}
   <div>
    <button type="button" disabled={(!basket.size&&!receivedUnits)||pending||voucherLocked||cashLocked} onClick={()=>{if(!busy.current&&!voucherLocked&&!cashLocked){props.releaseTender?.();setCart({basket:new Map(),cups:0});setReceived(emptyReceived);setTender(null);setCashNotice(null);setVouchersVerified(false);setVoucherNotice(null);setFailed(false)}}}>{cancel}</button>
    <button type="button" ref={finishButton} disabled={!canPay||pending} aria-describedby={shortage?helpId+'-shortage':undefined}
     onKeyDown={event=>{if(cashOnly&&event.repeat&&(event.key==='Enter'||event.key===' '))event.preventDefault()}}
     onClick={()=>void finish()}>{cashOnly?cashCheckoutLabel[locale]:checkout}</button>
   </div>
  </footer>
 </section>
}
