import type {OwnRegisterAdminReport} from '@/lib/sales/own-register-admin-report'

const copy={
 nl:['Eigen kassarapport','Open eigen kassarapport','Sluit rapport','Opnieuw laden','De eigen kassa is hier niet actief.','Rapport niet bevestigd.','Alleen geboekte eigen kassabonnen. Geen EventPay, oude verkopen of fysieke kastelling.','Kassabonnen','Oorspronkelijk bedrag','Geboekt cash','Uitgegeven bonnen','Ingenomen bonnen','Nog in omloop','Deze werkplek','Hele evenement','Drank'],
 en:['Own register report','Open own register report','Close report','Reload','The own register is not active here.','Report not confirmed.','Only recorded own-register receipts. Excludes EventPay, legacy sales and the physical cash count.','Receipts','Original amount','Booked cash','Issued vouchers','Redeemed vouchers','Still outstanding','This workplace','Entire event','Bar'],
 fr:['Rapport de la caisse interne','Ouvrir le rapport de la caisse interne','Fermer le rapport','Recharger','La caisse interne n’est pas active ici.','Rapport non confirmé.','Uniquement les reçus de la caisse interne. Hors EventPay, anciennes ventes et comptage physique.','Reçus','Montant initial','Espèces enregistrées','Bons émis','Bons encaissés','Encore en circulation','Ce poste','Événement entier','Bar'],
 de:['Interner Kassenbericht','Internen Kassenbericht öffnen','Bericht schließen','Neu laden','Die interne Kasse ist hier nicht aktiv.','Bericht nicht bestätigt.','Nur erfasste interne Kassenbelege. Ohne EventPay, Altverkäufe und physische Kassenzählung.','Belege','Ursprünglicher Betrag','Gebuchtes Bargeld','Ausgegebene Bons','Eingelöste Bons','Noch im Umlauf','Dieser Arbeitsplatz','Ganze Veranstaltung','Bar'],
} as const

export function OwnRegisterTotals({locale,retryHref,closeHref,open,workplace,status}:{
 locale:keyof typeof copy;retryHref:string;closeHref:string;open:boolean;workplace:boolean;
 status:OwnRegisterAdminReport|'inactive'|null;
}){
 const t=copy[locale]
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
   <p>{workplace?t[13]:t[14]} · {t[6]}</p>
   <div className="flex flex-wrap gap-3"><a href={retryHref} className="underline">{t[3]}</a><a href={closeHref} className="underline">{t[2]}</a></div>
   {status==='inactive'?<p>{t[4]}</p>:!status?<p role="alert">{t[5]}</p>:<>
    {list(status.outstandingHalfUnits===null?fields(status.totals):[...fields(status.totals),[t[12],vouchers.format(status.outstandingHalfUnits/2)]])}
    {!workplace&&<div className="grid gap-3 sm:grid-cols-3">
      {(['tokens','bar','merch'] as const).map((station,i)=><div className="rounded border p-2" key={station}><h3 className="font-bold">{['Tokens',t[15],'Merch'][i]}</h3>{list(fields(status.stations[station]))}</div>)}
    </div>}
   </>}
  </>}
 </section>
}
