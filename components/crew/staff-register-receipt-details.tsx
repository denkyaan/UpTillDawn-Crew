import type {RegisterReceipt} from '../../lib/venue/register-checkout-intent'
import {voucherHandout,type VoucherLocale} from '../../lib/venue/voucher-handout'

const cupReceipt={
 nl:['Bekerwaarborg','Ingeleverde bekers of eco-tokens'],en:['Cup deposit','Returned cups or eco tokens'],
 fr:['Consigne des gobelets','Gobelets ou jetons éco rendus'],de:['Becherpfand','Zurückgegebene Becher oder Öko-Token'],
} as const
const physicalHalves={
 nl:['Ingeleverde halve bonnen','Niet bewaard op deze bon'],
 en:['Physical half vouchers received','Not stored on this receipt'],
 fr:['Demi-tickets physiques reçus','Non conservé sur ce reçu'],
 de:['Physische halbe Bons erhalten','Auf diesem Beleg nicht gespeichert'],
} as const

const barTotal={nl:'Totaal ontvangen',en:'Total received',fr:'Total reçu',de:'Insgesamt erhalten'} as const
const merchAmounts={
 nl:['Oorspronkelijk bedrag','Cash ontvangen'],en:['Original amount','Cash received'],
 fr:['Montant d’origine','Espèces reçues'],de:['Ursprünglicher Betrag','Bar erhalten'],
} as const

/** Shared read-only receipt details. Render the original values even after a
 * workplace change, and never infer physical pieces from the amount. */
export function StaffBarReceiptDetails({locale,receipt}:{locale:VoucherLocale;receipt:NonNullable<RegisterReceipt['barSummary']>}){
 const totalLabel=barTotal[locale]
 return <>
    <ul data-staff-bar-lines>{receipt.lines.map(line=><li key={line.tileId}>{line.quantity}× {line.label}</li>)}</ul>
    {receipt.ecoCup&&<dl data-staff-bar-eco>
     <dt>{cupReceipt[locale][0]}</dt><dd>{voucherHandout(locale,receipt.ecoCup.eligible*receipt.ecoCup.unitHalfUnits/2)}</dd>
     <dt>{cupReceipt[locale][1]}</dt><dd>{receipt.ecoCup.returned} · {voucherHandout(locale,receipt.ecoCup.returned*receipt.ecoCup.unitHalfUnits/2)}</dd>
    </dl>}
    <p>{totalLabel}: <output data-staff-bar-total>{voucherHandout(locale,receipt.receivedHalfUnits/2)}</output></p>
    <p>{physicalHalves[locale][0]}: <output data-staff-bar-half-pieces>
     {receipt.receivedHalfPieces??physicalHalves[locale][1]}
    </output></p>
 </>
}

export function StaffMerchReceiptDetails({locale,receipt}:{locale:VoucherLocale;receipt:NonNullable<RegisterReceipt['merchSummary']>}){
 const [gross,cash]=merchAmounts[locale]
 const euros=new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-IE',de:'de-BE'}[locale],{style:'currency',currency:'EUR'})
 return <>
   <ul data-staff-merch-lines>{receipt.lines.map(line=><li key={line.tileId}>{line.quantity}× {line.label}</li>)}</ul>
   <p>{gross}: <output data-staff-merch-gross>{euros.format(receipt.grossCents/100)}</output></p>
   <p>{cash}: <output data-staff-merch-cash>{euros.format(receipt.cashCents/100)}</output></p>
 </>
}
