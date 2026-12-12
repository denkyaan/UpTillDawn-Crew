import {maxTokenOrderVouchers,maxTokenTileQuantity,tokenQuote,type TokenBasket,type TokenSettings} from './paper-token-register.ts'
import {expectedTenderTotal} from './paper-register.ts'
import type {RegisterOrder} from './register-checkout-intent.ts'

type TokenTariff=Omit<TokenSettings,'allowHalf'>&{revision:number}
type TokenCashOrder=Extract<RegisterOrder,{station:'tokens'}>

/** Preview based on the exact tariff and selected tile counts. The signed
 * settlement must rederive price, revision and voucher count independently. */
export function tokenCashQuote(tariff:TokenTariff,basket:TokenBasket){
 const quote=tokenQuote({...tariff,allowHalf:false},basket)
 if(!Number.isSafeInteger(tariff.revision)||tariff.revision<1||tariff.revision>2_147_483_647)
  return {status:'invalid' as const}
 if(quote.status==='invalid'||quote.status==='limit')return {status:quote.status}
 if(quote.totalCents>tariff.voucherCents*maxTokenOrderVouchers||basket.some(count=>count>maxTokenTileQuantity))
  return {status:'limit' as const}
 if(quote.status!=='ready')return {status:quote.status}
 const tiles=tariff.amounts.flatMap((amountCents,index)=>{
  const quantity=basket[index]
  return quantity>0?[{amountCents,quantity}]:[]
 }).sort((a,b)=>a.amountCents-b.amountCents)
 return {status:'ready' as const,grossCents:quote.totalCents,cashCents:expectedTenderTotal(quote.totalCents,'cash'),vouchers:quote.vouchers,tiles}
}

export function prepareTokenCashOrder(tariff:TokenTariff,basket:TokenBasket,receivedCents:number):TokenCashOrder|null{
 const quote=tokenCashQuote(tariff,basket)
 if(quote.status!=='ready'||receivedCents!==quote.cashCents)return null
 return {station:'tokens',tariffRevision:tariff.revision,receivedCents,tiles:quote.tiles}
}
