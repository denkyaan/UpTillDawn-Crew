'use client'

import {useEffect,useId,useMemo,useRef,useState} from 'react'
import {ecoCupVoucherUnits} from '@/lib/venue/eco-cup-credit'
import type {TokenSettingsWithCup} from '@/lib/venue/paper-token-register'
import {EcoCupRatePreview} from './eco-cup-rate-preview'
import {maxTokenTiles,inspectTokenSettings,standardTokenAmounts,standardTokenMinimum,tokenEurosToCents,type TokenSettings} from '../../lib/venue/paper-token-register'

type Locale='nl'|'en'|'fr'|'de'
const wording={
 nl:['Tokens instellen','Prijs per bonnetje (€)','Minimumaankoop (€)','Bedrag per tegel (€)','Tegel','Instellingen opslaan','Opgeslagen.','Vul geldige bedragen in en kies verschillende tegelbedragen.','Opslaan mislukt. Je invoer is behouden.','Bij de kassa is een geheel aantal bonnetjes vereist.'],
 en:['Token settings','Price per voucher (€)','Minimum purchase (€)','Amounts per tile (€)','Tile','Save settings','Saved.','Enter valid amounts and choose different tile values.','Could not save. Your input is retained.','Checkout requires a whole number of vouchers.'],
 fr:['Paramètres des jetons','Prix par ticket (€)','Achat minimum (€)','Montants des tuiles (€)','Tuile','Enregistrer les paramètres','Enregistré.','Saisissez des montants valides et choisissez des valeurs différentes.','Enregistrement impossible. Votre saisie est conservée.','L’achat doit correspondre à un nombre entier de tickets.'],
 de:['Token-Einstellungen','Preis pro Bon (€)','Mindestkauf (€)','Kachelbeträge (€)','Kachel','Einstellungen speichern','Gespeichert.','Gib gültige Beträge ein und wähle unterschiedliche Kachelwerte.','Speichern fehlgeschlagen. Deine Eingaben bleiben erhalten.','An der Kasse ist eine ganze Anzahl Bons erforderlich.'],
} as const
const unreachableCopy={
 nl:'Met deze tegelbedragen is geen aankoop in hele bonnetjes mogelijk binnen het bestelbereik. Pas de bonprijs, het minimum of de tegels aan.',
 en:'These tiles cannot buy a whole number of vouchers within the order limits. Change the voucher price, minimum or tile amounts.',
 fr:'Ces tuiles ne permettent aucun achat en tickets entiers dans les limites de commande. Modifiez le prix du ticket, le minimum ou les montants.',
 de:'Diese Kachelbeträge ermöglichen innerhalb der Bestellgrenzen keinen Kauf ganzer Bons. Passe Bonpreis, Mindestbetrag oder Kachelwerte an.',
} as const
const asInput=(cents:number)=>(cents/100).toFixed(2)
const stripLabels={nl:'Bonnetjes per strip',en:'Vouchers per strip',fr:'Tickets par bande',de:'Bons pro Streifen'} as const
const fieldHints={
 nl:{strip:'Bijvoorbeeld: vul 5 in als één papieren strip 5 bonnetjes telt. Dit verandert de prijs per bonnetje niet.',minimum:'Bedrag dat iemand minimaal in één aankoop betaalt. Bijvoorbeeld: bij €10 kan een bestelling van €5 niet worden afgerekend.'},
 en:{strip:'For example, enter 5 if one paper strip holds 5 vouchers. This does not change the price per voucher.',minimum:'The lowest amount someone can pay in one purchase. For example, with a €10 minimum, a €5 order cannot be checked out.'},
 fr:{strip:'Par exemple, saisissez 5 si une bande de papier contient 5 tickets. Cela ne change pas le prix par ticket.',minimum:'Montant minimum pour un achat. Par exemple, avec un minimum de 10 €, une commande de 5 € ne peut pas être payée.'},
 de:{strip:'Gib z. B. 5 ein, wenn ein Papierstreifen 5 Bons enthält. Der Preis pro Bon ändert sich dadurch nicht.',minimum:'Niedrigster Betrag pro Einkauf. Bei einem Mindestbetrag von 10 € kann z. B. eine Bestellung über 5 € nicht bezahlt werden.'},
} as const
const amountHints={
 nl:{price:'De prijs van één papieren bonnetje. Typ bijvoorbeeld 2,50 voor twee euro en vijftig cent.',tiles:'Dit bedrag telt op bij het totaal aan de tokenkassa. Geef elke tegel een ander bedrag.'},
 en:{price:'The price of one paper voucher. For example, enter 2.50 for two euros and fifty cents.',tiles:'This amount is added to the total at the token desk. Give every tile a different amount.'},
 fr:{price:'Le prix d’un ticket papier. Par exemple, saisissez 2,50 pour deux euros et cinquante centimes.',tiles:'Ce montant s’ajoute au total à la caisse des jetons. Donnez un montant différent à chaque tuile.'},
 de:{price:'Der Preis für einen Papierbon. Gib zum Beispiel 2,50 für zwei Euro und fünfzig Cent ein.',tiles:'Dieser Betrag wird an der Token-Kasse zum Gesamtbetrag addiert. Verwende für jede Kachel einen anderen Betrag.'},
} as const
const halfLabels={
 nl:['Halve bonnetjes toestaan bij Drank','Tokens verkoopt alleen hele bonnetjes.'],
 en:['Allow half vouchers at the bar','The token desk still sells only whole vouchers.'],
 fr:['Autoriser les demi-tickets au bar','La caisse des jetons vend uniquement des tickets entiers.'],
 de:['Halbe Bons an der Bar erlauben','An der Token-Kasse werden nur ganze Bons verkauft.'],
} as const
const tileWords={
 nl:['Tegel toevoegen','Tegel verwijderen','Naar voren','Naar achteren','Het winkelvoorbeeld wijzigt mee. Sla op om de indeling te bewaren.'],
 en:['Add amount tile','Remove tile','Move earlier','Move later','The preview updates as you edit. Save to keep the layout.'],
 fr:['Ajouter une tuile','Retirer la tuile','Avancer','Reculer','L’aperçu change au fil des modifications. Enregistrez pour conserver la disposition.'],
 de:['Betragskachel hinzufügen','Kachel entfernen','Nach vorne','Nach hinten','Die Vorschau aktualisiert sich beim Bearbeiten. Speichere das Layout.'],
} as const
export type {TokenSettingsWithCup}
type SaveState='idle'|'pending'|'saved'|'invalid'|'failed'

