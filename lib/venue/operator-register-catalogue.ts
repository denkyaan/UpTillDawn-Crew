import {barMenus,type BarMenu} from './paper-register.ts'
import {merchMenus,type MerchMenu} from './register-menu.ts'
import {hasWholeVoucherPurchase,validTokenAmounts,type TokenSettings} from './paper-token-register.ts'
import type {CheckoutScope} from './register-checkout-intent.ts'

export type BarEcoPolicy={revision:number;unitHalfUnits:number}
type Tile={id:string;name:string;color:string|null;price:number;available:number;hasPhoto?:boolean}
export type OperatorCatalogue=CheckoutScope&(
 {station:'tokens';tariff:Omit<TokenSettings,'allowHalf'>&{revision:number};tiles:[]}|
 {station:'bar';tariff:Pick<TokenSettings,'allowHalf'|'vouchersPerStrip'>&{ecoCup?:BarEcoPolicy};tiles:(Tile&{menu:BarMenu})[]}|
 {station:'merch';tariff:null;tiles:(Tile&{menu:MerchMenu})[]}
)

const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)
const row=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max
const exact=(x:Record<string,unknown>,keys:readonly string[])=>keys.length===Object.keys(x).length&&keys.every(k=>Object.hasOwn(x,k))

/** Normalize one trusted server response; never use it to authenticate or settle. */
export function readOperatorCatalogue(scope:CheckoutScope,input:unknown):OperatorCatalogue|null{
 if(!row(input)||!exact(input,['station','eventId','workplaceId','workSessionId','tariff','tiles'])||
  !uuid(scope.eventId)||!uuid(scope.workplaceId)||!uuid(scope.workSessionId)||
  input.station!==scope.station||input.eventId!==scope.eventId||input.workplaceId!==scope.workplaceId||
  input.workSessionId!==scope.workSessionId||!Array.isArray(input.tiles)||input.tiles.length>100)return null
 const {tariff}=input
 const identity={eventId:scope.eventId,workplaceId:scope.workplaceId,workSessionId:scope.workSessionId}
 if(scope.station==='tokens'){
  if(input.tiles.length||!row(tariff)||!exact(tariff,['voucherCents','vouchersPerStrip','minimumCents','amounts','revision'])||
   !integer(tariff.voucherCents,1,500_000)||!integer(tariff.vouchersPerStrip,1,1000)||!integer(tariff.minimumCents,1,500_000)||
   !validTokenAmounts(tariff.amounts)||!integer(tariff.revision,1,2_147_483_647)||
   !hasWholeVoucherPurchase(tariff.voucherCents,tariff.minimumCents,tariff.amounts))return null
  return {...identity,station:'tokens',tariff:{voucherCents:tariff.voucherCents,vouchersPerStrip:tariff.vouchersPerStrip,
   minimumCents:tariff.minimumCents,amounts:[...tariff.amounts],revision:tariff.revision},tiles:[]}
 }
 const bar=scope.station==='bar'
 if(!bar&&scope.station!=='merch')return null
 let barRules:Extract<OperatorCatalogue,{station:'bar'}>['tariff']|null=null
 if(bar&&row(tariff)&&typeof tariff.allowHalf==='boolean'&&integer(tariff.vouchersPerStrip,1,1000)){
  const withCup=Object.hasOwn(tariff,'ecoCup'),cup=tariff.ecoCup
  if(!exact(tariff,['allowHalf','vouchersPerStrip',...(withCup?['ecoCup']:[])]))return null
  if(withCup&&(!row(cup)||!exact(cup,['revision','unitHalfUnits'])||!integer(cup.revision,1,2_147_483_647)||
    !integer(cup.unitHalfUnits,1,200_000)||(!tariff.allowHalf&&cup.unitHalfUnits%2!==0)))return null
  barRules={allowHalf:tariff.allowHalf,vouchersPerStrip:tariff.vouchersPerStrip,...(withCup?{ecoCup:cup as BarEcoPolicy}:{})}
 }
 if(bar?!barRules:tariff!==null)return null
 const seen=new Set<string>(),barTiles:(Tile&{menu:BarMenu})[]=[],merchTiles:(Tile&{menu:MerchMenu})[]=[]
 for(const value of input.tiles){
  if(!row(value)||!exact(value,['id','name','color','menu','price','available',...(Object.hasOwn(value,'hasPhoto')?['hasPhoto']:[])])||!uuid(value.id)||seen.has(value.id)||
   typeof value.name!=='string'||value.name.length>160||!value.name.trim()||
   !(value.color===null||typeof value.color==='string'&&/^#[a-f0-9]{6}$/.test(value.color))||
   (Object.hasOwn(value,'hasPhoto')&&typeof value.hasPhoto!=='boolean')||
   !integer(value.price,1,bar?9999:9_999_999)||!integer(value.available,0,2_147_483_647))return null
  seen.add(value.id)
  const tile={id:value.id,name:value.name,color:value.color,price:value.price,available:value.available,...(value.hasPhoto===true?{hasPhoto:true}:{})}
  if(bar&&barMenus.includes(value.menu as BarMenu))barTiles.push({...tile,menu:value.menu as BarMenu})
  else if(!bar&&merchMenus.includes(value.menu as MerchMenu))merchTiles.push({...tile,menu:value.menu as MerchMenu})
  else return null
 }
 return barRules?{...identity,station:'bar',tariff:barRules,tiles:barTiles}:{...identity,station:'merch',tariff:null,tiles:merchTiles}
}
