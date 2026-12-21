'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { showSaveSuccess } from '@/lib/client-save-success'
import { humanizeAppError } from '@/lib/client-error-message'
import { guestlistFieldCopy } from '@/lib/events/guestlist-scope-copy'
import {GUESTLIST_DOCUMENT_UNAVAILABLE} from '@/lib/events/guestlist-document-read'
import {guestlistImportCounts} from '@/lib/events/guestlist-import-receipt'
import {withRequestDeadline} from '@/lib/request-deadline'
import type { SupportedUiLocale } from '@/lib/locale-preferences'

const checkImportCopy={
 nl:{submit:'DOCUMENT IMPORTEREN',busy:'IMPORTEREN…',check:'Guestlist opnieuw laden',uncertain:'De import is niet bevestigd. Controleer de guestlist voordat je opnieuw importeert.'},
 fr:{submit:'IMPORTER LE DOCUMENT',busy:'IMPORTATION…',check:'Recharger la liste des invités',uncertain:'L’importation n’est pas confirmée. Vérifiez la liste des invités avant de réimporter.'},
 en:{submit:'IMPORT DOCUMENT',busy:'IMPORTING…',check:'Reload guest list',uncertain:'The import was not confirmed. Check the guest list before importing again.'},
 de:{submit:'DOKUMENT IMPORTIEREN',busy:'WIRD IMPORTIERT…',check:'Gästeliste neu laden',uncertain:'Der Import wurde nicht bestätigt. Prüfe die Gästeliste vor einem erneuten Import.'},
} as const

const accessUnavailable={
 nl:'De toegang kon tijdelijk niet worden gecontroleerd. Je bestand blijft geselecteerd. Probeer opnieuw.',
 fr:'L’accès n’a pas pu être vérifié. Votre fichier reste sélectionné. Réessayez.',
 en:'Access could not be verified. Your file is still selected. Try again.',
 de:'Der Zugriff konnte nicht geprüft werden. Deine Datei bleibt ausgewählt. Versuche es erneut.',
} as const

const fileUnavailable={
 nl:'Het importbestand kon niet worden gelezen. Selecteer het bestand opnieuw.',
 fr:'Le fichier d’importation n’a pas pu être lu. Sélectionnez-le à nouveau.',
 en:'The import file could not be read. Select the file again.',
 de:'Die Importdatei konnte nicht gelesen werden. Wähle die Datei erneut aus.',
} as const

const duplicateColumn={
 nl:'Dubbele kolom in het importbestand: geef elke kolom een unieke naam.',
 fr:'Colonne en double : donnez un nom unique à chaque colonne.',
 en:'Duplicate column: give each column a unique name.',
 de:'Doppelte Spalte: Gib jeder Spalte einen eindeutigen Namen.',
} as const

const conflictingPeople={
 nl:'Vul per rij alleen Artiest of Gast in, niet beide. Er is niets geïmporteerd.',
 fr:'Dans chaque ligne, renseignez soit Artiste, soit Invité, pas les deux. Rien n’a été importé.',
 en:'Fill in either Artist or Guest on each row, not both. Nothing was imported.',
 de:'Fülle pro Zeile entweder Künstler oder Gast aus, nicht beides. Es wurde nichts importiert.',
} as const

const mismatchedNames={
 nl:'De kolommen Naam en Artiest/Gast bevatten verschillende namen op dezelfde rij. Er is niets geïmporteerd.',
 fr:'Les colonnes Nom et Artiste/Invité contiennent des noms différents sur la même ligne. Rien n’a été importé.',
 en:'The Name and Artist/Guest columns contain different names on the same row. Nothing was imported.',
 de:'Die Spalten Name und Künstler/Gast enthalten in derselben Zeile unterschiedliche Namen. Es wurde nichts importiert.',
} as const

const mismatchedType={
 nl:'De kolom Type spreekt de ingevulde kolom Artiest of Gast tegen. Er is niets geïmporteerd.',
 fr:'La colonne Type contredit la colonne Artiste ou Invité renseignée. Rien n’a été importé.',
 en:'The Type column conflicts with the filled Artist or Guest column. Nothing was imported.',
 de:'Die Spalte Typ widerspricht der ausgefüllten Spalte Künstler oder Gast. Es wurde nichts importiert.',
} as const

const invalidWorksheet={
 nl:'Ongeldig Excel-werkblad. Exporteer het bestand opnieuw en probeer nog eens. Er is niets geïmporteerd.',
 fr:'Feuille Excel invalide. Exportez de nouveau le fichier, puis réessayez. Rien n’a été importé.',
 en:'Invalid Excel worksheet. Export the file again, then retry. Nothing was imported.',
 de:'Ungültiges Excel-Arbeitsblatt. Exportiere die Datei erneut und versuche es noch einmal. Es wurde nichts importiert.',
} as const

