'use client'

import {useId,useState} from 'react'
import {ecoCupVoucherUnits,previewEcoCupCredit} from '@/lib/venue/eco-cup-credit'
import {tokenEurosToCents} from '@/lib/venue/paper-token-register'
import {voucherHandout} from '@/lib/venue/voucher-handout'

const copy={
 nl:['Beker / eco-token testen','Voorbeeldbedrag per beker (€)','Dit voorbeeld slaat geen prijs op en verandert niets aan de kassa.','Kies eerst een geldige prijs per bonnetje.','Vul een geldig bekerbedrag in.','Dit bedrag kan niet exact met de ingestelde papieren bonnetjes. Kies een ander bedrag of controleer of halve bonnetjes zijn toegestaan.','Aftrek per ingeleverde beker of eco-token','Voorbeeld: 4 aangeduid voor 3 drankjes. Er tellen er maximaal 3.','Aftrek in dit voorbeeld'],
 fr:['Tester le gobelet / jeton éco','Montant d’essai par gobelet (€)','Cet aperçu n’enregistre aucun prix et ne modifie pas la caisse.','Choisissez d’abord un prix valide par ticket.','Saisissez un montant valide par gobelet.','Ce montant ne correspond pas exactement aux tickets papier configurés. Choisissez un autre montant ou vérifiez si les demi-tickets sont acceptés.','Réduction par gobelet ou jeton éco rendu','Exemple : 4 indiqués pour 3 boissons. Au maximum 3 sont comptés.','Réduction dans cet exemple'],
 en:['Test cup / eco token','Example amount per cup (€)','This preview does not save a price or change the register.','Choose a valid price per voucher first.','Enter a valid cup amount.','This amount cannot be paid exactly with the configured paper vouchers. Choose another amount or check whether half vouchers are allowed.','Deduction per returned cup or eco token','Example: 4 marked for 3 drinks. At most 3 are counted.','Deduction in this example'],
 de:['Becher / Öko-Token testen','Beispielbetrag pro Becher (€)','Diese Vorschau speichert keinen Preis und ändert die Kasse nicht.','Wähle zuerst einen gültigen Preis pro Bon.','Gib einen gültigen Becherbetrag ein.','Der Betrag lässt sich mit den eingestellten Papierbons nicht genau darstellen. Wähle einen anderen Betrag oder prüfe, ob halbe Bons erlaubt sind.','Abzug pro zurückgegebenem Becher oder Öko-Token','Beispiel: 4 für 3 Getränke angegeben. Höchstens 3 zählen.','Abzug in diesem Beispiel'],
} as const

export function EcoCupRatePreview({voucher,allowHalf,locale}:{voucher:string;allowHalf:boolean;locale:keyof typeof copy}){
 const [value,setValue]=useState('')
 const id=useId()
 const [heading,label,note,missing,invalid,inexact,each,cap,example]=copy[locale]
 const voucherCents=tokenEurosToCents(voucher),cupCents=tokenEurosToCents(value)
 const units=cupCents===null||voucherCents===null?null:ecoCupVoucherUnits(cupCents,voucherCents,allowHalf)
 const result=units===null||cupCents===null||voucherCents===null?null:
  previewEcoCupCredit({cupCents,voucherCents,allowHalf,eligibleDrinks:3,marked:4})
 return <details className="space-y-2 rounded border p-3" data-eco-cup-preview data-no-translate>
  <summary className="cursor-pointer font-semibold">{heading}</summary>
  <p id={id} className="text-sm text-muted-foreground">{note}</p>
  <label className="block">{label}<input inputMode="decimal" maxLength={7} aria-describedby={id} value={value}
   onKeyDown={event=>{if(event.key==='Enter')event.preventDefault()}}
   onChange={event=>setValue(event.currentTarget.value)} className="mt-1 block w-full rounded border p-2"/></label>
  {value.trim()&&<div aria-live="polite">
   {voucherCents===null?<p>{missing}</p>:cupCents===null?<p>{invalid}</p>:
    !result||units===null?<p data-eco-cup-inexact>{inexact}</p>:
    <dl><dt>{each}</dt><dd data-eco-cup-per-item>{voucherHandout(locale,units/2)}</dd>
     <dt>{cap}</dt><dd>{result.applied} / 4</dd><dt>{example}</dt><dd data-eco-cup-example>{voucherHandout(locale,result.creditHalfUnits/2)}</dd></dl>}
  </div>}
 </details>
}
