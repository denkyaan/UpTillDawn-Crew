"use client"

import {verifiedImportReceipt} from '@/lib/administration/import-receipt'
import {withRequestDeadline} from '@/lib/request-deadline'
import {readLocalCsvFile,unreadableLocalCsv} from "@/lib/administration/local-csv-file"
import {useEffect,useRef,useState,type ChangeEvent} from "react"
import {useRouter} from "next/navigation"
import {invoiceCsvHeader,validateInvoiceLinesCsv} from "@/lib/administration/invoice-line-csv"
import type {SupportedUiLocale} from "@/lib/locale-preferences"

type Draft={id:string;label:string}
const translations={
 nl:{title:"Factuurregels in één keer importeren",intro:"Importeer genormaliseerde CSV-regels in een bestaande EUR-conceptfactuur. De regels worden toegevoegd, niet vervangen. Controleer alle bedragen en de originele factuur vóór goedkeuring. Dit is geen OCR.",document:"Conceptfactuur",choose:"Selecteer een concept",file:"CSV met factuurregels (max. 100 KB, 100 regels)",template:"Download voorbeeld-CSV",preview:"Voorvertoning",count:"Regels",net:"Berekend exclusief btw",tax:"Berekende btw",description:"Omschrijving",quantity:"Aantal",price:"Eenheidsprijs",vat:"Btw %",submit:"Regels toevoegen aan concept",busy:"Importeren…",saved:"Nieuwe regels toegevoegd",skipped:"Identiek bestand eerder geïmporteerd: geen dubbele regels",invalid:"CSV ongeldig. Controleer de kolommen en aangegeven rijnummers.",failed:"Import geweigerd. De factuur en regels zijn niet gedeeltelijk gewijzigd.",empty:"Maak eerst een EUR-aankoop- of verkoopfactuur als concept.",note:"Voorraad wordt pas geboekt na aparte Admin-goedkeuring en ontvangstregistratie.",confirm:"Deze gevalideerde regels toevoegen aan het geselecteerde concept?",loading:"Bestand lezen…"},
 fr:{title:"Importer les lignes de facture en une fois",intro:"Importez un CSV normalisé dans un brouillon de facture EUR. Les lignes sont ajoutées, sans remplacer les autres. Vérifiez la facture originale et les montants avant approbation. Ce n’est pas de l’OCR.",document:"Brouillon de facture",choose:"Choisir un brouillon",file:"CSV de lignes (100 Ko, 100 lignes max.)",template:"Télécharger le modèle CSV",preview:"Aperçu",count:"Lignes",net:"Net calculé",tax:"TVA calculée",description:"Description",quantity:"Quantité",price:"Prix unitaire",vat:"TVA %",submit:"Ajouter les lignes au brouillon",busy:"Importation…",saved:"Nouvelles lignes ajoutées",skipped:"Fichier identique déjà importé : aucun doublon",invalid:"CSV invalide. Vérifiez les colonnes et les numéros de lignes.",failed:"Import refusé. Aucune modification partielle de la facture.",empty:"Créez d’abord un brouillon de facture d’achat ou de vente EUR.",note:"Le stock est mis à jour uniquement après approbation et réception distinctes par Admin.",confirm:"Ajouter les lignes vérifiées au brouillon choisi ?",loading:"Lecture du fichier…"},
 en:{title:"Import invoice lines in bulk",intro:"Import normalized CSV rows into an existing EUR invoice draft. Rows append; they never replace existing lines. Verify the original invoice and amounts before approval. This is not OCR.",document:"Invoice draft",choose:"Select a draft",file:"Invoice lines CSV (max 100 KB, 100 rows)",template:"Download example CSV",preview:"Preview",count:"Rows",net:"Calculated net",tax:"Calculated VAT",description:"Description",quantity:"Quantity",price:"Unit price",vat:"VAT %",submit:"Add lines to draft",busy:"Importing…",saved:"New lines added",skipped:"Identical file already imported: no duplicated lines",invalid:"Invalid CSV. Check columns and flagged row numbers.",failed:"Import refused. Invoice and lines were not partially changed.",empty:"Create a EUR purchase or sales invoice draft first.",note:"Inventory changes only after separate Admin approval and receipt recording.",confirm:"Append these validated rows to the selected invoice draft?",loading:"Reading file…"},
 de:{title:"Rechnungspositionen gesammelt importieren",intro:"Normierte CSV-Positionen in einen bestehenden EUR-Rechnungsentwurf übernehmen. Positionen werden ergänzt, nicht ersetzt. Originalrechnung und Beträge vor Freigabe prüfen. Keine OCR-Erkennung.",document:"Rechnungsentwurf",choose:"Entwurf auswählen",file:"CSV mit Rechnungspositionen (max. 100 KB, 100 Zeilen)",template:"CSV-Beispiel herunterladen",preview:"Vorschau",count:"Positionen",net:"Berechneter Nettobetrag",tax:"Berechnete MwSt.",description:"Beschreibung",quantity:"Menge",price:"Stückpreis",vat:"MwSt. %",submit:"Positionen ergänzen",busy:"Importiere…",saved:"Neue Positionen ergänzt",skipped:"Identische Datei bereits importiert: keine doppelten Positionen",invalid:"Ungültige CSV. Spalten und Zeilennummern prüfen.",failed:"Import abgelehnt. Rechnung und Positionen wurden nicht teilweise geändert.",empty:"Zuerst EUR-Einkaufs- oder Verkaufsrechnungsentwurf erstellen.",note:"Bestandsänderungen erfordern gesonderte Admin-Freigabe und Wareneingang.",confirm:"Diese geprüften Positionen zum gewählten Entwurf hinzufügen?",loading:"Datei wird gelesen…"}
} as const

