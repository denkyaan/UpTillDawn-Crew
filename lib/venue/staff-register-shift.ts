import {expectedTenderTotal} from './paper-register.ts'
import type {CheckoutScope} from './register-checkout-intent.ts'

type RegisterTotals={receiptCount:number;originalCashSalesCents:number;bookedCashCents:number;issuedHalfUnits:number;redeemedHalfUnits:number}
export type StaffRegisterShift=CheckoutScope&{totals:RegisterTotals}
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0

/** Only the current actor's signed station totals; never use a previous scope or event-level amount. */
export function readStaffRegisterShift(scope:CheckoutScope,input:unknown):StaffRegisterShift|null{
 if(!record(input)||input.station!==scope.station||input.eventId!==scope.eventId||
  input.workplaceId!==scope.workplaceId||input.workSessionId!==scope.workSessionId||!record(input.totals))return null
 const {receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}=input.totals
 if(!amount(receiptCount)||!amount(originalCashSalesCents)||!amount(bookedCashCents)||!amount(issuedHalfUnits)||!amount(redeemedHalfUnits)||
  (scope.station==='bar'&&(originalCashSalesCents!==0||bookedCashCents!==0||issuedHalfUnits!==0))||
  (scope.station==='tokens'&&(redeemedHalfUnits!==0||issuedHalfUnits%2!==0))||
  (scope.station==='merch'&&(issuedHalfUnits!==0||redeemedHalfUnits!==0))||
  (receiptCount===0&&[originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits].some(Boolean)))return null
 // Each paid receipt contributes positive cash with at most two cents of rounding.
 // Each bar receipt redeems at least one half unit; each token receipt issues at least one whole voucher.
 if(scope.station==='bar' ? redeemedHalfUnits<receiptCount :
  originalCashSalesCents<receiptCount||bookedCashCents<receiptCount||
  Math.ceil(Math.abs(bookedCashCents-originalCashSalesCents)/2)>receiptCount||
  (scope.station==='tokens'&&issuedHalfUnits/2<receiptCount))return null
 // One cash receipt has an exact rounding result. Multi-receipt totals
 // cannot reliably be rounded again because each order was rounded separately.
 if(scope.station!=='bar'&&receiptCount===1&&
  (originalCashSalesCents>5_000_000||bookedCashCents!==expectedTenderTotal(originalCashSalesCents,'cash')))return null
 return {...scope,totals:{receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}}
}

/** Format verified nonnegative cents without converting the fractional euro to binary. */
export function formatRegisterEuroCents(cents:number,locale:string):string{
 const remainder=cents%100
 return new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'}).formatToParts((cents-remainder)/100)
  .map(part=>part.type==='fraction'?String(remainder).padStart(2,'0'):part.value).join('')
}
