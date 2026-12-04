'use client'

import {useEffect,useId,useRef,useState,type CSSProperties} from 'react'
import {reconcileBarCups} from '../../lib/venue/eco-cup-credit'
import {barMenus,type BarMenu} from '../../lib/venue/paper-register'
import {barTileQuantity,moveBarTilePress,releaseBarTilePress,type BarTilePress} from '../../lib/venue/bar-tile-gesture'
import {merchLabels,merchMenus,merchTenderLabels,registerDisplayedTotal,type MerchMenu,type MerchTender} from '../../lib/venue/register-menu'
import styles from './paper-bar-register.module.css'

type TileBase={id:string;name:string;description?:string;color?:string;available:number;imageSrc?:string}
type RegisterMenu=BarMenu|MerchMenu
type RegisterTile=TileBase&{menu:RegisterMenu;price:number;requiresCup?:boolean}
export type BarTile=TileBase&{menu:BarMenu;vouchers:number;requiresCup?:boolean}
export type MerchTile=TileBase&{menu:MerchMenu;priceCents:number}
type Line={productId:string;quantity:number}
export type BarOrder={lines:Line[];collected:number}
export type MerchOrder={lines:Line[];tender:MerchTender;totalCents:number}
type CompletedOrder={lines:(Line&{name:string})[];total:number;tender:MerchTender|null;practiceCups?:number}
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
 return <>  <span className={styles.photo} aria-hidden="true">{product.imageSrc?
   // eslint-disable-next-line @next/next/no-img-element -- Catalogue images come from the authorized workpost model.
   <img alt="" src={product.imageSrc} draggable={false}/>:
   product.menu==='food'?'🍽️':merchMenus.some(menu=>menu===product.menu)?'🛍️':'🥤'}</span>
  {count>0&&<span className={styles.count} aria-hidden="true">{count}</span>}
  <span className={styles.name}>{product.name}</span>
  <span className={styles.price}>{price}</span>
  {product.description&&<span className={styles.price}>{product.description}</span>}</>
}

type Locale=keyof typeof words
type BarProps={products:readonly BarTile[];locale:Locale;preview?:boolean;cupPractice?:boolean;recordOrder:(order:BarOrder)=>Promise<boolean>}
type MerchProps={products:readonly MerchTile[];locale:Locale;preview?:boolean;recordOrder:(order:MerchOrder)=>Promise<boolean>}
type RegisterProps={products:readonly RegisterTile[];locale:Locale;preview?:boolean}&(
 {mode:'bar';recordOrder:BarProps['recordOrder'];cupPractice?:boolean}|{mode:'merch';recordOrder:MerchProps['recordOrder']}
)

