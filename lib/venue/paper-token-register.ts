export const standardTokenAmounts=[200,500,1000,2000,5000] as const
export const maxTokenTiles=12
export const standardTokenMinimum=1000
const maxOrderCents=500_000
const integerAmount=(number:unknown):number is number=>
 typeof number==='number'&&Number.isSafeInteger(number)&&number>0&&number<=maxOrderCents

export type TokenSettings={voucherCents:number;vouchersPerStrip:number;allowHalf:boolean;minimumCents:number;amounts:readonly number[]}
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
export function normalizeTokenSettings(voucher:string,minimum:string,amounts:readonly string[],strip:string,allowHalf=false):TokenSettings|null{
 const vouchersPerStrip=/^[1-9][0-9]{0,3}$/.test(strip.trim())?Number(strip.trim()):null
 const voucherCents=tokenEurosToCents(voucher),minimumCents=tokenEurosToCents(minimum)
 const parsedAmounts=amounts.map(tokenEurosToCents)
 if(!validStripSize(vouchersPerStrip)||voucherCents===null||minimumCents===null||!validTokenAmounts(parsedAmounts))return null
 return {voucherCents,vouchersPerStrip,allowHalf,minimumCents,amounts:parsedAmounts}
}
export function tokenQuote(settings:TokenSettings,basket:TokenBasket){
 const {voucherCents,vouchersPerStrip,allowHalf,minimumCents,amounts}=settings
 if(typeof allowHalf!=='boolean'||!validStripSize(vouchersPerStrip)||!integerAmount(voucherCents)||!integerAmount(minimumCents)||!validTokenAmounts(amounts)||
   basket.length!==amounts.length||[...basket].some(n=>!Number.isSafeInteger(n)||n<0))return {status:'invalid' as const,totalCents:0,vouchers:null}
 const totalCents=basket.reduce((sum,n,i)=>sum+n*amounts[i],0)
 if(!Number.isSafeInteger(totalCents)||totalCents>maxOrderCents)return {status:'limit' as const,totalCents:0,vouchers:null}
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
