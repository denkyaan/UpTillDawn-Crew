'use client'

import {useId,useState} from 'react'
import {compareOwnCashCount,ownCashCountAmount} from '@/lib/sales/own-cash-count'

const labels={
 nl:['Kastelling vergelijken','Alleen voor de eigen cashkassa op deze werkplek over het hele evenement. Bedragen worden niet opgeslagen. Dit sluit de kassa niet af.','Fysiek geteld startbedrag','Fysiek geteld eindbedrag','Vul euro’s en maximaal twee decimalen in, zonder duizendtallen. Vul 0 in als het bedrag echt nul is.','Dit is één aparte kassa voor deze verkoop. Er zat geen ander geld in en er is buiten de geboekte verkopen geen geld in- of uitgegaan.','Verwacht volgens de geboekte cash','Verschil: geteld min verwacht','Controleer de ingevoerde bedragen.'],
 en:['Compare cash count','Only for this workplace’s own cash drawer over the entire event. Amounts are not stored. This does not close the register.','Physically counted opening cash','Physically counted closing cash','Enter euros and up to two decimals, without thousands separators. Enter 0 only if the amount is actually zero.','This is one separate drawer for these sales. There was no other money or cash movement outside the recorded sales.','Expected from booked cash','Difference: counted minus expected','Check the amounts entered.'],
 fr:['Comparer le comptage de caisse','Uniquement pour la caisse en espèces de ce poste sur l’ensemble de l’événement. Les montants ne sont pas enregistrés. La caisse ne sera pas clôturée.','Fonds de caisse compté à l’ouverture','Espèces comptées à la clôture','Saisissez des euros avec deux décimales au maximum, sans séparateur de milliers. Saisissez 0 uniquement si le montant est réellement nul.','Il s’agit d’une caisse distincte réservée à ces ventes. Aucun autre fonds ni mouvement d’espèces en dehors des ventes enregistrées.','Espèces attendues selon les ventes enregistrées','Écart : compté moins attendu','Vérifiez les montants saisis.'],
 de:['Kassenzählung vergleichen','Nur für die eigene Barkasse dieses Arbeitsplatzes über die gesamte Veranstaltung. Die Beträge werden nicht gespeichert. Die Kasse wird nicht abgeschlossen.','Gezählter Bargeldbestand zu Beginn','Gezählter Bargeldbestand am Ende','Gib Euro mit höchstens zwei Nachkommastellen ein, ohne Tausendertrennzeichen. Gib 0 nur ein, wenn der Betrag tatsächlich null ist.','Dies ist eine separate Kasse für diese Verkäufe. Es gab weder anderes Geld noch Bargeldbewegungen außerhalb der erfassten Verkäufe.','Erwartet laut gebuchtem Bargeld','Differenz: gezählt minus erwartet','Prüfe die eingegebenen Beträge.'],
} as const

export function OwnCashCount({locale,bookedCents}:{locale:keyof typeof labels;bookedCents:number}){
 const id=useId()
 const [opening,setOpening]=useState(''),[counted,setCounted]=useState(''),[isolated,setIsolated]=useState(false)
 const [title,intro,openingLabel,countedLabel,help,scopeLabel,expectedLabel,differenceLabel,invalid]=labels[locale]
 const result=compareOwnCashCount(bookedCents,opening,counted,isolated)
 const euro=new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'})
 const invalidOpening=Boolean(opening)&&ownCashCountAmount(opening)===null
 const invalidCounted=Boolean(counted)&&ownCashCountAmount(counted)===null
 return <fieldset className="space-y-2 rounded border p-3" aria-describedby={id+'-intro'} data-own-cash-count={bookedCents}>
  <legend className="px-1 font-bold">{title}</legend>
  <p id={id+'-intro'}>{intro}</p>
  <p id={id+'-help'} className="text-sm">{help}</p>
  <div className="grid gap-2 sm:grid-cols-2">
   <label>{openingLabel}<input inputMode="decimal" value={opening}
    className="block w-full rounded border p-2" aria-describedby={id+'-help'} aria-invalid={invalidOpening} onChange={e=>setOpening(e.target.value)}/></label>
   <label>{countedLabel}<input inputMode="decimal" value={counted}
    className="block w-full rounded border p-2" aria-describedby={id+'-help'} aria-invalid={invalidCounted} onChange={e=>setCounted(e.target.value)}/></label>
  </div>
  <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={isolated} onChange={e=>setIsolated(e.target.checked)}/>{scopeLabel}</label>
  {(invalidOpening||invalidCounted)&&<p role="status">{invalid}</p>}
  {result&&<dl className="space-y-1" aria-live="polite">
   <div><dt>{expectedLabel}</dt><dd data-own-cash-expected>{euro.format(result.expectedCents/100)}</dd></div>
   <div><dt>{differenceLabel}</dt><dd data-own-cash-difference>{euro.format(result.differenceCents/100)}</dd></div>
  </dl>}
 </fieldset>
}
