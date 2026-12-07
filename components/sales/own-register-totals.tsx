import {correctionReasons,type OwnRegisterAdminReport} from '@/lib/sales/own-register-admin-report'
import {ReloadRegisterReport} from './reload-register-report'
import {OwnCashCount} from './own-cash-count'

const copy={
 nl:['Eigen kassarapport','Open eigen kassarapport','Sluit rapport','Opnieuw laden','De eigen kassa is hier niet actief.','Rapport niet bevestigd.','Alleen geboekte eigen kassabonnen. Geen EventPay, oude verkopen of fysieke kastelling.','Kassabonnen','Oorspronkelijk bedrag','Geboekt cash','Uitgegeven bonnen','Ingenomen bonnen','Nog in omloop','Deze werkplek','Hele evenement','Drank'],
 en:['Own register report','Open own register report','Close report','Reload','The own register is not active here.','Report not confirmed.','Only recorded own-register receipts. Excludes EventPay, legacy sales and the physical cash count.','Receipts','Original amount','Booked cash','Issued vouchers','Redeemed vouchers','Still outstanding','This workplace','Entire event','Bar'],
 fr:['Rapport de la caisse interne','Ouvrir le rapport de la caisse interne','Fermer le rapport','Recharger','La caisse interne n’est pas active ici.','Rapport non confirmé.','Uniquement les reçus de la caisse interne. Hors EventPay, anciennes ventes et comptage physique.','Reçus','Montant initial','Espèces enregistrées','Bons émis','Bons encaissés','Encore en circulation','Ce poste','Événement entier','Bar'],
 de:['Interner Kassenbericht','Internen Kassenbericht öffnen','Bericht schließen','Neu laden','Die interne Kasse ist hier nicht aktiv.','Bericht nicht bestätigt.','Nur erfasste interne Kassenbelege. Ohne EventPay, Altverkäufe und physische Kassenzählung.','Belege','Ursprünglicher Betrag','Gebuchtes Bargeld','Ausgegebene Bons','Eingelöste Bons','Noch im Umlauf','Dieser Arbeitsplatz','Ganze Veranstaltung','Bar'],
} as const

const correctionCopy={
 nl:['Kassacorrecties in afwachting','Geen open kassacorrecties.','Open kassacorrecties konden niet worden bevestigd.','Deze meldingen vragen handmatige controle. Ze veranderen de bonnen, cash en voorraad niet.','Verkeerde producten','Verkeerde betaling','Vermoedelijk dubbel geboekt','Andere afwijking'],
 en:['Pending register corrections','No pending register corrections.','Pending register corrections could not be confirmed.','These cases need manual review. They do not change receipts, cash or stock.','Wrong products','Wrong payment','Possible duplicate','Other discrepancy'],
 fr:['Corrections de caisse en attente','Aucune correction de caisse en attente.','Impossible de confirmer les corrections de caisse en attente.','Ces signalements doivent être vérifiés manuellement. Ils ne modifient ni les reçus, ni les espèces, ni le stock.','Articles incorrects','Paiement incorrect','Doublon possible','Autre écart'],
 de:['Offene Kassenkorrekturen','Keine offenen Kassenkorrekturen.','Offene Kassenkorrekturen konnten nicht bestätigt werden.','Diese Meldungen müssen manuell geprüft werden. Sie ändern weder Belege noch Bargeld oder Bestand.','Falsche Artikel','Falsche Zahlung','Mögliche Doppelbuchung','Andere Abweichung'],
} as const

const caseCopy={
 nl:['Recente meldingen','De meldingen zelf zijn niet bevestigd. Laad het rapport opnieuw.','Bonreferentie','Gemeld op','Nieuwste %1 van %2 meldingen.'],
 en:['Recent cases','The case details could not be confirmed. Reload the report.','Receipt reference','Reported at','Latest %1 of %2 cases.'],
 fr:['Signalements récents','Les signalements n’ont pas pu être confirmés. Rechargez le rapport.','Référence du reçu','Signalé le','%1 signalements les plus récents sur %2.'],
 de:['Neueste Meldungen','Die Meldungen konnten nicht bestätigt werden. Lade den Bericht erneut.','Belegreferenz','Gemeldet am','Neueste %1 von %2 Meldungen.'],
} as const