const invalidSpots={
 nl:'Vul bij Plaatsen een geheel getal van 1 tot 100 in. Er is niets geïmporteerd.',
 fr:'Dans la colonne Places, saisissez un entier de 1 à 100. Rien n’a été importé.',
 en:'Enter a whole number from 1 to 100 in the Spots column. Nothing was imported.',
 de:'Gib in der Spalte Plätze eine ganze Zahl von 1 bis 100 ein. Es wurde nichts importiert.',
} as const

export function GuestlistImportForm({eventId,locale='nl'}:{eventId:string;locale?:SupportedUiLocale}){
  const fields=guestlistFieldCopy[locale],helpId=useId()
  const [busy,setBusy]=useState(false)
  const [checkFirst,setCheckFirst]=useState(false)
  const locked=useRef(false)
  const copy=checkImportCopy[locale]
  const [message,setMessage]=useState('')

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(locked.current||checkFirst)return
    if(typeof navigator!=='undefined'&&!navigator.onLine){
      setMessage(humanizeAppError(new TypeError('Failed to fetch'),locale))
      return
    }
    const formData=new FormData(event.currentTarget)
    locked.current=true
    setBusy(true);setMessage('')
    const requireCheck=()=>{setCheckFirst(true);setMessage(copy.uncertain)}
    let release=true
    try{
      formData.set('event_id',eventId)
      const {response,payload}=await withRequestDeadline(25_000,async signal=>{
        const response=await fetch('/api/guestlist/import',{method:'POST',body:formData,signal})
        return {response,payload:await response.json().catch(()=>null)}
      })
      if(response.status===503&&payload?.code==='guestlist_access_unavailable'){
        setMessage(accessUnavailable[locale])
        return
      }
      if(response.status===503&&payload?.code==='guestlist_file_unreadable'){
        setMessage(fileUnavailable[locale])
        return
      }
      if(response.status===400&&payload?.code==='guestlist_duplicate_column'){
        setMessage(duplicateColumn[locale])
        return
      }
      if(response.status===400&&payload?.code==='guestlist_conflicting_people'){
        setMessage(conflictingPeople[locale])
        return
      }
      if(response.status===400&&payload?.code==='guestlist_name_mismatch'){
        setMessage(mismatchedNames[locale])
        return
      }
      if(response.status===400&&payload?.code==='guestlist_type_mismatch'){
        setMessage(mismatchedType[locale])
        return
      }
      if(response.status===400&&payload?.code==='guestlist_invalid_worksheet'){
        setMessage(invalidWorksheet[locale])
        return
      }
      if(response.status===400&&payload?.code==='guestlist_invalid_spots'){
        setMessage(invalidSpots[locale])
        return
      }
      const notStarted=response.status===503&&
        (payload?.error===GUESTLIST_DOCUMENT_UNAVAILABLE||payload?.error==='Geen toegang.')
      if(response.status>=500&&!notStarted){release=false;requireCheck();return}
      if(!response.ok){
        setMessage(humanizeAppError(payload?.error||'Guestlist kon niet worden geïmporteerd.',locale))
        return
      }
      const confirmed=guestlistImportCounts(payload)
      if(!confirmed||confirmed.inserted+confirmed.duplicates===0){release=false;requireCheck();return}
      release=false
      showSaveSuccess()
      window.location.reload()
    }catch{
      release=false
      requireCheck()
    }finally{
      if(release)locked.current=false
      setBusy(false)
    }
  }

  return <form method="post" onSubmit={submit} className="grid gap-2">
    <label className="grid gap-1 text-sm font-semibold">{fields.file}
      <input
        type="file"
        aria-describedby={helpId}
        name="file"
        disabled={busy||checkFirst}
        required
        accept=".pdf,.docx,.xlsx,.xls,.xlsm,.xlsb,.ods,.odt,.numbers,.csv,.txt,.jpg,.jpeg,.png,.webp,application/pdf,text/csv,text/plain,image/jpeg,image/png,image/webp"
        className="rounded-lg border bg-background p-3 font-normal"
      />
    </label>
    <p id={helpId} className="text-xs text-muted-foreground">{fields.fileHelp}</p>
    <button data-no-translate disabled={busy||checkFirst} className="rounded-xl border px-4 py-3 font-bold">{busy?copy.busy:copy.submit}</button>
    {message&&<p data-no-translate role="status" className="rounded-lg border p-2 text-sm">{message}</p>}
    {checkFirst&&<button type="button" onClick={()=>window.location.reload()} className="rounded-xl border px-4 py-3 font-bold">{copy.check}</button>}
  </form>
}
