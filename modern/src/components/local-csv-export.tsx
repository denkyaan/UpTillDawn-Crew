import {useRef,useState} from "react"
import {useLocale} from "../lib/use-locale"
import type {CsvCell} from "../lib/export-csv"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"

const copy={
 nl:{button:"CSV exporteren",pending:"CSV voorbereiden…",failure:"De CSV kon niet worden geëxporteerd. Probeer opnieuw.",
  shifts:["Functie","Start","Einde","Status"],documents:["Nummer","Type","Datum","Vervaldag","Valuta","Bruto","Status","Peppol"],inventory:["Naam","Categorie","Beschikbaar","Totaal","Vermist","Defect"]},
 en:{button:"Export CSV",pending:"Preparing CSV…",failure:"Could not export the CSV. Try again.",
  shifts:["Role","Start","End","Status"],documents:["Number","Type","Date","Due date","Currency","Gross","Status","Peppol"],inventory:["Name","Category","Available","Total","Missing","Damaged"]},
 fr:{button:"Exporter en CSV",pending:"Préparation du CSV…",failure:"Impossible d’exporter le fichier CSV. Réessayez.",
  shifts:["Fonction","Début","Fin","Statut"],documents:["Numéro","Type","Date","Échéance","Devise","Brut","Statut","Peppol"],inventory:["Nom","Catégorie","Disponible","Total","Manquant","Endommagé"]},
 de:{button:"CSV exportieren",pending:"CSV wird vorbereitet…",failure:"Die CSV-Datei konnte nicht exportiert werden. Versuche es erneut.",
  shifts:["Funktion","Beginn","Ende","Status"],documents:["Nummer","Typ","Datum","Fälligkeit","Währung","Brutto","Status","Peppol"],inventory:["Name","Kategorie","Verfügbar","Gesamt","Vermisst","Beschädigt"]},
} as const
const files={shifts:"mijn-diensten.csv",documents:"administratie-documenten.csv",inventory:"werkplek-inventaris.csv"} as const

export function LocalCsvExport({kind,rows}:{kind:keyof typeof files;rows:readonly (readonly CsvCell[])[]|null}){
 const {locale}=useLocale(),t=copy[locale]
 const inFlight=useRef(false)
 const [pending,setPending]=useState(false)
 const [failed,setFailed]=useState(false)
 async function save(){
  if(inFlight.current||!rows?.length)return
  inFlight.current=true
  setFailed(false);setPending(true)
  try{
   const {downloadCsv}=await withRequestDeadline(5000,()=>import("../lib/export-csv"))
   downloadCsv(files[kind],t[kind],rows)
  }catch{setFailed(true)}
  finally{inFlight.current=false;setPending(false)}
 }
 return <div><button type="button" disabled={pending||!rows?.length} onClick={save}>{pending?t.pending:t.button}</button>
  {failed&&<p role="alert" className="error">{t.failure}</p>}</div>
}
