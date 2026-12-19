export const standardTokenAmounts=[200,500,1000,2000,5000] as const
export const maxTokenTiles=12
export const standardTokenMinimum=1000
const maxOrderCents=500_000
export const maxTokenOrderVouchers=1000
export const maxTokenTileQuantity=999
const integerAmount=(number:unknown):number is number=>
 typeof number==='number'&&Number.isSafeInteger(number)&&number>0&&number<=maxOrderCents

export type TokenSettings={voucherCents:number;vouchersPerStrip:number;allowHalf:boolean;minimumCents:number;amounts:readonly number[]}
export type TokenSettingsWithCup=TokenSettings & {ecoCupCents?:number}
export function sameTokenTariff(saved:TokenSettingsWithCup,expected:TokenSettingsWithCup):boolean{
 return saved.voucherCents===expected.voucherCents&&saved.vouchersPerStrip===expected.vouchersPerStrip&&
  saved.allowHalf===expected.allowHalf&&saved.minimumCents===expected.minimumCents&&saved.ecoCupCents===expected.ecoCupCents&&
  saved.amounts.length===expected.amounts.length&&saved.amounts.every((amount,index)=>amount===expected.amounts[index])
}
export type TokenBasket=readonly number[]
export const tokenBasketFor=(amounts:readonly number[]):TokenBasket=>amounts.map(()=>0)
export const emptyTokenBasket:TokenBasket=tokenBasketFor(standardTokenAmounts)

export function validTokenAmounts(amounts:unknown):amounts is TokenSettings['amounts']{
 return Array.isArray(amounts)&&amounts.length>=1&&amounts.length<=maxTokenTiles&&[...amounts].every(integerAmount)&&new Set(amounts).size===amounts.length
}

/** Currency is entered in euros, never parsed through a binary fraction. */
export function tokenEurosToCents(value:string):number|null{
 const match=/^(\d{1,4})(?:[,.](\d{1,2}))?$/.exec(value.trim())
 if(!match)return null
 const cents=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'))
 return integerAmount(cents)?cents:null
}
const validStripSize=(size:unknown):size is number=>typeof size==='number'&&Number.isSafeInteger(size)&&size>=1&&size<=1000
function gcd(first:number,second:number):number{
 while(second!==0){const next=first%second;first=second;second=next}
 return first
}

/** Exact bounded knapsack: at least one whole-voucher checkout must fit
 * the same cash order limits as the operator. Scaling by the denomination
 * GCD and checking single-tile witnesses keeps ordinary tariffs cheap. */
export function hasWholeVoucherPurchase(voucherCents:number,minimumCents:number,amounts:readonly number[]):boolean{
 if(!integerAmount(voucherCents)||!integerAmount(minimumCents)||!validTokenAmounts(amounts))return false
 const maxTotal=Math.min(maxOrderCents,voucherCents*maxTokenOrderVouchers)
 if(minimumCents>maxTotal)return false
 let divisor=0
 for(const value of amounts){
  divisor=gcd(divisor,value)
  const common=value/gcd(value,voucherCents)*voucherCents
  if(Math.ceil(minimumCents/common)*common<=Math.min(maxTotal,value*maxTokenTileQuantity))return true
 }
 const cap=Math.floor(maxTotal/divisor)
 const step=voucherCents/gcd(voucherCents,divisor)
 const first=Math.ceil(minimumCents/(divisor*step))*step
 if(first>cap)return false
 const denominations=amounts.map(value=>value/divisor).filter(value=>value<=cap)
 if(denominations.length<2)return false // a single amount was already checked
 // After processing a denomination, each amount stores how many more
 // copies of that denomination may be used, or -1 if it is unreachable.
 const remaining=new Int16Array(cap+1).fill(-1)
 remaining[0]=0
 for(const denomination of denominations){
  for(let amount=0;amount<=cap;amount++){
   if(remaining[amount]>=0)remaining[amount]=maxTokenTileQuantity
   else if(amount>=denomination&&remaining[amount-denomination]>0)remaining[amount]=remaining[amount-denomination]-1
  }
  for(let amount=first;amount<=cap;amount+=step)if(remaining[amount]>=0)return true
 }
 return false
}

export function inspectTokenSettings(voucher:string,minimum:string,amounts:readonly string[],strip:string,allowHalf=false):
 {status:'invalid'|'unreachable'}|{status:'ready';settings:TokenSettings}{
 const vouchersPerStrip=/^[1-9][0-9]{0,3}$/.test(strip.trim())?Number(strip.trim()):null
 const voucherCents=tokenEurosToCents(voucher),minimumCents=tokenEurosToCents(minimum)
 const parsedAmounts=amounts.map(tokenEurosToCents)
 if(typeof allowHalf!=='boolean'||!validStripSize(vouchersPerStrip)||voucherCents===null||minimumCents===null||!validTokenAmounts(parsedAmounts))return {status:'invalid'}
 if(!hasWholeVoucherPurchase(voucherCents,minimumCents,parsedAmounts))return {status:'unreachable'}
 return {status:'ready',settings:{voucherCents,vouchersPerStrip,allowHalf,minimumCents,amounts:parsedAmounts}}
}
export function normalizeTokenSettings(voucher:string,minimum:string,amounts:readonly string[],strip:string,allowHalf=false):TokenSettings|null{
 const result=inspectTokenSettings(voucher,minimum,amounts,strip,allowHalf)
 return result.status==='ready'?result.settings:null
}
export function tokenQuote(settings:TokenSettings,basket:TokenBasket){
 const {voucherCents,vouchersPerStrip,allowHalf,minimumCents,amounts}=settings
 if(typeof allowHalf!=='boolean'||!validStripSize(vouchersPerStrip)||!integerAmount(voucherCents)||!integerAmount(minimumCents)||!validTokenAmounts(amounts)||
   basket.length!==amounts.length||[...basket].some(n=>!Number.isSafeInteger(n)||n<0))return {status:'invalid' as const,totalCents:0,vouchers:null}
 const totalCents=basket.reduce((sum,n,i)=>sum+n*amounts[i],0)
 if(!Number.isSafeInteger(totalCents)||totalCents>Math.min(maxOrderCents,voucherCents*maxTokenOrderVouchers)||
   basket.some(n=>n>maxTokenTileQuantity))return {status:'limit' as const,totalCents:0,vouchers:null}
 // Tokens sells whole vouchers only. allowHalf controls how the bar accepts paper.
 const vouchers=totalCents%voucherCents===0?totalCents/voucherCents:null
 if(totalCents<minimumCents)return {status:'below-minimum' as const,totalCents,vouchers}
 if(vouchers===null)return {status:'not-divisible' as const,totalCents,vouchers:null}
 return {status:'ready' as const,totalCents,vouchers}
}
export function changeTokenBasket(settings:TokenSettings,basket:TokenBasket,index:number,delta:1|-1):TokenBasket{
 if(!Number.isInteger(index)||index<0||index>=settings.amounts.length||index>=basket.length)return basket
 const next=[...basket]
 next[index]=Math.max(0,next[index]+delta)
 return tokenQuote(settings,next).status==='limit'?basket:next
}

/** A strip is a packaging count, not a second price unit. */
export function splitTokenVouchers(vouchers:number,size:number){
 if(!validStripSize(size)||!Number.isSafeInteger(vouchers*2)||vouchers<0)return null
 const whole=Math.floor(vouchers)
 return {strips:Math.floor(whole/size),loose:whole%size,half:vouchers!==whole}
}
