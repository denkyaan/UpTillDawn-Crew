import type {OwnRegisterAdminReport} from '@/lib/sales/own-register-admin-report'

const copy={
 nl:['Bonnenregistratie nakijken','Het aantal uitstaande bonnen is niet bevestigd. Controleer de geregistreerde aantallen vóór het afsluiten. De geboekte cash verandert niet.','Uitgegeven volgens teller','Ingenomen volgens oude teller'],
 en:['Review the paper voucher balance','Outstanding vouchers could not be confirmed. Check the recorded counts before closing. Booked cash is unchanged.','Issued according to the counter','Redeemed according to the old counter'],
 fr:['Vérifier le solde des bons papier','Le nombre de bons en circulation n’est pas confirmé. Vérifiez les quantités enregistrées avant la clôture. Les espèces enregistrées restent inchangées.','Émis selon le compteur','Encaissés selon l’ancien compteur'],
 de:['Papierbon-Bestand prüfen','Die Anzahl der noch ausstehenden Bons ist nicht bestätigt. Prüfe die erfassten Werte vor dem Abschluss. Das gebuchte Bargeld bleibt unverändert.','Ausgegeben laut Zähler','Eingelöst laut altem Zähler'],
} as const

export function PaperBalanceWarning({locale,balance}:{locale:keyof typeof copy;balance:OwnRegisterAdminReport['paperBalance']}){
 if(balance?.state!=='review')return null
 const [title,help,issued,redeemed]=copy[locale]
 const format=new Intl.NumberFormat(locale)
 return <aside className="space-y-1 rounded border p-3" role="status" data-paper-balance-review>
  <p><strong>{title}</strong></p><p>{help}</p>
  <dl><div><dt>{issued}</dt><dd>{format.format(balance.recordedIssuedVouchers)}</dd></div>
   <div><dt>{redeemed}</dt><dd>{format.format(balance.legacyCollectedVouchers)}</dd></div></dl>
 </aside>
}
