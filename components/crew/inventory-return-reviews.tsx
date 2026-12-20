import { decideInventorySettlement } from '@/lib/actions/uptilldawn'
import { inventoryAccessUnavailableCopy, inventoryWriteUnconfirmedCopy } from '@/lib/crew/inventory-write-receipt'
import type { InventoryReturnReview } from '@/lib/crew/inventory-return-reviews'
import { ConfirmedWriteForm } from '@/components/crew/task-create-form'

const copy={
 nl:['Materiaalmeldingen','Materiaalmeldingen konden niet bevestigd worden.','Inventaris opnieuw laden','Teruggebracht','Beschadigd','Vermist','Aantal','Beslissing','Kies een beslissing','Bevestigen','Afwijzen','Toelichting','Verplicht bij afwijzen, minimaal 3 tekens.','Beslissing opslaan','Beslissing opgeslagen.','Geef een reden van minstens 3 tekens.','Beslissing geweigerd. Controleer of de melding nog openstaat.'],
 fr:['Signalements de matériel','Les signalements de matériel n’ont pas pu être confirmés.','Recharger l’inventaire','Retourné','Endommagé','Manquant','Quantité','Décision','Choisir une décision','Approuver','Refuser','Motif','Obligatoire en cas de refus, au moins 3 caractères.','Enregistrer la décision','Décision enregistrée.','Saisissez un motif d’au moins 3 caractères.','Décision refusée. Vérifiez si le signalement est toujours ouvert.'],
 en:['Equipment reports','Equipment reports could not be confirmed.','Reload inventory','Returned','Damaged','Missing','Quantity','Decision','Choose a decision','Approve','Reject','Reason','Required when rejecting, at least 3 characters.','Save decision','Decision saved.','Enter a reason of at least 3 characters.','Decision rejected. Check whether the report is still open.'],
 de:['Materialmeldungen','Materialmeldungen konnten nicht bestätigt werden.','Bestand neu laden','Zurückgegeben','Beschädigt','Vermisst','Anzahl','Entscheidung','Entscheidung auswählen','Genehmigen','Ablehnen','Begründung','Bei Ablehnung erforderlich, mindestens 3 Zeichen.','Entscheidung speichern','Entscheidung gespeichert.','Gib eine Begründung mit mindestens 3 Zeichen ein.','Entscheidung abgelehnt. Prüfe, ob die Meldung noch offen ist.'],
} as const
export function InventoryReturnReviews({locale,rows}:{locale:keyof typeof copy;rows:InventoryReturnReview[]|null}){
 const [title,unavailable,reload,returned,damaged,missing,quantity,decision,choose,approve,reject,reason,help,save,saved,shortReason,rejected]=copy[locale]
 const conditionsCopy={returned,damaged,missing}
 if(rows===null)return <section data-no-translate className="space-y-2 rounded-xl border p-3">
  <h3 className="font-bold">{title}</h3><p role="alert">{unavailable}</p><a href="" className="underline">{reload}</a>
 </section>
 if(!rows.length)return null
 return <section data-no-translate className="space-y-3 rounded-xl border p-3">
  <h3 className="font-bold">{title} ({rows.length})</h3>
  {rows.map(row=><article key={row.id} className="space-y-2 rounded-lg border p-3">
   <h4 className="font-semibold">{row.item}</h4>
   <p>{conditionsCopy[row.condition]} · {quantity}: {row.quantity}</p>
   {row.notes&&<p>{row.notes}</p>}
   <ConfirmedWriteForm createAction={decideInventorySettlement} className="grid gap-2 sm:grid-cols-2" timeoutMs={17000}
    submitLabel={save} submitClassName="col-span-full rounded-lg border p-2 font-semibold"
    messages={{saved,unknown:inventoryWriteUnconfirmedCopy[locale],refresh:reload,errors:{access_unavailable:inventoryAccessUnavailableCopy[locale],inventory_decision_note:shortReason,inventory_decision_rejected:rejected}}}>
    <input type="hidden" name="request_id" value={row.id}/>
    <label className="grid gap-1">{decision}<select name="decision" required defaultValue="" className="rounded border bg-background p-2">
     <option value="" disabled>{choose}</option><option value="approved">{approve}</option><option value="rejected">{reject}</option>
    </select></label>
    <label className="grid gap-1">{reason}<input name="note" maxLength={1000} aria-describedby={'inventory-return-'+row.id} className="rounded border bg-background p-2"/>
     <span id={'inventory-return-'+row.id} className="text-sm text-muted-foreground">{help}</span>
    </label>
   </ConfirmedWriteForm>
  </article>)}
 </section>
}
