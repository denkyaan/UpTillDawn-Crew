import {salesInstant} from './recorded-time.ts'

export type CashShiftScope={eventId:string;workplaceId:string;station:'tokens'|'merch';scheduledShiftId:string}
export type CashShiftPreview={status:'confirmed';bookedCents:number;receiptCount:number;fingerprint:string}
 | {status:'unattributed-history'|'limit-exceeded'}
export type CashShiftAttempt={requestId:string;fingerprint:string;openingCents:number;countedCents:number;confirmed:true}
export type CashShiftResult={requestId:string;confirmedAt:string;receiptCount:number;bookedCashCents:number;openingCents:number;countedCents:number;differenceCents:number}
export type CashShiftTransport={
 read:(scope:CashShiftScope,signal:AbortSignal)=>Promise<unknown>
 preview:(scope:CashShiftScope,signal:AbortSignal)=>Promise<unknown>
 confirm:(scope:CashShiftScope,attempt:CashShiftAttempt,signal:AbortSignal)=>Promise<unknown>
}

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const hash=/^[a-f0-9]{64}$/
const whole=(v:unknown,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max
function checkedScope(s:CashShiftScope,v:unknown){
 if(!v||typeof v!=='object'||Array.isArray(v))return null
 const r=v as Record<string,unknown>
 if(!uuid.test(s.eventId)||!uuid.test(s.workplaceId)||!uuid.test(s.scheduledShiftId)||
  (s.station!=='tokens'&&s.station!=='merch')||r.eventId!==s.eventId||r.workplaceId!==s.workplaceId||
  r.scheduledShiftId!==s.scheduledShiftId||r.station!==s.station)return null
 return r
}
export function parseCashShiftPreview(scope:CashShiftScope,value:unknown):CashShiftPreview|null{
 const r=checkedScope(scope,value)
 if(!r)return null
 if(r.status==='unattributed-history'||r.status==='limit-exceeded')return {status:r.status}
 if(r.status!=='confirmed'||!whole(r.attributedBookedCashCents,50_000_000_000)||
  !whole(r.attributedReceiptCount,10_000)||typeof r.fingerprint!=='string'||!hash.test(r.fingerprint))return null
 return {status:'confirmed',bookedCents:r.attributedBookedCashCents,receiptCount:r.attributedReceiptCount,fingerprint:r.fingerprint}
}
export function parseCashShiftResult(scope:CashShiftScope,value:unknown,expected?:CashShiftAttempt):CashShiftResult|null{
 const r=checkedScope(scope,value)
 if(!r||r.status!=='confirmed'||typeof r.requestId!=='string'||!uuid.test(r.requestId)||
  typeof r.confirmedAt!=='string'||!salesInstant(r.confirmedAt)||!whole(r.receiptCount,10_000)||
  !whole(r.bookedCashCents,50_000_000_000)||!whole(r.openingCents,999_999_999)||!whole(r.countedCents,999_999_999)||
  r.differenceCents!==r.countedCents-r.openingCents-r.bookedCashCents||
  (expected&&(r.requestId!==expected.requestId||r.openingCents!==expected.openingCents||r.countedCents!==expected.countedCents)))return null
 return {requestId:r.requestId,confirmedAt:r.confirmedAt,receiptCount:r.receiptCount,bookedCashCents:r.bookedCashCents,
  openingCents:r.openingCents,countedCents:r.countedCents,differenceCents:r.differenceCents as number}
}