const recoveryCopy={
 nl:{unknown:'Resultaat van de import niet bevestigd. Controleer het concept of probeer opnieuw met precies hetzelfde bestand.',retry:'Opnieuw proberen met hetzelfde bestand',abandon:'Andere import kiezen',confirm:'Dit importresultaat blijft onbevestigd. Controleer eerst het concept voordat je een ander bestand importeert.'},
 en:{unknown:'Import outcome not confirmed. Check the draft or retry with exactly the same file.',retry:'Retry with the same file',abandon:'Choose another import',confirm:'This import remains unconfirmed. Check the draft before importing a different file.'},
 fr:{unknown:'Résultat de l’import non confirmé. Vérifiez le brouillon ou réessayez avec exactement le même fichier.',retry:'Réessayer avec le même fichier',abandon:'Choisir un autre import',confirm:'Cet import reste non confirmé. Vérifiez le brouillon avant d’importer un autre fichier.'},
 de:{unknown:'Importergebnis nicht bestätigt. Prüfe den Entwurf oder versuche es mit genau derselben Datei erneut.',retry:'Mit derselben Datei erneut versuchen',abandon:'Anderen Import wählen',confirm:'Dieser Import bleibt unbestätigt. Prüfe den Entwurf vor dem Import einer anderen Datei.'},
} as const
const missingDraftCopy={
 nl:'Het gekozen concept is niet meer beschikbaar. Kies opnieuw. Je CSV-bestand blijft behouden.',
 en:'The selected draft is no longer available. Choose again. Your CSV file is kept.',
 fr:'Le brouillon sélectionné n’est plus disponible. Choisissez à nouveau. Votre fichier CSV est conservé.',
 de:'Der ausgewählte Entwurf ist nicht mehr verfügbar. Wähle erneut. Deine CSV-Datei bleibt erhalten.',
} as const
const definitiveRejection=new Set(['forbidden','access_denied','invalid_or_too_large_upload','invalid_import_request','invalid_file_encoding','invalid_invoice_lines'])

