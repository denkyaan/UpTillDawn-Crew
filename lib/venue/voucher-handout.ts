import {splitTokenVouchers} from './paper-token-register.ts'

export type VoucherLocale='nl'|'en'|'fr'|'de'
const units={
 nl:['strip','strips','bonnetje','bonnetjes','1 halve bon'],en:['strip','strips','voucher','vouchers','1 half voucher'],
 fr:['bande','bandes','ticket','tickets','1 demi-ticket'],de:['Streifen','Streifen','Bon','Bons','1 halber Bon'],
} as const

/** Display physical denominations without changing the amount owed. */
export function voucherHandout(locale:VoucherLocale,vouchers:number|null,size?:number){
 const n=vouchers??NaN
 const split=size===undefined&&Number.isSafeInteger(n*2)&&n>=0
  ?{strips:0,loose:Math.floor(n),half:n%1===.5}:splitTokenVouchers(n,size??0)
 if(!split)return '—'
 const [strip,strips,voucher,loose,half]=units[locale]
 const full=split.strips?`${split.strips} ${split.strips===1?strip:strips}`:''
 const single=split.loose||(!split.strips&&!split.half)?`${split.loose} ${split.loose===1?voucher:loose}`:''
 return [full,single,split.half?half:''].filter(Boolean).join(' + ')
}

/** Use integer half-units at the point where quantities are compared. */
export function barVoucherHalfUnits(vouchers:number,allowHalf:boolean):number|null{
 if(vouchers<0||!Number.isSafeInteger(vouchers*2)||(!allowHalf&&!Number.isSafeInteger(vouchers)))return null
 return vouchers*2
}