/** UI only: true means the server confirmed a persisted order, never merely a selected payment method. */
export function PaperBarRegister({products,locale,recordOrder,preview,cupPractice}:BarProps){
 return <TileRegister mode="bar" products={products.map(product=>({...product,price:product.vouchers}))} locale={locale} recordOrder={recordOrder} preview={preview} cupPractice={cupPractice}/>
}
export function MerchTileRegister({products,locale,recordOrder,preview}:MerchProps){
 return <TileRegister mode="merch" products={products.map(product=>({...product,price:product.priceCents}))} locale={locale} recordOrder={recordOrder} preview={preview}/>
}
function TileRegister(props:RegisterProps){
 const {mode,products,locale}=props
 const menus=mode==='bar'?barMenus:merchMenus
 const [menu,setMenu]=useState<RegisterMenu>(menus[0])
 const [tender,setTender]=useState<MerchTender|null>(null)
 const [{basket,cups},setCart]=useState<{basket:ReadonlyMap<string,number>;cups:number}>(()=>({basket:new Map(),cups:0}))
 const [pending,setPending]=useState(false)
 const [failed,setFailed]=useState(false)
 const [completed,setCompleted]=useState<CompletedOrder|null>(null)
 const busy=useRef(false)
 const receiptHeading=useRef<HTMLHeadingElement>(null)
 const firstMenu=useRef<HTMLButtonElement>(null)
 const restoreMenuFocus=useRef(false)
 useEffect(()=>{
  if(completed)receiptHeading.current?.focus()
  else if(restoreMenuFocus.current){restoreMenuFocus.current=false;firstMenu.current?.focus()}
 },[completed])
 const helpId=useId()
 const [help,empty,soldOut,cancel,checkout,singular,plural,error,barTitle,recorded,totalLabel,next]=words[locale]
 const title=mode==='bar'?barTitle:merchLabels[locale][4]
 const labels=mode==='bar'?['Softs','Strongs','Food']:merchLabels[locale].slice(0,3)
 const euros=new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-IE',de:'de-BE'}[locale],{style:'currency',currency:'EUR'})
 const price=(number:number)=>mode==='merch'?euros.format(number/100):`${number} ${number===1?singular:plural}`
 const lines=products.flatMap(product=>{
  const quantity=basket.get(product.id)??0
  return quantity>0?[{productId:product.id,name:product.name,quantity,price:product.price,available:product.available}]:[]
 })
 const total=lines.reduce((sum,line)=>sum+line.quantity*line.price,0)
 const valid=lines.length===basket.size&&lines.every(line=>line.quantity<=line.available&&Number.isSafeInteger(line.price)&&line.price>0)
 const safe=Number.isSafeInteger(total)&&total>0&&total<=1_000_000_000
 const canPay=!props.preview&&safe&&valid&&(mode==='bar'||tender!==null)
 const displayedTotal=safe?registerDisplayedTotal(total,mode,tender):0
 const practice=props.mode==='bar'&&props.cupPractice===true
 const [cupLabel,addCup,removeCup,cupHelp]=cupWords[locale]
 const cupProducts=practice?products.map(p=>({id:p.id,kind:p.menu==='food'?'food' as const:'drink' as const,requiresCup:p.requiresCup})):[]
 function matchCups(current:ReadonlyMap<string,number>,requested:number){
  return reconcileBarCups(cupProducts,[...current].map(([productId,quantity])=>({productId,quantity})),requested)
 }
 const settledCups=practice?matchCups(basket,cups):null
 function changeCup(delta:number){
  if(!practice||busy.current)return
  setCart(previous=>({...previous,cups:matchCups(previous.basket,Math.max(0,Math.min(1000,previous.cups+delta)))?.chargedCups??0}))
 }
 function change(product:RegisterTile,delta:number){
  if(busy.current)return
  setFailed(false)
  setCart(previous=>{
   const current=previous.basket.get(product.id)??0
   const next=barTileQuantity(current,product.available,delta)
   if(next===current)return previous
   const copy=new Map(previous.basket)
   if(next===0)copy.delete(product.id)
   else copy.set(product.id,next)
   return {basket:copy,cups:practice?matchCups(copy,previous.cups)?.chargedCups??0:0}
  })
 }
 async function finish(){
  if(!canPay||busy.current||completed)return
  busy.current=true
  setFailed(false)
  setPending(true)
  try {
   const sale={total:displayedTotal,tender:mode==='merch'?tender:null,lines:lines.map(({productId,name,quantity})=>({productId,name,quantity})),practiceCups:settledCups?.chargedCups}
   const items=sale.lines.map(({productId,quantity})=>({productId,quantity}))
   const saved=props.mode==='bar'?await props.recordOrder({collected:total,lines:items}):
    tender!==null&&await props.recordOrder({tender,totalCents:displayedTotal,lines:items})
   if(saved){
    setCart({basket:new Map(),cups:0})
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
  <p className={styles.receiptTotal}><strong>{totalLabel}</strong> <span>{price(completed.total)}</span></p>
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
   product={product} count={basket.get(product.id)??0} disabled={pending}
   change={delta=>change(product,delta)} price={price(product.price)} soldOut={soldOut} helpId={helpId} quantityLabel={quantityLabels[locale]}/>)}</div>:
   <p>{empty}</p>}
  {practice&&<fieldset className={styles.cupPractice} aria-describedby={helpId+'-cup'}>
   <legend>{cupLabel}</legend>
   <div>
    <button type="button" aria-label={removeCup} disabled={pending||!settledCups?.chargedCups} onClick={()=>changeCup(-1)}>−</button>
    <span aria-live="polite" data-practice-cups>{settledCups?.chargedCups??0}</span>
    <button type="button" aria-label={addCup} disabled={pending||!settledCups?.drinksRequiringCup} onClick={()=>changeCup(1)}>+</button>
   </div>
   <p id={helpId+'-cup'} className={styles.help}>{cupHelp}</p>
  </fieldset>}
  <footer className={styles.actions}>
   {failed&&<p role="alert">{error}</p>}
   {mode==='merch'&&!props.preview&&basket.size>0&&<div className={styles.tenders} role="group" aria-label={merchLabels[locale][3]}>
    {(['cash','paypal_qr'] as const).map(method=><button type="button" key={method} aria-pressed={tender===method}
     disabled={pending} onClick={()=>{setTender(method);setFailed(false)}}>{merchTenderLabels[method]}</button>)}
   </div>}
   <output className={styles.total}>{price(displayedTotal)}</output>
   <div>
    <button type="button" disabled={!basket.size||pending} onClick={()=>{if(!busy.current){setCart({basket:new Map(),cups:0});setTender(null);setFailed(false)}}}>{cancel}</button>
    <button type="button" disabled={!canPay||pending} onClick={()=>void finish()}>{checkout}</button>
   </div>
  </footer>
 </section>
}