const template=invoiceCsvHeader+"\n\"Merchandising T-shirts\",10,12.50,21\n\"Venue supplies\",2,45.00,21\n"
export default function InvoiceLineCsvImport({locale,drafts}:{locale:SupportedUiLocale;drafts:Draft[]}){
 const t=translations[locale],safe=recoveryCopy[locale],router=useRouter()
 const inputRef=useRef<HTMLInputElement|null>(null),revision=useRef(0),working=useRef(false)
 const read=useRef<AbortController|null>(null)
 useEffect(()=>()=>read.current?.abort(),[])
 const [{id:documentId,label:documentLabel},setDraft]=useState({id:"",label:""})
 const [file,setFile]=useState<File|null>(null)
 const [csv,setCsv]=useState<string|null>(null)
 const [reading,setReading]=useState(false),[busy,setBusy]=useState(false)
 const [requestId,setRequestId]=useState("")
 const [message,setMessage]=useState("")
 const [unconfirmed,setUnconfirmed]=useState(false)
 const listedDraft=drafts.find(draft=>draft.id===documentId)
 const missingDraft=Boolean(documentId&&!listedDraft&&!unconfirmed)
 const pendingDraft=unconfirmed&&!listedDraft&&documentId?{id:documentId,label:documentLabel}:null

 const preview=csv===null?null:validateInvoiceLinesCsv(csv)
 const money=(cents:number)=>new Intl.NumberFormat(locale==='en'?'en-BE':locale==='de'?'de-BE':locale==='fr'?'fr-BE':'nl-BE',{style:'currency',currency:'EUR'}).format(cents/100)
 async function selectedFile(event:ChangeEvent<HTMLInputElement>){
  const input=event.currentTarget,next=input.files?.[0],id=++revision.current
  read.current?.abort();read.current=null
  setFile(null);setCsv(null);setMessage("");setRequestId("");setReading(false)
  if(!next)return
  if(next.size===0||next.size>100_000||!next.name.toLowerCase().endsWith(".csv")){
   input.value="";setMessage(t.invalid);return
  }
  const controller=new AbortController()
  read.current=controller;setReading(true)
  try{
   const contents=await readLocalCsvFile(next,controller.signal)
   if(id===revision.current&&!controller.signal.aborted){setFile(next);setCsv(contents);setRequestId(crypto.randomUUID())}
  }catch{
   if(id===revision.current&&!controller.signal.aborted){input.value="";setMessage(unreadableLocalCsv[locale])}
  }finally{if(read.current===controller&&!controller.signal.aborted){read.current=null;setReading(false)}}
 }
 function clearFile(){
  revision.current++;read.current?.abort();read.current=null;setReading(false);setFile(null);setCsv(null);setRequestId("")
  if(inputRef.current)inputRef.current.value=""
 }
 async function submit(retry=false){
  if(!documentId||(!retry&&!listedDraft)||!file||!requestId||!preview?.rows.length||preview.errors.length||working.current||unconfirmed!==retry)return
  if(!window.confirm(t.confirm))return
  working.current=true
  setBusy(true);setMessage("")
  const form=new FormData()
  form.set("documentId",documentId);form.set("requestId",requestId);form.set("file",file)
  try{
   const {response,result}=await withRequestDeadline(20000,async signal=>{
    const response=await fetch("/api/administration/finance/invoice-lines/import",{method:"POST",body:form,signal})
    const result=await response.json().catch(()=>null)
    return {response,result}
   })
   if(!retry&&!response.ok&&response.status<500&&definitiveRejection.has(result?.error)){
    setMessage(t.failed);return
   }
   const receipt=verifiedImportReceipt(result,preview.rows.length,{kind:"invoice-lines",documentId})
   if(!response.ok||!receipt)throw new Error()
   setMessage(receipt.inserted?t.saved+": "+receipt.inserted:t.skipped)
   setUnconfirmed(false);clearFile()
   router.refresh()
  }catch{setUnconfirmed(true)}
  finally{working.current=false;setBusy(false)}
 }
 return <section className="space-y-3 rounded-2xl border bg-card p-5" aria-label={t.title}>
  <h2 className="text-lg font-bold">{t.title}</h2>
  <p className="text-sm text-muted-foreground">{t.intro}</p>
  {!drafts.length&&!file&&!unconfirmed?<p role="status" className="text-sm">{t.empty}</p>:<>
   <label className="grid gap-1 text-sm">{t.document}
    <select value={listedDraft||unconfirmed?documentId:""} disabled={busy||unconfirmed} onChange={event=>{
     const chosen=drafts.find(draft=>draft.id===event.currentTarget.value)
     setDraft(chosen??{id:"",label:""});setRequestId(csv?crypto.randomUUID():"");setMessage("")
    }} className="rounded-lg border bg-background p-2">
     <option value="">{t.choose}</option>
     {drafts.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}
     {pendingDraft&&<option value={pendingDraft.id}>{pendingDraft.label}</option>}
    </select>
   </label>
   {missingDraft&&<p role="status" data-no-translate className="text-sm">{missingDraftCopy[locale]}</p>}
   {!drafts.length&&!unconfirmed&&!missingDraft&&<p role="status" className="text-sm">{t.empty}</p>}
   <label className="grid gap-1 text-sm">{t.file}
    <input ref={inputRef} type="file" accept=".csv,text/csv" disabled={busy||unconfirmed} onChange={selectedFile} className="max-w-full rounded-lg border p-2"/>
   </label>
   <a className="inline-flex text-sm text-violet-400 underline" href={"data:text/csv;charset=utf-8,"+encodeURIComponent(template)} download="invoice-lines-example.csv">{t.template}</a>
   {reading&&<p role="status" className="text-sm">{t.loading}</p>}
   {preview&&<div className="space-y-2 rounded-lg border p-3 text-sm" role="status">
    {preview.errors.length?<p role="alert">{t.invalid} ({preview.errors.slice(0,15).map(e=>e.line).join(", ")})</p>:<>
     <p className="font-semibold">{t.preview}: {t.count} {preview.rows.length} · {t.net}: {money(preview.netCents)} · {t.tax}: {money(preview.taxCents)}</p>
     <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-xs"><thead><tr><th className="p-2">{t.description}</th><th className="p-2">{t.quantity}</th><th className="p-2">{t.price}</th><th className="p-2">{t.vat}</th></tr></thead>
      <tbody>{preview.rows.slice(0,5).map((row,i)=><tr key={i} className="border-t"><td className="p-2">{row.description}</td><td className="p-2">{row.quantity}</td><td className="p-2">{row.unitPrice}</td><td className="p-2">{row.vatRate}</td></tr>)}</tbody></table></div>
    </>}
   </div>}
   <button type="button" disabled={!listedDraft||!file||!preview?.rows.length||Boolean(preview.errors.length)||busy||reading||unconfirmed} onClick={()=>void submit()} className="rounded-lg bg-violet-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy?t.busy:t.submit}</button>
  </>}
  {unconfirmed&&<div data-no-translate className="space-y-2 rounded-lg border p-3 text-sm">
   <p role="alert">{safe.unknown}</p>
   <div className="flex flex-wrap gap-2">
    <button type="button" disabled={busy} onClick={()=>void submit(true)} className="rounded-lg border px-3 py-2">{safe.retry}</button>
    <button type="button" disabled={busy} onClick={()=>{if(window.confirm(safe.confirm)){setUnconfirmed(false);setMessage("");clearFile()}}} className="rounded-lg border px-3 py-2">{safe.abandon}</button>
   </div>
  </div>}
  {message&&<p role="status" className="text-sm">{message}</p>}
  <p className="text-xs text-muted-foreground">{t.note}</p>
 </section>
}
