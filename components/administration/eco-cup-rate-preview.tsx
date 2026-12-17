'use client'

import {useId,useState} from 'react'
import {ecoCupVoucherUnits,previewEcoCupCredit} from '@/lib/venue/eco-cup-credit'
import {tokenEurosToCents} from '@/lib/venue/paper-token-register'
import {voucherHandout} from '@/lib/venue/voucher-handout'

const copy={
 nl:['Beker / eco-token instellen','Bedrag per beker (€)','Optioneel. Laat leeg om geen bedrag in te stellen. Je wijziging wordt pas bewaard als je de instellingen opslaat. Bij de eigen barkassa geldt het als waarborg per drankje. Een ingeleverde beker of eco-token trekt die waarborg af.','Kies eerst een geldige prijs per bonnetje.','Vul een geldig bekerbedrag in.','Dit bedrag kan niet exact met de ingestelde papieren bonnetjes. Kies een ander bedrag of controleer of halve bonnetjes zijn toegestaan.','Aftrek per ingeleverde beker of eco-token','Voorbeeld: 4 aangeduid voor 3 drankjes. Er tellen er maximaal 3.','Aftrek in dit voorbeeld'],
 fr:['Configurer le gobelet / jeton éco','Montant par gobelet (€)','Facultatif. Laissez vide pour ne définir aucun montant. La modification est conservée lorsque vous enregistrez les paramètres. À la caisse interne du bar, ce montant est la consigne par boisson. Un gobelet ou un jeton éco rendu annule la consigne.','Choisissez d’abord un prix valide par ticket.','Saisissez un montant valide par gobelet.','Ce montant ne correspond pas exactement aux tickets papier configurés. Choisissez un autre montant ou vérifiez si les demi-tickets sont acceptés.','Réduction par gobelet ou jeton éco rendu','Exemple : 4 indiqués pour 3 boissons. Au maximum 3 sont comptés.','Réduction dans cet exemple'],
 en:['Set up cup / eco token','Amount per cup (€)','Optional. Leave blank for no amount. Your change is kept when you save the settings. The in-house bar charges this deposit per drink. A returned cup or eco token cancels it.','Choose a valid price per voucher first.','Enter a valid cup amount.','This amount cannot be paid exactly with the configured paper vouchers. Choose another amount or check whether half vouchers are allowed.','Deduction per returned cup or eco token','Example: 4 marked for 3 drinks. At most 3 are counted.','Deduction in this example'],
 de:['Becher / Öko-Token einstellen','Betrag pro Becher (€)','Optional. Lass das Feld leer, wenn kein Betrag gelten soll. Deine Änderung wird beim Speichern übernommen. An der eigenen Bar gilt dieser Betrag als Pfand pro Getränk. Ein zurückgegebener Becher oder Öko-Token hebt es auf.','Wähle zuerst einen gültigen Preis pro Bon.','Gib einen gültigen Becherbetrag ein.','Der Betrag lässt sich mit den eingestellten Papierbons nicht genau darstellen. Wähle einen anderen Betrag oder prüfe, ob halbe Bons erlaubt sind.','Abzug pro zurückgegebenem Becher oder Öko-Token','Beispiel: 4 für 3 Getränke angegeben. Höchstens 3 zählen.','Abzug in diesem Beispiel'],
} as const

export function EcoCupRatePreview({voucher,allowHalf,locale,value,onChange}:{voucher:string;allowHalf:boolean;locale:keyof typeof copy;value:string;onChange:(value:string)=>void}){
 const id=useId()
 // A saved amount sets the initial disclosure state; edits must never close the active field.
 const [initiallyOpen]=useState(()=>Boolean(value))
 const [heading,label,note,missing,invalid,inexact,each,cap,example]=copy[locale]
 const voucherCents=tokenEurosToCents(voucher),cupCents=tokenEurosToCents(value)
 const units=cupCents===null||voucherCents===null?null:ecoCupVoucherUnits(cupCents,voucherCents,allowHalf)
 const result=units===null||cupCents===null||voucherCents===null?null:
  previewEcoCupCredit({cupCents,voucherCents,allowHalf,eligibleDrinks:3,marked:4})
 return <details className="space-y-2 rounded border p-3" data-eco-cup-preview data-no-translate open={initiallyOpen}>
  <summary className="cursor-pointer font-semibold">{heading}</summary>
  <p id={id} className="text-sm text-muted-foreground">{note}</p>
  <label className="block">{label}<input inputMode="decimal" maxLength={7} aria-describedby={id} value={value} aria-invalid={Boolean(value.trim()&&units===null)}
   onKeyDown={event=>{if(event.key==='Enter')event.preventDefault()}}
   onChange={event=>onChange(event.currentTarget.value)} className="mt-1 block w-full rounded border p-2"/></label>
  {value.trim()&&<div aria-live="polite">
   {voucherCents===null?<p>{missing}</p>:cupCents===null?<p>{invalid}</p>:
    !result||units===null?<p data-eco-cup-inexact>{inexact}</p>:
    <dl><dt>{each}</dt><dd data-eco-cup-per-item>{voucherHandout(locale,units/2)}</dd>
     <dt>{cap}</dt><dd>{result.applied} / 4</dd><dt>{example}</dt><dd data-eco-cup-example>{voucherHandout(locale,result.creditHalfUnits/2)}</dd></dl>}
  </div>}
 </details>
}
