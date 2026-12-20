'use client'

import { useEffect, useRef, useState } from 'react'
import { showSaveSuccess } from '@/lib/client-save-success'
import { fieldHelp } from '@/lib/ui-field-help'
import { humanizeAppError } from '@/lib/client-error-message'
import { withRequestDeadline } from '@/lib/request-deadline'
import type { SupportedUiLocale } from '@/lib/locale-preferences'

type Table = {name: string; primaryKey: string[]; columns: {name: string; type: string; required: boolean; generated: boolean}[]}
type CatalogTable=Omit<Table,'columns'>&{columns:Table['columns']|null}
type Row = Record<string, unknown>

const copy={
 nl:['Tabellen laden…','Kan de lijst met tabellen niet laden.','Geen tabellen beschikbaar.','Gegevens laden…','Kan de gekozen tabel niet laden.','Opnieuw proberen'],
 fr:['Chargement des tables…','Impossible de charger la liste des tables.','Aucune table disponible.','Chargement des données…','Impossible de charger la table sélectionnée.','Réessayer'],
 en:['Loading tables…','Could not load the table list.','No tables available.','Loading data…','Could not load the selected table.','Try again'],
 de:['Tabellen werden geladen…','Die Tabellenliste konnte nicht geladen werden.','Keine Tabellen verfügbar.','Daten werden geladen…','Die gewählte Tabelle konnte nicht geladen werden.','Erneut versuchen'],
} as const
const unconfirmed={
 nl:'Wijziging niet bevestigd. Vernieuw de tabel, controleer het resultaat en open het record opnieuw.',
 fr:'Modification non confirmée. Actualise la table, vérifie le résultat et rouvre la fiche.',
 en:'Change not confirmed. Refresh the table, check the result, and reopen the record.',
 de:'Änderung nicht bestätigt. Aktualisiere die Tabelle, prüfe das Ergebnis und öffne den Datensatz erneut.',
} as const
const staleRecord={
 nl:'Dit record is ondertussen gewijzigd. Vernieuw de tabel en open het record opnieuw voordat je opslaat.',
 fr:'Cet enregistrement a été modifié entre-temps. Actualise la table et rouvre la fiche avant d’enregistrer.',
 en:'This record changed in the meantime. Refresh the table and reopen the record before saving.',
 de:'Dieser Datensatz wurde inzwischen geändert. Aktualisiere die Tabelle und öffne den Datensatz erneut, bevor du speicherst.',
} as const
const rowObject=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value)
function tableShape(value:unknown):value is CatalogTable{
  return rowObject(value)&&typeof value.name==='string'&&value.name.trim()!==''&&
    Array.isArray(value.primaryKey)&&value.primaryKey.every(key=>typeof key==='string')&&
    (value.columns===null||Array.isArray(value.columns)&&value.columns.every(column=>rowObject(column)&&typeof column.name==='string'&&
      typeof column.type==='string'&&typeof column.required==='boolean'&&typeof column.generated==='boolean'))
}
async function readData<T>(path:string,valid:(value:unknown)=>value is T,parent:AbortSignal){
  return withRequestDeadline(6500,async signal=>{
    const response=await fetch(path,{cache:'no-store',signal})
    if(!response.ok)throw Error('God Mode data unavailable')
    const payload:unknown=await response.json()
    if(!rowObject(payload)||!Array.isArray(payload.data)||!payload.data.every(valid))throw Error('Invalid God Mode data response')
    return payload.data
  },parent)
}

