import {PaperBalanceWarning} from '@/components/sales/paper-balance-warning'
import type {OwnRegisterAdminReport} from '@/lib/sales/own-register-admin-report'

import {eventRegisterCopy as copy,eventRegisterCorrectionCopy} from '@/lib/events/event-register-copy'

const locales={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const

export function EventRegisterTotal({register,locale,reportPath,salesPath}:{register:OwnRegisterAdminReport|'inactive'|'archived'|null;locale:keyof typeof copy;reportPath:string;salesPath:string}){
 const c=copy[locale],x=eventRegisterCorrectionCopy[locale]
 const corrections=register&&typeof register!=='string'?register.correctionSummary?.total??null:null
 const euros=(n:number)=>new Intl.NumberFormat(locales[locale],{style:'currency',currency:'EUR'}).format(n/100)
 const vouchers=(n:number)=>new Intl.NumberFormat(locales[locale]).format(n/2)
 return <section className="mt-4 rounded-xl border p-3" data-event-register-total={register===null?'unavailable':typeof register==='string'?register:'verified'} aria-label={c.title}>
  <h3 className="font-bold">{c.title}</h3>
  {register==='inactive'||register==='archived'?<p className="text-sm text-muted-foreground">{c[register]}</p>:
   register===null?<><p role="status" className="text-sm text-muted-foreground">{c.unknown}</p><a href={reportPath} className="text-sm font-bold underline">{c.retry}</a></>:
   <>
    <p className="text-sm text-muted-foreground">{c.note}</p>
    <PaperBalanceWarning locale={locale} balance={register.paperBalance}/>
    <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
     <div><dt>{c.booked}</dt><dd data-register-booked>{euros(register.totals.bookedCashCents)}</dd></div>
     <div><dt>{c.before}</dt><dd data-register-before-rounding>{euros(register.totals.originalCashSalesCents)}</dd></div>
     <div><dt>{c.issued}</dt><dd data-register-issued>{vouchers(register.totals.issuedHalfUnits)}</dd></div>
     <div><dt>{c.redeemed}</dt><dd data-register-redeemed>{vouchers(register.totals.redeemedHalfUnits)}</dd></div>
     {register.outstandingHalfUnits!==null&&<div><dt>{c.outstanding}</dt><dd data-register-outstanding>{vouchers(register.outstandingHalfUnits)}</dd></div>}
    </dl>
    <div className="mt-3 space-y-1 border-t pt-2 text-sm" data-register-closeout-corrections={corrections===null?'unknown':corrections===0?'clear':'pending'}>
     {corrections===null?<p role="status">{x.unknown}</p>:corrections===0?<p>{x.zero}</p>:
      <p className="font-bold" role="status">{x.pending}: {new Intl.NumberFormat(locales[locale]).format(corrections)}</p>}
     {corrections!==0&&<>
      <p className="text-muted-foreground">{x.hint}</p>
      <a href={salesPath} className="font-bold underline">{x.review}</a>
     </>}
    </div>
   </>}
 </section>
}
