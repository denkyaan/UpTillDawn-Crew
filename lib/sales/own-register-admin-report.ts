type Totals={receiptCount:number;originalCashSalesCents:number;bookedCashCents:number;issuedHalfUnits:number;redeemedHalfUnits:number}
export type OwnRegisterAdminReport={totals:Totals;outstandingHalfUnits:number|null;stations:Record<'tokens'|'bar'|'merch',Totals>}
const record=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:null
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0
function totals(x:unknown):Totals|null{
 const r=record(x)
 if(!r)return null
 const {receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}=r
 return amount(receiptCount)&&amount(originalCashSalesCents)&&amount(bookedCashCents)&&amount(issuedHalfUnits)&&amount(redeemedHalfUnits)
  ?{receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}:null
}
export function parseOwnRegisterAdminReport(x:unknown,event:string,workplace:string|null):OwnRegisterAdminReport|'inactive'|null{
 const envelope=record(x)
 if(envelope?.status==='not_active')return 'inactive'
 const r=record(envelope?.report)
 if(envelope?.status!=='confirmed'||!r||r.source!=='own-register-receipts'||r.scope!==(workplace?'workplace':'event')||
    r.eventId!==event||r.workplaceId!==workplace||r.workSessionId!==null)return null
 const t=totals(r)
 const stations=record(r.stations)
 const tokens=totals(stations?.tokens),bar=totals(stations?.bar),merch=totals(stations?.merch)
 if(!t||!tokens||!bar||!merch||bar.bookedCashCents!==0||bar.originalCashSalesCents!==0||
   bar.issuedHalfUnits!==0||tokens.redeemedHalfUnits!==0||merch.issuedHalfUnits!==0||merch.redeemedHalfUnits!==0||
   tokens.issuedHalfUnits%2!==0||(workplace&&[tokens,bar,merch].filter(s=>s.receiptCount>0).length>1)||
   (Object.keys(t) as (keyof Totals)[]).some(k=>t[k]!==tokens[k]+bar[k]+merch[k]))return null
 const outstanding=r.outstandingHalfUnits
 if(workplace?outstanding!==null:(!amount(outstanding)||outstanding!==t.issuedHalfUnits-t.redeemedHalfUnits))return null
 return {totals:t,outstandingHalfUnits:typeof outstanding==='number'?outstanding:null,stations:{tokens,bar,merch}}
}
