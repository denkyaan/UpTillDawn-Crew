'use client'

import {useState} from 'react'

const copy={
 nl:['Poging afsluiten','Controleer de fysieke betaling. Sluit deze poging alleen af als je voor deze bestelling geen cash of bonnetjes meer in handen hebt. Een bestaande verkoop blijft staan.','Er is geen cash of bonnetje ingehouden','Poging afsluiten zonder verkoop','Poging afgesloten zonder verkoop.','Volgende bestelling'],
 en:['Close attempt','Check the physical payment first. Close this attempt only if you are not holding cash or vouchers for this order. Any existing sale will be retained.','No cash or vouchers were retained','Close attempt without a sale','Attempt closed without a sale.','Next order'],
 fr:['Clôturer la tentative','Vérifiez le paiement physique. Ne clôturez cette tentative que si vous ne gardez ni espèces ni tickets pour cette commande. Toute vente déjà enregistrée est conservée.','Aucune espèce ni aucun ticket n’a été conservé','Clôturer sans enregistrer de vente','Tentative clôturée sans vente.','Commande suivante'],
 de:['Versuch abschließen','Prüfe zuerst die Zahlung vor Ort. Schließe diesen Versuch nur ab, wenn du für diese Bestellung weder Bargeld noch Bons behalten hast. Ein bestehender Verkauf bleibt erhalten.','Kein Bargeld und keine Bons einbehalten','Versuch ohne Verkauf abschließen','Versuch ohne Verkauf abgeschlossen.','Nächste Bestellung'],
} as const

const previousCopy={
 nl:'Deze afrekening hoort bij je vorige shift. Je kunt enkel het bonnetje opnieuw controleren. Blijft het onbevestigd? Meld dit aan je verantwoordelijke.',
 en:'This checkout is from your previous shift. You can only check the receipt again. If it stays unconfirmed, tell your supervisor.',
 fr:'Cet encaissement date de votre service précédent. Vous pouvez uniquement revérifier le reçu. S’il reste non confirmé, avertissez votre responsable.',
 de:'Diese Buchung stammt aus deiner vorherigen Schicht. Du kannst nur den Beleg erneut prüfen. Bleibt er unbestätigt, melde es deiner Schichtleitung.',
} as const

const newShiftCopy={
 nl:'Deze afrekening hoort bij je vorige shift. De kassa controleert of ze nog afgesloten kan worden. Als dit niet lukt, meld het aan je verantwoordelijke.',
 en:'This checkout is from your previous shift. The register checks whether it can still be closed. If it cannot, tell your supervisor.',
 fr:'Cet encaissement date de votre service précédent. La caisse vérifie s’il peut encore être clôturé. Sinon, avertissez votre responsable.',
 de:'Diese Buchung stammt aus deiner vorherigen Schicht. Die Kasse prüft, ob sie noch geschlossen werden kann. Falls nicht, melde es deiner Schichtleitung.',
} as const

export function StaffUnbookedResolution({locale,closed,previousShift,previousShiftCloseable,busy,close,next}:{
 locale:keyof typeof copy;closed:boolean;previousShift:boolean;previousShiftCloseable:boolean;busy:boolean;close?:((tenderClear:boolean)=>void);next:()=>void
}){
 const [clear,setClear]=useState(false)
 const [title,help,attest,confirm,done,nextLabel]=copy[locale]
 if(closed)return <section className="space-y-2" aria-label={title} data-staff-attempt="closed">
  <p role="status">{done}</p>
  <button type="button" disabled={busy} onClick={next}>{nextLabel}</button>
 </section>
 if(previousShift)return <p data-staff-previous-shift>{previousCopy[locale]}</p>
 if(!close)return null
 return <details>
  <summary>{title}</summary>
  {previousShiftCloseable&&<p data-staff-previous-shift>{newShiftCopy[locale]}</p>}
  <p>{help}</p>
  <label><input type="checkbox" checked={clear} disabled={busy} onChange={event=>setClear(event.currentTarget.checked)}/> {attest}</label>
  <button type="button" disabled={!clear||busy} onClick={()=>{setClear(false);close(clear)}}>{confirm}</button>
 </details>
}