export function PaperTokenSettingsForm({saved,locale,locked=false,saveBlocked=false,saveSettings,onDraft}:{
 saved?:TokenSettingsWithCup;locale:Locale;locked?:boolean;saveBlocked?:boolean;saveSettings:(settings:TokenSettingsWithCup)=>Promise<boolean|'conflict'>;onDraft?:(settings:TokenSettings|null)=>void
}){
 const hintId=useId()
 const [voucher,setVoucher]=useState(saved?asInput(saved.voucherCents):'')
 const [cup,setCup]=useState(saved?.ecoCupCents===undefined?'':asInput(saved.ecoCupCents))
 const [allowHalf,setAllowHalf]=useState(saved?.allowHalf??false)
 const [strip,setStrip]=useState(saved?String(saved.vouchersPerStrip):'')
 const [minimum,setMinimum]=useState(asInput(saved?.minimumCents??standardTokenMinimum))
 const [amounts,setAmounts]=useState(()=>[...(saved?.amounts??standardTokenAmounts)].map(asInput))
 const [result,setResult]=useState<SaveState>('idle')
 const busy=useRef(false)
 const [title,priceLabel,minLabel,tileGroup,tileLabel,save,savedLabel,invalid,failed,tips]=wording[locale]
 const [add,remove,earlier,later,previewNote]=tileWords[locale]
 const validation=useMemo(()=>inspectTokenSettings(voucher,minimum,amounts,strip,allowHalf),[voucher,minimum,amounts,strip,allowHalf])
 const next=validation.status==='ready'?validation.settings:null
 const cupCents=tokenEurosToCents(cup),voucherCents=tokenEurosToCents(voucher)
 const invalidCup=Boolean(cup.trim()&&(cupCents===null||voucherCents===null||ecoCupVoucherUnits(cupCents,voucherCents,allowHalf)===null))
 const unreachable=validation.status==='unreachable'
 useEffect(()=>{onDraft?.(next)},[next,onDraft])
 function changeAmounts(update:(previous:string[])=>string[]){
  setAmounts(update);setResult('idle')
 }
 function move(index:number,offset:-1|1){
  changeAmounts(previous=>{
   const target=index+offset
   if(target<0||target>=previous.length)return previous
   const values=[...previous]
   ;[values[index],values[target]]=[values[target],values[index]]
   return values
  })
 }
 const change=(setter:(n:string)=>void,value:string)=>{setter(value);setResult('idle')}
 async function submit(){
  if(locked||saveBlocked||unreachable||invalidCup||busy.current)return
  if(!next){setResult('invalid');return}
  busy.current=true;setResult('pending')
  try{const saved=await saveSettings(cupCents===null?next:{...next,ecoCupCents:cupCents});setResult(saved==='conflict'?'idle':saved?'saved':'failed')}
  catch{setResult('failed')}
  finally{busy.current=false}
 }
 return <form className="space-y-3 rounded-xl border p-4" onSubmit={event=>{event.preventDefault();void submit()}} data-token-settings>
  <h2 className="font-bold">{title}</h2>
  <fieldset disabled={locked||result==='pending'} className="space-y-2">
   <label className="block">{priceLabel}<input inputMode="decimal" required maxLength={7} value={voucher} aria-describedby={hintId+'-voucher'} onChange={event=>change(setVoucher,event.currentTarget.value)} className="mt-1 block w-full rounded border p-2"/></label>
   <p id={hintId+'-voucher'} className="text-sm text-muted-foreground">{amountHints[locale].price}</p>
   <label className="block">{stripLabels[locale]}<input inputMode="numeric" required maxLength={4} value={strip} aria-describedby={hintId+'-strip'} onChange={event=>change(setStrip,event.currentTarget.value)} className="mt-1 block w-full rounded border p-2"/></label>
   <p id={hintId+'-strip'} className="text-sm text-muted-foreground">{fieldHints[locale].strip}</p>
   <div className="space-y-1">
    <label className="flex items-center gap-2"><input type="checkbox" checked={allowHalf} onChange={event=>{setAllowHalf(event.currentTarget.checked);setResult('idle')}}/>{halfLabels[locale][0]}</label>
    {allowHalf&&<p className="text-sm">{halfLabels[locale][1]}</p>}
   </div>
   <EcoCupRatePreview voucher={voucher} allowHalf={allowHalf} locale={locale} value={cup} onChange={value=>change(setCup,value)}/>
   <label className="block">{minLabel}<input inputMode="decimal" required maxLength={7} value={minimum} aria-describedby={hintId+'-minimum'} onChange={event=>change(setMinimum,event.currentTarget.value)} className="mt-1 block w-full rounded border p-2"/></label>
   <p id={hintId+'-minimum'} className="text-sm text-muted-foreground">{fieldHints[locale].minimum}</p>
   <fieldset className="grid grid-cols-1 gap-2 sm:grid-cols-2"><legend>{tileGroup}</legend>
    <p id={hintId+'-tiles'} className="text-sm text-muted-foreground sm:col-span-2">{amountHints[locale].tiles}</p>
    {amounts.map((amount,index)=><div key={index} className="rounded border p-2">
     <label className="block">{tileLabel} {index+1}<input required maxLength={7} inputMode="decimal" value={amount} aria-describedby={hintId+'-tiles'} className="mt-1 block w-full rounded border p-2"
      onChange={event=>{const value=event.currentTarget.value;changeAmounts(previous=>previous.map((n,i)=>i===index?value:n))}}/></label>
     <div className="mt-1 flex flex-wrap gap-1">
      <button type="button" className="min-h-11 rounded border px-2 disabled:opacity-40" aria-label={earlier+' · '+tileLabel+' '+(index+1)} disabled={index===0} onClick={()=>move(index,-1)}>↑</button>
      <button type="button" className="min-h-11 rounded border px-2 disabled:opacity-40" aria-label={later+' · '+tileLabel+' '+(index+1)} disabled={index===amounts.length-1} onClick={()=>move(index,1)}>↓</button>
      <button type="button" className="min-h-11 rounded border px-2 disabled:opacity-40" aria-label={remove+' · '+tileLabel+' '+(index+1)} disabled={amounts.length===1} onClick={()=>changeAmounts(previous=>previous.filter((_,i)=>i!==index))}>×</button>
     </div>
    </div>)}
    <button type="button" className="min-h-11 rounded border px-3 py-2 disabled:opacity-40" disabled={amounts.length>=maxTokenTiles} onClick={()=>changeAmounts(previous=>[...previous,''])}>{add}</button>
   </fieldset>
   <p>{previewNote}</p>
   <p>{tips}</p>
   {unreachable&&<p role="alert">{unreachableCopy[locale]}</p>}
   <button type="submit" className="rounded border px-3 py-2" disabled={saveBlocked||unreachable||invalidCup}>{save}</button>
  </fieldset>
  {result==='saved'&&<p role="status">{savedLabel}</p>}
  {result==='invalid'||result==='failed'?<p role="alert">{result==='invalid'?invalid:failed}</p>:null}
 </form>
}
