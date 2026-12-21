'use client'
import {useEffect,useId,useRef,useState} from 'react'
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from '@/lib/locale-preferences'
import {humanizeAppError} from '@/lib/client-error-message'
import {importBriefingLocally} from '@/lib/briefing-local-import'
import {OfflineOcrPrepButton} from '@/components/crew/offline-ocr-prep-button'
import {generateCrewBriefingDraft,crewBriefingReview,CREW_BRIEFING_BODY_LIMIT,type CrewBriefingEventContext} from '@/lib/crew-briefing-template'
const templateLabels={
 nl:{button:'Gebruik crewbriefing-sjabloon',confirm:'Bestaande titel en tekst vervangen door het crewbriefing-sjabloon?',success:'Sjabloon ingevuld. Vervang alle velden tussen [ ] door de juiste eventinformatie voordat je publiceert.',review:'Nog in te vullen velden',ready:'Briefing klaar voor controle',titleMissing:'Titel ontbreekt',bodyMissing:'Instructies ontbreken',importTitle:'titel',importBody:'instructies',importJoin:' en ',importDone:'geïmporteerd. Controleer de briefing voor opslaan.',importImages:'ingesloten afbeeldingen worden automatisch als bijlage opgeslagen. Controleer alles voor opslaan.',importEmpty:'Geen leesbare briefingtekst gevonden. Controleer het bestand of vul de briefing handmatig in.',importReading:'Bestand wordt gelezen…',importFailed:'Analyse mislukt.',importHeading:'Importeer briefing',importDescription:'Importeer offline op je toestel, zonder externe AI of API-sleutel. Controleer titel en instructies altijd voor opslaan.',importFormats:'PDF, DOCX, PPTX, XLSX, TXT, CSV, JPG, PNG of WEBP · maximaal 20 MB. Afbeeldingen in DOCX, PPTX en XLSX worden waar mogelijk automatisch als bijlage toegevoegd.',titlePlaceholder:'Titel'},
 fr:{button:'Utiliser le modèle de briefing',confirm:'Remplacer le titre et le texte existants par le modèle de briefing ?',success:'Modèle inséré. Remplacez tous les champs entre [ ] par les informations de l’événement avant publication.',review:'Champs à vérifier',ready:'Briefing prêt pour vérification',titleMissing:'Titre manquant',bodyMissing:'Instructions manquantes',importTitle:'titre',importBody:'instructions',importJoin:' et ',importDone:'importés. Vérifiez le briefing avant de l’enregistrer.',importImages:'images intégrées seront automatiquement ajoutées en pièces jointes. Vérifiez tout avant d’enregistrer.',importEmpty:'Aucun texte de briefing lisible trouvé. Vérifiez le fichier ou remplissez le briefing manuellement.',importReading:'Lecture du fichier en cours…',importFailed:'Échec de l’analyse.',importHeading:'Importer un briefing',importDescription:'Importez sur votre appareil, hors ligne et sans API d’IA externe. Vérifiez le titre et les instructions avant enregistrement.',importFormats:'PDF, DOCX, PPTX, XLSX, TXT, CSV, JPG, PNG ou WEBP · 20 Mo maximum. Les images des fichiers DOCX, PPTX et XLSX sont ajoutées en pièces jointes lorsque possible.',titlePlaceholder:'Titre'},
 en:{button:'Use crew briefing template',confirm:'Replace the existing title and text with the crew briefing template?',success:'Template inserted. Replace all fields in [ ] with the correct event information before publishing.',review:'Fields requiring review',ready:'Briefing ready for review',titleMissing:'Title missing',bodyMissing:'Instructions missing',importTitle:'title',importBody:'instructions',importJoin:' and ',importDone:'imported. Review the briefing before saving.',importImages:'embedded images will be automatically saved as attachments. Review everything before saving.',importEmpty:'No readable briefing text found. Check the file or complete the briefing manually.',importReading:'Reading file…',importFailed:'Analysis failed.',importHeading:'Import briefing',importDescription:'Import locally on your device, offline and without an external AI API. Always review the title and instructions before saving.',importFormats:'PDF, DOCX, PPTX, XLSX, TXT, CSV, JPG, PNG or WEBP · maximum 20 MB. Images in DOCX, PPTX and XLSX files are attached automatically when possible.',titlePlaceholder:'Title'},
 de:{button:'Crewbriefing-Vorlage verwenden',confirm:'Vorhandenen Titel und Text durch die Crewbriefing-Vorlage ersetzen?',success:'Vorlage eingefügt. Ersetzen Sie vor der Veröffentlichung alle Felder in [ ] durch die korrekten Eventinformationen.',review:'Zu prüfende Felder',ready:'Briefing bereit zur Prüfung',titleMissing:'Titel fehlt',bodyMissing:'Anweisungen fehlen',importTitle:'Titel',importBody:'Anweisungen',importJoin:' und ',importDone:'importiert. Prüfen Sie das Briefing vor dem Speichern.',importImages:'eingebettete Bilder werden automatisch als Anhänge gespeichert. Prüfen Sie alles vor dem Speichern.',importEmpty:'Kein lesbarer Briefingtext gefunden. Prüfen Sie die Datei oder füllen Sie das Briefing manuell aus.',importReading:'Datei wird gelesen…',importFailed:'Analyse fehlgeschlagen.',importHeading:'Briefing importieren',importDescription:'Auf diesem Gerät offline und ohne externe KI-API importieren. Titel und Anweisungen vor dem Speichern prüfen.',importFormats:'PDF, DOCX, PPTX, XLSX, TXT, CSV, JPG, PNG oder WEBP · maximal 20 MB. Bilder aus DOCX-, PPTX- und XLSX-Dateien werden nach Möglichkeit automatisch angehängt.',titlePlaceholder:'Titel'}
} as const
const missingWorksheetText={
 nl:'In het Excel-bestand ontbreekt tekst waarnaar een cel verwijst. Je invoer is behouden. Kies een hersteld bestand of vul de briefing handmatig in.',
 fr:'Dans le fichier Excel, il manque du texte référencé par une cellule. Votre saisie a été conservée. Choisissez un fichier corrigé ou complétez le briefing manuellement.',
 en:'The Excel file is missing text referenced by a cell. Your edits were kept. Choose a corrected file or complete the briefing manually.',
 de:'In der Excel-Datei fehlt Text, auf den eine Zelle verweist. Deine Eingaben wurden beibehalten. Wähle eine korrigierte Datei oder fülle das Briefing manuell aus.',
} as const
const clippedSource={
 nl:'De bron is te lang voor een volledige import. Je invoer is behouden. Kies een korter bestand of vul de briefing handmatig in.',
 fr:'Le fichier est trop long pour être importé en entier. Votre saisie a été conservée. Choisissez un fichier plus court ou complétez le briefing manuellement.',
 en:'The source is too long to import in full. Your edits were kept. Choose a shorter file or complete the briefing manually.',
 de:'Die Quelle ist zu lang für einen vollständigen Import. Deine Eingaben wurden beibehalten. Wähle eine kürzere Datei oder fülle das Briefing manuell aus.',
} as const
const recoveryCopy={
 nl:{cancel:'Import annuleren',timeout:'Het lezen duurt te lang. Probeer opnieuw of vul de briefing handmatig in.',remove:'Importbijlagen losmaken (tekst behouden)',retry:'Dit bestand opnieuw lezen',tooLong:'Tekst te lang. Kort de instructies in tot maximaal {limit} tekens om op te slaan. De tekst is niet automatisch ingekort tot die limiet.'},
 fr:{cancel:'Annuler l’importation',timeout:'La lecture prend trop de temps. Réessayez ou remplissez le briefing manuellement.',remove:'Retirer les pièces jointes importées (garder le texte)',retry:'Relire ce fichier',tooLong:'Texte trop long. Réduisez les instructions à {limit} caractères maximum pour enregistrer. Le texte n’a pas été raccourci automatiquement à cette limite.'},
 en:{cancel:'Cancel import',timeout:'Reading is taking too long. Retry or fill in the briefing manually.',remove:'Remove imported attachments (keep text)',retry:'Read this file again',tooLong:'Text too long. Shorten the instructions to {limit} characters or fewer to save. The text was not automatically shortened to that limit.'},
 de:{cancel:'Import abbrechen',timeout:'Das Lesen dauert zu lange. Versuche es erneut oder fülle das Briefing manuell aus.',remove:'Importierte Anhänge entfernen (Text behalten)',retry:'Diese Datei erneut lesen',tooLong:'Text zu lang. Kürze die Anweisungen zum Speichern auf höchstens {limit} Zeichen. Der Text wurde nicht automatisch auf diese Länge gekürzt.'},
} as const
const attachmentOnly={
 nl:'Afbeeldingen toegevoegd als bijlage. Er is geen tekst geïmporteerd.',
 fr:'Images ajoutées en pièces jointes. Aucun texte n’a été importé.',
 en:'Images attached. No text was imported.',
 de:'Bilder hinzugefügt. Es wurde kein Text importiert.',
} as const
const preservedEdit={
 nl:'Je wijzigingen zijn behouden. Lees het bestand opnieuw om de tekst te importeren.',
 fr:'Vos modifications ont été conservées. Relisez le fichier pour importer le texte.',
 en:'Your edits were kept. Read the file again to import its text.',
 de:'Deine Änderungen wurden beibehalten. Lies die Datei erneut, um den Text zu importieren.',
} as const
const fieldLabels={
 nl:{file:'Briefingbestand',body:'Instructies',bodyHelp:'Beschrijf wat de crew moet weten vóór en tijdens de shift.'},
 fr:{file:'Fichier du briefing',body:'Instructions',bodyHelp:'Décrivez ce que l’équipe doit savoir avant et pendant le service.'},
 en:{file:'Briefing file',body:'Instructions',bodyHelp:'Describe what the crew needs to know before and during the shift.'},
 de:{file:'Briefingdatei',body:'Anweisungen',bodyHelp:'Beschreibe, was die Crew vor und während der Schicht wissen muss.'},
} as const
const ACCEPT='.pdf,.docx,.pptx,.xlsx,.txt,.csv,image/jpeg,image/png,image/webp'
export function BriefingAnalysisFields({defaultTitle='',defaultBody='',bodyPlaceholder='Algemene instructie',eventName,eventContexts=[],workplaceContexts=[]}:{defaultTitle?:string;defaultBody?:string;bodyPlaceholder?:string;eventName?:string;eventContexts?:Array<{id:string}&CrewBriefingEventContext>;workplaceContexts?:Array<{id:string;event_id:string;name:string}>}){
 const [locale,setLocale]=useState<SupportedUiLocale>('nl')
 useEffect(()=>{const apply=()=>setLocale(activeUiLocale());apply();window.addEventListener(LANGUAGE_APPLIED_EVENT,apply);return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,apply)},[])
 const t=templateLabels[locale]
 const [title,setTitle]=useState(defaultTitle),[body,setBody]=useState(defaultBody),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),extractedRef=useRef<HTMLInputElement>(null)
 const [importFailed,setImportFailed]=useState(false),[hasSource,setHasSource]=useState(false)
 const fileRef=useRef<HTMLInputElement>(null),bodyRef=useRef<HTMLTextAreaElement>(null)
 const editRevision=useRef(0),activeImport=useRef<AbortController|null>(null)
 useEffect(()=>()=>{activeImport.current?.abort();activeImport.current=null},[])
 const issueId=useId(),formatId=useId(),bodyHelpId=useId()
 const fields=fieldLabels[locale]
 const recovery=recoveryCopy[locale]
 const lengthError=body.trim().length>CREW_BRIEFING_BODY_LIMIT?
  recovery.tooLong.replace('{limit}',new Intl.NumberFormat(locale).format(CREW_BRIEFING_BODY_LIMIT)):''
 // A disabled file picker is omitted from FormData. Prevent native submission
 // until the import settles, so a save cannot silently use the previous draft.
 const submissionError=busy?t.importReading:lengthError
 useEffect(()=>{bodyRef.current?.setCustomValidity(submissionError)},[submissionError])
 const review=crewBriefingReview(title,body)
 const unresolved=review.missing
 function updateExtracted(files?:FileList){
  const field=extractedRef.current
  if(!field)return
  if(files)field.files=files
  else field.value=''
  field.dispatchEvent(new Event('change',{bubbles:true}))
 }
 function removeImport(){
  const previous=activeImport.current;activeImport.current=null;previous?.abort();setBusy(false)
  if(fileRef.current)fileRef.current.value=''
  setHasSource(false);setImportFailed(false);setMessage('')
  updateExtracted()
 }
 async function analyze(file:File){
  activeImport.current?.abort()
  const current=new AbortController();activeImport.current=current
  const initialRevision=editRevision.current
  setBusy(true);setImportFailed(false);setMessage('');updateExtracted()
  try{
   // Every supported format is processed locally, including Office media.
   // No upload or paid AI service is needed for this import.
   const result=await importBriefingLocally(file,locale,current.signal)
   if(activeImport.current!==current)return
   if(editRevision.current!==initialRevision){
    setMessage(preservedEdit[locale]);setImportFailed(true)
    return
   }
   if(result.missingWorksheetText){
    setMessage(missingWorksheetText[locale]);setImportFailed(true)
    return
   }
   if(result.sourceTextClipped){
    setMessage(clippedSource[locale]);setImportFailed(true)
    return
   }
   if(!result.title?.trim()&&!result.instructions?.trim()&&!result.images.length)throw new Error(t.importEmpty)
   // Use the validated type and, for Unicode text exports, UTF-8 bytes.
   // The server still performs its normal upload checks.
   const input=fileRef.current
   if(result.normalizedAttachment&&input?.files?.[0]===file){
    const attachment=new DataTransfer()
    attachment.items.add(result.normalizedAttachment)
    input.files=attachment.files
   }
   let extracted=0
   if(extractedRef.current&&result.images.length){
    const transfer=new DataTransfer()
    for(const image of result.images)transfer.items.add(image)
    extracted=transfer.files.length
    updateExtracted(transfer.files)
   }
   if(result.title?.trim())setTitle(result.title)
   if(result.instructions?.trim())setBody(result.instructions)
   const importedParts=[result.title?.trim()?t.importTitle:null,result.instructions?.trim()?t.importBody:null].filter(Boolean).join(t.importJoin)
   setMessage(!importedParts&&extracted?attachmentOnly[locale]:extracted?importedParts+" "+t.importDone+" "+extracted+" "+t.importImages:importedParts+" "+t.importDone)
  }catch(error){
   if(activeImport.current!==current)return
   const result={error:error instanceof Error?error.message:null}
   setMessage(error instanceof DOMException&&error.name==='TimeoutError'?recovery.timeout:humanizeAppError(result.error||t.importFailed,locale))
   setImportFailed(true)
  }finally{if(activeImport.current===current){activeImport.current=null;setBusy(false)}}
 }
 return <>
  <div className="grid gap-2 rounded-xl border border-dashed p-4">
   <div className="font-semibold">{t.importHeading}</div>
   <div className="text-xs text-muted-foreground">{t.importDescription}</div>
   <label className="grid gap-1 text-sm font-semibold"><span>{fields.file}</span>
   <input ref={fileRef} name="briefing_document" aria-describedby={formatId} type="file" accept={ACCEPT} disabled={busy} className="rounded-lg border bg-background p-2" onChange={event=>{const file=event.target.files?.[0];if(file){setHasSource(true);void analyze(file)}else removeImport()}}/>
   </label>
   <input ref={extractedRef} name="photos" type="file" multiple className="hidden" tabIndex={-1} aria-hidden="true"/>
   <span id={formatId} className="text-xs text-muted-foreground">{t.importFormats}</span>
   <OfflineOcrPrepButton locale={locale}/>
   {(busy||message)&&<span role="status" className="text-xs">{busy?t.importReading:message}</span>}
   {hasSource&&<button type="button" className="justify-self-start rounded-lg border px-3 py-2 text-sm" onClick={removeImport}>{busy?recovery.cancel:recovery.remove}</button>}
   {importFailed&&<button type="button" className="justify-self-start rounded-lg border px-3 py-2 text-sm" disabled={busy}
    onClick={()=>{const file=fileRef.current?.files?.[0];if(file)void analyze(file)}}>{recovery.retry}</button>}
  </div>
  <button type="button" className="rounded-lg border px-3 py-2 text-sm font-semibold" onClick={event=>{if((title.trim()||body.trim())&&!window.confirm(t.confirm))return;const form=event.currentTarget.closest('form');const data=form?new FormData(form):null;const workplaceId=String(data?.get('workplace_id')||'');const selectedEventId=String(data?.get('event_id')||'');const workplace=workplaceContexts.find(item=>item.id===workplaceId&&(!selectedEventId||item.event_id===selectedEventId));const eventId=selectedEventId||workplace?.event_id||'';const context=eventContexts.find(item=>item.id===eventId);const draft=generateCrewBriefingDraft({...context,name:context?.name||(!selectedEventId?eventName:undefined),workplace:workplace?.name});editRevision.current++;setTitle(draft.title);setBody(draft.body);setMessage(t.success)}}>{t.button}</button>
  <label className="grid gap-1 text-sm font-semibold"><span>{t.titlePlaceholder}</span><input name="title" required className="border bg-background p-3 font-normal" value={title} onChange={event=>{editRevision.current++;setTitle(event.target.value)}}/></label>
  <label className="grid gap-1 text-sm font-semibold"><span>{fields.body}</span><textarea ref={bodyRef} name="body" required aria-invalid={Boolean(lengthError)} aria-describedby={lengthError?bodyHelpId+' '+issueId:bodyHelpId} placeholder={bodyPlaceholder} className="min-h-28 border bg-background p-3 font-normal" value={body} onChange={event=>{editRevision.current++;setBody(event.target.value)}}/></label>
  <p id={bodyHelpId} className="text-xs text-muted-foreground">{fields.bodyHelp}</p>
  {lengthError&&<p id={issueId} role="alert" className="text-sm text-red-400" data-no-translate>{lengthError}</p>}
  {(title.trim()||body.trim())&&<div role="status" aria-live="polite" className={`rounded-lg border p-3 text-sm ${review.ready?'border-emerald-500/40 bg-emerald-500/10':'border-amber-500/40 bg-amber-500/10'}`}> <strong>{review.ready?t.ready:t.review}</strong>{!review.ready&&<ul className="mt-2 list-disc pl-5">{review.issues.includes('title')&&<li>{t.titleMissing}</li>}{review.issues.includes('body')&&<li>{t.bodyMissing}</li>}{unresolved.map(item=><li key={item}>{item}</li>)}</ul>}</div>}
 </>
}