export function OwnRegisterTotals({locale,retryHref,closeHref,open,eventId,workplaceId,status}:{
 locale:keyof typeof copy;retryHref:string;closeHref:string;open:boolean;eventId:string;workplaceId:string|null;
 status:OwnRegisterAdminReport|'inactive'|null;
}){
 const t=copy[locale]
 const c=correctionCopy[locale]
 const x=caseCopy[locale]
 const corrections=status&&status!=='inactive'?status.correctionSummary:null
 const cases=status&&status!=='inactive'?status.recentCorrections:null
 const when=new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Brussels'})
 const stations={bar:t[15],tokens:'Tokens',merch:'Merch'}
 const euro=new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'})
 const vouchers=new Intl.NumberFormat(locale,{maximumFractionDigits:1})
 const fields=(row:OwnRegisterAdminReport['totals'])=>[
  [t[7],row.receiptCount],[t[8],euro.format(row.originalCashSalesCents/100)],
  [t[9],euro.format(row.bookedCashCents/100)],[t[10],vouchers.format(row.issuedHalfUnits/2)],
  [t[11],vouchers.format(row.redeemedHalfUnits/2)],
 ] as const
 const list=(items:ReadonlyArray<readonly [string,string|number]>)=><dl className="space-y-1">
  {items.map(([label,value])=><div key={label} className="flex flex-wrap justify-between gap-2"><dt>{label}</dt><dd className="font-bold">{value}</dd></div>)}
 </dl>
 return <section className="space-y-3 rounded-xl border p-4" aria-labelledby="own-register-report" data-own-register-report>
  <h2 className="text-xl font-black" id="own-register-report">{t[0]}</h2>
  {!open?<a href={retryHref} className="underline">{t[1]}</a>:<>
   <p>{workplaceId?t[13]:t[14]} · {t[6]}</p>
   <div className="flex flex-wrap gap-3"><ReloadRegisterReport label={t[3]}/><a href={closeHref} className="underline">{t[2]}</a></div>
   {status==='inactive'?<p>{t[4]}</p>:!status?<p role="alert">{t[5]}</p>:<>
    {list(status.outstandingHalfUnits===null?fields(status.totals):[...fields(status.totals),[t[12],vouchers.format(status.outstandingHalfUnits/2)]])}
    {!workplaceId&&<div className="grid gap-3 sm:grid-cols-3">
      {(['tokens','bar','merch'] as const).map((station,i)=><div className="rounded border p-2" key={station}><h3 className="font-bold">{['Tokens',t[15],'Merch'][i]}</h3>{list(fields(status.stations[station]))}</div>)}
    </div>}
    {workplaceId&&status.stations.tokens.receiptCount+status.stations.merch.receiptCount>0&&
     <OwnCashCount key={[eventId,workplaceId,status.totals.receiptCount,status.totals.bookedCashCents].join(':')}
      locale={locale} bookedCents={status.totals.bookedCashCents}/>}
    <section className="space-y-2 rounded border p-3" aria-labelledby="own-register-corrections" data-own-register-corrections>
     <h3 id="own-register-corrections" className="font-bold">{c[0]}</h3>
     {corrections===null?<p role="status">{c[2]}</p>:corrections.total===0?<p>{c[1]}</p>:<>
      <p className="text-sm">{c[3]}</p>
      <dl className="space-y-1">
       <div className="flex justify-between gap-2"><dt>{c[0]}</dt><dd data-own-corrections-total>{vouchers.format(corrections.total)}</dd></div>
       {correctionReasons.map((reason,i)=><div key={reason} className="flex justify-between gap-2"><dt>{c[i+4]}</dt>
        <dd data-own-correction-reason={reason}>{vouchers.format(corrections[reason])}</dd></div>)}
      </dl>
      {cases===null?<p role="status">{x[1]}</p>:<>
       <h4 className="font-bold">{x[0]}</h4>
       {cases.length<corrections.total&&<p>{x[4].replace('%1',vouchers.format(cases.length)).replace('%2',vouchers.format(corrections.total))}</p>}
       <ul className="space-y-2" data-own-correction-cases>
        {cases.map(entry=><li key={entry.caseId} className="space-y-1 rounded border p-2" data-own-correction-case>
          <p className="font-bold">{stations[entry.station]} · {c[4+correctionReasons.indexOf(entry.reason)]}</p>
          <p>{x[3]}: <time dateTime={entry.requestedAt}>{when.format(Date.parse(entry.requestedAt))}</time></p>
          <p>{x[2]}: <code className="break-all">{entry.receiptId}</code></p>
        </li>)}
       </ul>
      </>}
     </>}
    </section>
   </>}
  </>}
 </section>
}
