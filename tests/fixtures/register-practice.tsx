'use client'

import {useRef,useState} from 'react'
import {PaperBarRegister,MerchTileRegister,type BarTile,type MerchTile} from '../../components/crew/paper-bar-register'
import {PaperTokenPractice} from '../../components/crew/paper-token-register'
import {PaperTokenSettingsForm,type TokenSettingsWithCup} from '../../components/administration/paper-token-settings-form'
import {standardTokenAmounts,standardTokenMinimum,type TokenSettings} from '../../lib/venue/paper-token-register'
import {RegisterCatalogEditor} from '../../components/administration/register-catalog-editor'
import {registerPhotoPreview} from '../../lib/venue/register-photo'
import {matchRegisterTemplate,makeRegisterTemplate,shiftCatalogTile,type CatalogTile,type CatalogTileInput,type RegisterTemplateLine} from '../../lib/venue/register-catalog'
import {expectedTenderTotal} from '../../lib/venue/paper-register'
import {ecoCupVoucherUnits,reconcileBarCups} from '../../lib/venue/eco-cup-credit'
import type {BarEcoMark} from '../../lib/venue/register-checkout-intent'
import {barVoucherHalfUnits} from '../../lib/venue/voucher-handout'

const copy={
 nl:['Kassa oefenen op Main','Dit is een oefenevenement. Geen echt geld, PayPal-verbinding of gedeelde voorraad.','Oefenshift starten','Oefenshift stoppen','Herbeginnen','Drank','Merch','Administratie','Bonnetjes uitgegeven','Bonnetjes ingenomen','Alles wordt in dit tabblad bijgehouden.'],
 en:['Register practice on Main','This is a practice event. No real money, PayPal connection or shared stock.','Start practice shift','End practice shift','Start over','Drinks','Merch','Administration','Vouchers issued','Vouchers redeemed','Everything stays in this tab.'],
 fr:['Caisse d’essai sur Main','Événement d’essai. Pas de paiement réel, de connexion PayPal ou de stock partagé.','Démarrer le service d’essai','Arrêter le service d’essai','Recommencer','Boissons','Merch','Administration','Tickets distribués','Tickets utilisés','Tout reste dans cet onglet.'],
 de:['Kasse auf Main ausprobieren','Testveranstaltung. Kein Echtgeld, keine PayPal-Verbindung und kein gemeinsamer Bestand.','Testschicht starten','Testschicht beenden','Neu beginnen','Getränke','Merch','Verwaltung','Bons ausgegeben','Bons eingelöst','Alles bleibt in diesem Tab.'],
} as const
type Locale=keyof typeof copy
type Panel='tokens'|'bar'|'merch'|'admin'
const tokensLabel={nl:'Tokens',en:'Tokens',fr:'Jetons',de:'Token'} as const
const practiceTariff:TokenSettings={voucherCents:200,vouchersPerStrip:5,allowHalf:false,minimumCents:standardTokenMinimum,amounts:standardTokenAmounts}
type Media=Record<string,string>
const starterCatalog: CatalogTile[]=[
 {id:'tile-cola',station:'bar',menu:'softs',name:'Cola',description:'',inventoryItemId:'stock-cola',voucherPrice:2},
 {id:'tile-water',station:'bar',menu:'softs',name:'Plat water',description:'',inventoryItemId:'stock-water',voucherPrice:1},
 {id:'tile-pils',station:'bar',menu:'strongs',name:'Pils',description:'',inventoryItemId:'stock-pils',voucherPrice:2},
 {id:'tile-food',station:'bar',menu:'food',name:'Food',description:'',inventoryItemId:'stock-food',voucherPrice:4},
 {id:'tile-shirt',station:'merch',menu:'t-shirts',name:'Up Till Dawn T-shirt',description:'',inventoryItemId:'stock-shirt',priceCents:2000},
 {id:'tile-hoodie',station:'merch',menu:'hoodies',name:'Hoodie',description:'',inventoryItemId:'stock-hoodie',priceCents:3500},
 {id:'tile-cap',station:'merch',menu:'accessories',name:'Cap',description:'',inventoryItemId:'stock-cap',priceCents:1200},
]
const inventory=[
 ...starterCatalog.map(tile=>({id:tile.inventoryItemId,name:tile.name,catalogItemId:tile.inventoryItemId.replace('stock-','catalog-')})),
 ...['Fanta','Sprite','Energy','Blond','Wrap','T-shirt XL','Hoodie M','Totebag','Sticker'].map((name,index)=>({
  id:'extra-stock-'+index,name,catalogItemId:'extra-catalog-'+index,
 })),
]
const startStock=()=>Object.fromEntries(inventory.map((row,index)=>[row.id,Math.max(3,12-index)]))
export function RegisterPractice({locale,backLabel}:{locale:Locale;backLabel:string}){
 const [active,setActive]=useState(false)
 const [panel,setPanel]=useState<Panel>('admin')
 const [tiles,setTiles]=useState(starterCatalog)
 const [stock,setStock]=useState(startStock)
 const [issued,setIssued]=useState(0)
 const [redeemed,setRedeemed]=useState(0)
 const [shiftRedeemed,setShiftRedeemed]=useState(0)
 const [images,setImages]=useState<Media>({})
 const [templates,setTemplates]=useState<Partial<Record<'bar'|'merch',RegisterTemplateLine[]>>>({})
 const [templateImages,setTemplateImages]=useState<Partial<Record<'bar'|'merch',Media>>>({})
 const [tokenSettings,setTokenSettings]=useState<TokenSettingsWithCup>()
 const tariff=tokenSettings??practiceTariff
 const configuredCup=tokenSettings?.ecoCupCents
 const cupUnits=configuredCup===undefined?null:ecoCupVoucherUnits(configuredCup,tariff.voucherCents,tariff.allowHalf)
 const practiceEco=cupUnits===null?undefined:{revision:1,unitHalfUnits:cupUnits}
 const issuedNow=useRef(0)
 const [version,setVersion]=useState(0)
 const [title,warning,start,stop,reset,bar,merch,admin,out,incoming,local]=copy[locale]
 const button='rounded-xl border px-3 py-2 font-semibold aria-pressed:border-violet-500 aria-pressed:bg-violet-500/20'
 function clear(){
  issuedNow.current=0;setActive(false);setPanel('admin');setTiles(starterCatalog);setStock(startStock());setIssued(0)
  setRedeemed(0);setShiftRedeemed(0);setTokenSettings(undefined);setImages({});setTemplates({});setTemplateImages({});setVersion(v=>v+1)
 }
 function buy(station:'bar'|'merch',lines:{productId:string;quantity:number}[],total:number,tender?:'cash'|'paypal_qr',markedCup?:BarEcoMark){
  if(!active)return false
  let price=0
  const quantities={...stock}
  const seen=new Set<string>()
  for(const line of lines){
   const tile=tiles.find(row=>row.id===line.productId&&row.station===station)
   if(!tile||seen.has(tile.inventoryItemId)||!Number.isSafeInteger(line.quantity)||line.quantity<1||quantities[tile.inventoryItemId]<line.quantity)return false
   seen.add(tile.inventoryItemId)
   quantities[tile.inventoryItemId]-=line.quantity
   const unit=tile.station==='bar'?barVoucherHalfUnits(tile.voucherPrice,tariff.allowHalf):tile.priceCents
   if(unit===null)return false
   price+=line.quantity*unit
  }
  if(!lines.length)return false
  if(station==='bar'){
   if(practiceEco){
    if(markedCup?.revision!==practiceEco.revision)return false
    const cups=reconcileBarCups(tiles.flatMap(tile=>tile.station==='bar'?[{
     id:tile.id,kind:tile.menu==='food'?'food' as const:'drink' as const,
    }]:[]),lines,markedCup.returned)
    if(!cups||cups.removedCups>0)return false
    price+=(cups.drinksRequiringCup-cups.chargedCups)*practiceEco.unitHalfUnits
   }else if(markedCup)return false
   if(price!==total*2||total>issued-redeemed)return false
   setRedeemed(value=>value+total)
   setShiftRedeemed(value=>value+total)
  }else if(!tender||expectedTenderTotal(price,tender)!==total)return false
  setStock(quantities)
  return true
 }
 async function save(tileId:string|null,input:CatalogTileInput,photo:File|null){
  if(tiles.some(tile=>tile.id!==tileId&&tile.station===input.station&&tile.inventoryItemId===input.inventoryItemId))return false
  const key=tileId??crypto.randomUUID()
  if(photo){
   try{
    const preview=await registerPhotoPreview(photo)
    setImages(value=>({...value,[key]:preview}))
   }catch{return false}
  }
  setTiles(previous=>tileId?previous.map(tile=>tile.id===tileId?{id:key,...input}:tile):[...previous,{id:key,...input}])
  return true
 }
 const forBar=tiles.flatMap((tile):BarTile[]=>tile.station==='bar'?[{
  id:tile.id,name:tile.name,description:tile.description,color:tile.color,menu:tile.menu,vouchers:tile.voucherPrice,
  available:stock[tile.inventoryItemId]??0,imageSrc:images[tile.id],
 }]:[])
 const forMerch=tiles.flatMap((tile):MerchTile[]=>tile.station==='merch'?[{
  id:tile.id,name:tile.name,description:tile.description,color:tile.color,menu:tile.menu,priceCents:tile.priceCents,
  available:stock[tile.inventoryItemId]??0,imageSrc:images[tile.id],
 }]:[])
 return <main className="mx-auto max-w-3xl space-y-4 p-3 md:p-6">
  <a href="/god-mode" className={button}>{backLabel}</a>
  <h1 className="text-2xl font-black">{title}</h1>
  <p className="rounded-xl border border-amber-500 p-3"><strong>{warning}</strong> {local}</p>
  <div className="flex flex-wrap gap-2">
   <button className={button} type="button" onClick={()=>{if(!active)setShiftRedeemed(0);setActive(!active);setPanel(active?'admin':'tokens')}}>{active?stop:start}</button>
   <button className={button} type="button" onClick={clear}>{reset}</button>
  </div>
  <p aria-live="polite">{out}: {issued} · {incoming}: {redeemed}</p>
  <nav className="flex flex-wrap gap-2" aria-label={title}>
   {active&&<button type="button" className={button} aria-pressed={panel==='tokens'} onClick={()=>setPanel('tokens')}>{tokensLabel[locale]}</button>}
   {active&&<button type="button" className={button} aria-pressed={panel==='bar'} onClick={()=>setPanel('bar')}>{bar}</button>}
   {active&&<button type="button" className={button} aria-pressed={panel==='merch'} onClick={()=>setPanel('merch')}>{merch}</button>}
   <button type="button" className={button} aria-pressed={panel==='admin'} onClick={()=>setPanel('admin')}>{admin}</button>
  </nav>
  {active&&panel==='tokens'&&<PaperTokenPractice settings={tariff} locale={locale} recordPracticeHandout={count=>{
   if(!active||!Number.isSafeInteger(count)||count<=0||issuedNow.current+count>1000)return false
   issuedNow.current+=count;setIssued(issuedNow.current);return true
  }}/>}
  {active&&panel==='bar'&&<PaperBarRegister key={version} cupPractice voucherPolicy={{...tariff,ecoCup:practiceEco}} availablePracticeVouchers={issued-redeemed} receivedShift={shiftRedeemed} locale={locale} products={forBar} recordOrder={async order=>buy('bar',order.lines,order.collected,undefined,order.ecoCup)}/>}
  {active&&panel==='merch'&&<MerchTileRegister key={version} locale={locale} products={forMerch} recordOrder={async order=>buy('merch',order.lines,order.totalCents,order.tender)}/>}
  {panel==='admin'&&<><RegisterCatalogEditor locale={locale} tiles={tiles.map(tile=>({...tile,imageSrc:images[tile.id]}))} inventory={inventory} saveTile={save}
   archiveTile={async id=>{setTiles(previous=>previous.filter(tile=>tile.id!==id));return true}}
   reorderTiles={async (id,direction)=>{
    const next=shiftCatalogTile(tiles,id,direction)
    if(!next)return false
    setTiles(next)
    return true
   }}
   templateActions={{defaults:templates,saveDefault:async station=>{
    const snapshot=makeRegisterTemplate(station,tiles,inventory)
    if(!snapshot)return false
    const photos:Media={}
    for(const tile of tiles)if(tile.station===station&&images[tile.id])photos[tile.inventoryItemId]=images[tile.id]
    setTemplates(current=>({...current,[station]:snapshot}));setTemplateImages(current=>({...current,[station]:photos}))
    return true
   },applyDefault:async station=>{
    const rows=matchRegisterTemplate(station,templates[station]??[],tiles,inventory)
    if(!rows)return false
    const creates=rows.map(row=>({...row,id:crypto.randomUUID()}))
    const photos:Media={}
    for(const tile of creates){
     const photo=templateImages[station]?.[tile.inventoryItemId]
     if(photo)photos[tile.id]=photo
    }
    setImages(current=>({...current,...photos}));setTiles(previous=>[...previous,...creates]);return true
   }}}/>
   <PaperTokenSettingsForm key={version} saved={tariff} locked={issued>0} locale={locale} saveSettings={async settings=>{setTokenSettings(settings);return true}}/>
  </>}
 </main>
}