export function GodDataEditor({locale}:{locale:SupportedUiLocale}) {
  const [loadingTables,tableError,emptyTables,loadingRows,rowsError,retry]=copy[locale]
  const [tables,setTables] = useState<Table[]>([])
  const [table,setTable] = useState('')
  const [rows,setRows] = useState<Row[]>([])
  const [offset,setOffset] = useState(0)
  const [original,setOriginal] = useState<Row | null>(null)
  const [editing,setEditing] = useState(false)
  const [value,setValue] = useState('{}')
  const [busy,setBusy] = useState(false)
  const [writeReview,setWriteReview]=useState<'conflict'|'unknown'|null>(null)
  const [needsReadAfterWrite,setNeedsReadAfterWrite]=useState(false)
  const [message,setMessage] = useState('')
  const [confirmDelete,setConfirmDelete] = useState(false)
  const [catalogState,setCatalogState]=useState<'loading'|'ready'|'failed'>('loading')
  const [catalogAttempt,setCatalogAttempt]=useState(0)
  const [rowTarget,setRowTarget]=useState<{name:string;page:number}|null>(null)
  const [reading,setReading]=useState(false)
  const rowRequest=useRef<AbortController|null>(null)
  const saveInFlight=useRef(false)
  const definition = tables.find(t=>t.name===table)

  async function load(name:string,page=0) {
    if(rowRequest.current||(needsReadAfterWrite&&(name!==table||page!==offset)))return
    const controller=new AbortController()
    rowRequest.current=controller
    setReading(true);setMessage('');setRowTarget(null)
    try{
      const data=await readData(`/api/god/data?table=${encodeURIComponent(name)}&offset=${page}`,rowObject,controller.signal)
      if(!controller.signal.aborted){
        if(name!==table||page!==offset)setEditing(false)
        setRows(data);setTable(name);setOffset(page);setNeedsReadAfterWrite(false)
      }
    }catch{if(!controller.signal.aborted)setRowTarget({name,page})}
    finally{
      rowRequest.current=null
      if(!controller.signal.aborted)setReading(false)
    }
  }

  useEffect(()=>{
    const controller=new AbortController()
    void readData('/api/god/data',tableShape,controller.signal).then(data=>{
      if(!controller.signal.aborted){setTables(data.map(value=>({...value,columns:value.columns??[]})));setCatalogState('ready')}
    }).catch(()=>{if(!controller.signal.aborted)setCatalogState('failed')})
    return()=>controller.abort()
  },[catalogAttempt])
  useEffect(()=>()=>{rowRequest.current?.abort()},[])

  function edit(row: Row | null) {
    if(needsReadAfterWrite||rowTarget)return
    setOriginal(row);setWriteReview(null);setConfirmDelete(false);setEditing(true)
    const values={...row}
    for(const col of definition?.columns || [])if(col.generated)delete values[col.name]
    setValue(JSON.stringify(values,null,2))
  }

  async function save(remove = false) {
    if(!definition||saveInFlight.current||Boolean(writeReview)||needsReadAfterWrite||rowRequest.current||rowTarget)return
    saveInFlight.current=true;setBusy(true);setMessage('')
    let sent=false
    try {
      const values = remove ? {} : JSON.parse(value)
      const key = Object.fromEntries(definition.primaryKey.map(name=>[name,original?.[name]]))
      const body=JSON.stringify({table,operation:remove?'delete':original?'update':'insert',key:original?key:{},before:original,values})
      sent=true
      const {response,data}=await withRequestDeadline(10500,async signal=>{
        const response=await fetch('/api/god/data',{method:'POST',headers:{'Content-Type':'application/json'},body,signal})
        return {response,data:await response.json() as unknown}
      })
      if(response.status===409){
        setWriteReview('conflict');setNeedsReadAfterWrite(true);setConfirmDelete(false)
        return
      }
      if(!response.ok&&[400,401,403,413].includes(response.status)){
        sent=false
        throw new Error(humanizeAppError(rowObject(data)?data.error:null,locale))
      }
      if(!response.ok||!rowObject(data)||data.ok!==true||(remove?data.row!==null:!rowObject(data.row)||!Object.keys(data.row).length))throw Error()
      sent=false
      setEditing(false)
      await load(table,offset)
      setMessage(remove?'Record verwijderd en gelogd.':'Record opgeslagen en gelogd.')
      if(!remove)showSaveSuccess()
    }catch(error){
      if(sent){setWriteReview('unknown');setNeedsReadAfterWrite(true);setConfirmDelete(false)}
      else setMessage(humanizeAppError(error,locale))
    }
    finally{saveInFlight.current=false;setBusy(false)}
  }

  return <section data-god-data-editor className="space-y-4">
    <div><h2 className="text-xl font-black">Alle applicatiegegevens</h2><p className="text-sm text-muted-foreground">Bekijk en bewerk de tabellen van de app. Wijzigingen werken direct; bestaande databaseregels blijven fouten en ongeldige koppelingen tegenhouden.</p></div>
    <div className="flex flex-wrap gap-2"><select aria-label="Databasetabel" value={table} disabled={busy||reading||needsReadAfterWrite||catalogState!=='ready'||!tables.length} onChange={e=>void load(e.target.value)} className="min-w-0 rounded-xl border bg-background p-3"><option value="" disabled>Kies een tabel</option>{tables.map(t=><option key={t.name} value={t.name}>{t.name}</option>)}</select><button disabled={!table||busy||reading||needsReadAfterWrite||Boolean(rowTarget)} onClick={()=>edit(null)} className="rounded-xl border px-4 py-2 font-bold">Record toevoegen</button><button disabled={!table||busy||reading} onClick={()=>void load(table,offset)} className="rounded-xl border px-4 py-2">Vernieuwen</button></div>
    {catalogState==='loading'&&<p role="status">{loadingTables}</p>}
    {catalogState==='ready'&&!tables.length&&<p role="status">{emptyTables}</p>}
    {catalogState==='failed'&&<div role="alert">{tableError}{' '}
      <button type="button" className="underline" onClick={()=>{setCatalogState('loading');setCatalogAttempt(n=>n+1)}}>{retry}</button>
    </div>}
    {reading&&<p role="status" data-god-data-reading>{loadingRows}</p>}
    {rowTarget&&<div role="alert">{rowsError}{' '}
      <button type="button" className="underline" disabled={busy||reading} onClick={()=>void load(rowTarget.name,rowTarget.page)}>{retry}</button>
    </div>}
    {definition&&<details className="rounded-xl border p-3"><summary>Velden en uitleg</summary><div className="mt-3 grid gap-2">{definition.columns.map(column=>{const help=fieldHelp(column.name);return <div key={column.name} className="rounded-lg border p-3"><div className="flex flex-wrap items-center gap-2"><b>{help.label}</b><code className="text-xs text-muted-foreground">{column.name}</code></div><p className="mt-1 text-sm text-muted-foreground">{help.description}</p><p className="mt-1 text-xs text-muted-foreground">Type: {column.type}{column.required?' · verplicht':''}{column.generated?' · automatisch ingevuld':''}</p></div>})}</div></details>}
    <div className="max-h-[45vh] overflow-auto rounded-xl border"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">Actie</th>{definition?.columns.map(column=>{const help=fieldHelp(column.name);return <th key={column.name} className="min-w-40 p-2" title={help.description}><span className="block font-bold">{help.label}</span><code className="block text-[10px] font-normal text-muted-foreground">{column.name}</code></th>})}</tr></thead><tbody>{rows.map((row,index)=><tr key={index} className="border-t"><td className="p-2"><button disabled={!definition?.primaryKey.length||busy||reading||needsReadAfterWrite||Boolean(rowTarget)} onClick={()=>edit(row)} className="rounded border p-2">Bewerken</button></td>{definition?.columns.map(c=><td key={c.name} className="max-w-64 truncate p-2" title={JSON.stringify(row[c.name])}>{typeof row[c.name]==='object'?JSON.stringify(row[c.name]):String(row[c.name]??'')}</td>)}</tr>)}</tbody></table></div>
    {table&&<div className="flex items-center gap-3"><button disabled={offset===0||busy||reading||needsReadAfterWrite} onClick={()=>void load(table,Math.max(0,offset-50))} className="rounded border p-2">Vorige</button><span className="text-sm">{rows.length?`${offset+1}–${offset+rows.length}`:'0'}</span><button disabled={rows.length<50||busy||reading||needsReadAfterWrite} onClick={()=>void load(table,offset+50)} className="rounded border p-2">Volgende</button></div>}
    {editing&&<div className="space-y-3 rounded-xl border border-violet-500/50 p-4"><h3 className="font-bold">{original?'Record bewerken':'Nieuw record'} · {table}</h3><p className="text-xs text-muted-foreground">JSON: gebruik aanhalingstekens voor tekst, true/false voor schakelaars en null voor lege waarden. Laat velden weg om hun standaardwaarde te gebruiken.</p><textarea aria-label="Record JSON" value={value} onChange={e=>setValue(e.target.value)} rows={16} spellCheck={false} className="w-full rounded-xl border bg-background p-3 font-mono text-sm"/><div className="flex flex-wrap gap-2"><button disabled={busy||reading||Boolean(writeReview)||Boolean(rowTarget)} onClick={()=>void save()} className="rounded-xl bg-violet-600 px-4 py-2 font-bold text-white">Direct opslaan</button><button disabled={busy||reading} onClick={()=>setEditing(false)} className="rounded-xl border px-4 py-2">Sluiten</button>{original&&<button disabled={busy||reading||Boolean(writeReview)||Boolean(rowTarget)} onClick={()=>setConfirmDelete(true)} className="rounded-xl border border-red-500 px-4 py-2 text-red-500">Verwijderen</button>}</div>{confirmDelete&&<div role="alert" className="rounded-xl border border-red-500 p-3"><p>Dit verwijdert het record. Gekoppelde records kunnen door databaseregels ook worden verwijderd.</p><button disabled={busy||reading||Boolean(writeReview)||Boolean(rowTarget)} onClick={()=>void save(true)} className="mt-2 rounded bg-red-600 p-2 font-bold text-white">Record definitief verwijderen</button></div>}</div>}
    {writeReview&&(needsReadAfterWrite||editing)&&<p role="alert" data-no-translate>{writeReview==='conflict'?staleRecord[locale]:unconfirmed[locale]}</p>}
    {message&&<p role="status" className="rounded-xl border p-3">{message}</p>}
  </section>
}
