'use client'

import {useState} from 'react'

const copy={
 nl:['Poging afsluiten','Controleer de fysieke betaling. Sluit deze poging alleen af als je voor deze bestelling geen cash of bonnetjes meer in handen hebt. Een bestaande verkoop blijft staan.','Er is geen cash of bonnetje ingehouden','Poging afsluiten zonder verkoop','Poging afgesloten zonder verkoop.','Volgende bestelling'],
 en:['Close attempt','Check the physical payment first. Close this attempt only if you are not holding cash or vouchers for this order. Any existing sale will be retained.','No cash or vouchers were retained','Close attempt without a sale','Attempt closed without a sale.','Next order'],
 fr:['Clôturer la tentative','Vérifiez le paiement physique. Ne clôturez cette tentative que si vous ne gardez ni espèces ni tickets pour cette commande. Toute vente déjà enregistrée est conservée.','Aucune espèce ni aucun ticket n’a été conservé','Clôturer sans enregistrer de vente','Tentative clôturée sans vente.','Commande suivante'],
 de:['Versuch abschließen','Prüfe zuerst die Zahlung vor Ort. Schließe diesen Versuch nur ab, wenn du für diese Bestellung weder Bargeld noch Bons behalten hast. Ein bestehender Verkauf bleibt erhalten.','Kein Bargeld und keine Bons einbehalten','Versuch ohne Verkauf abschließen','Versuch ohne Verkauf abgeschlossen.','Nächste Bestellung'],
} as const

export function StaffUnbookedResolution({locale,closed,busy,close,next}:{
 locale:keyof typeof copy;closed:boolean;busy:boolean;close?:((tenderClear:boolean)=>void);next:()=>void
}){
 const [clear,setClear]=useState(false)
 const [title,help,attest,confirm,done,nextLabel]=copy[locale]
 if(closed)return <section className="space-y-2" aria-label={title} data-staff-attempt="closed">
  <p role="status">{done}</p>
  <button type="button" disabled={busy} onClick={next}>{nextLabel}</button>
 </section>
 if(!close)return null
 return <details>
  <summary>{title}</summary>
  <p>{help}</p>
  <label><input type="checkbox" checked={clear} disabled={busy} onChange={event=>setClear(event.currentTarget.checked)}/> {attest}</label>
  <button type="button" disabled={!clear||busy} onClick={()=>{setClear(false);close(clear)}}>{confirm}</button>
 </details>
}
