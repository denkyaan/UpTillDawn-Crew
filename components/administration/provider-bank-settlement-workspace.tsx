"use client"
import {useEffect,useMemo,useRef,useState} from 'react'
import {withRequestDeadline} from '@/lib/request-deadline'
import {confirmsProviderSettlement,parseEuroFee,previewProviderSettlement,reviewProviderSettlement,type SettlementBankCredit,type SettlementReviewScope,type SettlementTransaction} from '@/lib/administration/provider-bank-settlement'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
type Settlement={id:string;bank_statement_id?:string;provider:string;event_id:string;payout_cents:number|string;approved_at:string}
type Data={bankStatements:SettlementBankCredit[];transactions:SettlementTransaction[];settlements:Settlement[];canApprove:boolean}
const copy={
 nl:{title:'Provideruitbetalingen koppelen aan bank',intro:'Controleer geïmporteerde Eventix- of SumUp-transacties tegen een echte bankbijschrijving. Voer ingehouden kosten afzonderlijk in. Deze koppeling boekt geen omzet of factuurbetaling en voert geen overschrijving uit.',load:'Vernieuwen',loading:'Bank- en providerregels laden…',error:'Register onvolledig of niet beschikbaar.',bank:'Bankbijschrijving',group:'Provider en evenement',rows:'Transacties kiezen',fee:'Ingehouden kosten (EUR)',note:'Controleverklaring (minimaal 10 tekens)',net:'Provider netto vóór kosten',payout:'Verwachte uitbetaling',actual:'Bankbedrag',mismatch:'Bedragen komen niet overeen.',approve:'Definitief koppelen (Admin)',busy:'Opslaan…',confirm:'Heb je deze uitbetaling, providerregels en kosten onafhankelijk gecontroleerd? Deze koppeling is definitief.',saved:'Uitbetaling geregistreerd zonder dubbel boeken.',failed:'Koppeling geweigerd. Controleer bedragen en reeds gekoppelde regels.',admin:'Alleen Admin kan definitief koppelen.',empty:'Geen beschikbare bank- of providerregels.',history:'Koppelingshistoriek',none:'Geen koppelingen.',limit:'Maximaal 500 transacties per koppeling.'},
 fr:{title:'Rapprocher les virements fournisseurs',intro:'Comparez les transactions Eventix ou SumUp importées avec un crédit bancaire réel, frais inclus. Aucun chiffre d’affaires ni paiement de facture n’est créé et aucun virement n’est exécuté.',load:'Actualiser',loading:'Chargement des données…',error:'Registre incomplet ou indisponible.',bank:'Crédit bancaire',group:'Fournisseur et événement',rows:'Sélectionner les transactions',fee:'Frais retenus (EUR)',note:'Justification (10 caractères minimum)',net:'Net fournisseur avant frais',payout:'Virement attendu',actual:'Crédit bancaire',mismatch:'Montants différents.',approve:'Rapprochement définitif (Admin)',busy:'Enregistrement…',confirm:'Avez-vous contrôlé le virement, les transactions et les frais ? Ce rapprochement est définitif.',saved:'Rapprochement enregistré sans double comptabilisation.',failed:'Rapprochement refusé. Vérifiez montants et doublons.',admin:'Seul Admin peut confirmer.',empty:'Aucune transaction ou crédit disponible.',history:'Historique',none:'Aucun rapprochement.',limit:'500 transactions au maximum par rapprochement.'},
 en:{title:'Match provider payouts to bank credits',intro:'Independently check imported Eventix or SumUp transactions against a real bank credit, including provider fees. This match posts no sales or invoice payments and initiates no transfer.',load:'Refresh data',loading:'Loading bank and provider records…',error:'Register incomplete or unavailable.',bank:'Bank credit',group:'Provider and event',rows:'Select transactions',fee:'Withheld fees (EUR)',note:'Review attestation (at least 10 characters)',net:'Provider net before fees',payout:'Expected payout',actual:'Bank credit',mismatch:'Amounts do not balance.',approve:'Approve final match (Admin)',busy:'Recording…',confirm:'Have you independently verified the bank credit, provider transactions and fees? This match is permanent.',saved:'Settlement recorded without duplicate posting.',failed:'Match rejected. Check amounts and already matched rows.',admin:'Only Admin can approve matches.',empty:'No eligible bank or provider records.',history:'Match history',none:'No matches yet.',limit:'Up to 500 transactions per match.'},
 de:{title:'Anbieterauszahlungen mit Bankgutschriften abgleichen',intro:'Importierte Eventix- oder SumUp-Transaktionen mit einer echten Bankgutschrift und Gebühren prüfen. Keine Umsatz- oder Rechnungsbuchung und keine Überweisung.',load:'Aktualisieren',loading:'Bank- und Anbieterdaten laden…',error:'Register unvollständig oder nicht verfügbar.',bank:'Bankgutschrift',group:'Anbieter und Veranstaltung',rows:'Transaktionen wählen',fee:'Einbehaltene Gebühren (EUR)',note:'Prüfvermerk (mindestens 10 Zeichen)',net:'Anbieter-Netto vor Gebühren',payout:'Erwartete Auszahlung',actual:'Bankbetrag',mismatch:'Beträge stimmen nicht überein.',approve:'Endgültig abgleichen (Admin)',busy:'Speichern…',confirm:'Sind Bankgutschrift, Anbietertransaktionen und Gebühren geprüft? Dieser Abgleich bleibt unveränderlich.',saved:'Auszahlung ohne Doppelbuchung abgeglichen.',failed:'Abgleich abgelehnt. Beträge und vorhandene Zuordnungen prüfen.',admin:'Nur Admin kann endgültig freigeben.',empty:'Keine verfügbaren Bank- oder Anbietertransaktionen.',history:'Abgleichhistorie',none:'Noch keine Zuordnungen.',limit:'Maximal 500 Transaktionen pro Abgleich.'}
} as const
const recovery={
 nl:{check:'Koppelingsstatus controleren',unknown:'Opslaan is niet bevestigd. Controleer de koppelingsstatus; er wordt niets opnieuw verstuurd.',matched:'Deze bankbijschrijving is al gekoppeld. Bekijk de historiek.',review:'De bankbijschrijving staat nog open. Controleer de selectie vóór je opnieuw bevestigt.',changed:'De selectie of je rechten zijn gewijzigd. Controleer het actuele register.'},
 fr:{check:'Vérifier le rapprochement',unknown:'Enregistrement non confirmé. Vérifiez le statut ; aucune relance automatique.',matched:'Ce crédit bancaire est déjà rapproché. Consultez l’historique.',review:'Le crédit est encore disponible. Revérifiez la sélection avant de confirmer à nouveau.',changed:'La sélection ou vos droits ont changé. Vérifiez le registre à jour.'},
 en:{check:'Check match status',unknown:'Saving was not confirmed. Check the match status; nothing will be sent again automatically.',matched:'This bank credit is already matched. Check the history.',review:'The bank credit is still available. Review the selection before confirming again.',changed:'The selection or your permissions have changed. Check the current register.'},
 de:{check:'Abgleichstatus prüfen',unknown:'Speichern nicht bestätigt. Prüfe den Abgleichstatus; nichts wird automatisch erneut gesendet.',matched:'Diese Bankgutschrift ist bereits abgeglichen. Prüfe den Verlauf.',review:'Die Bankgutschrift ist noch verfügbar. Prüfe die Auswahl vor einer erneuten Freigabe.',changed:'Die Auswahl oder deine Berechtigung hat sich geändert. Prüfe das aktuelle Register.'},
} as const
type Notice='saved'|'failed'|'unknown'|'matched'|'review'|'changed'
const paging={
 nl:['Vorige','Volgende','Pagina','Getoonde pagina kiezen'],
 fr:['Précédente','Suivante','Page','Sélectionner la page affichée'],
 en:['Previous','Next','Page','Select the displayed page'],
 de:['Zurück','Weiter','Seite','Sichtbare Seite wählen'],
} as const
const pageSize=100,maxSelection=500
const intl={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
export default function ProviderBankSettlementWorkspace({locale}:{locale:SupportedUiLocale}){
 const t=copy[locale],r=recovery[locale]
 const submitting=useRef(false),checking=useRef(true),pending=useRef<SettlementReviewScope|null>(null)
 const [data,setData]=useState<Data|null>(null)
 const [loading,setLoading]=useState(true)
 const [readRevision,setReadRevision]=useState(0)
 const [error,setError]=useState(false)
 const [busy,setBusy]=useState(false)
 const [bankId,setBankId]=useState('')
 const [group,setGroup]=useState('')
 const [page,setPage]=useState(1)
 const [selectedIds,setSelectedIds]=useState<string[]>([])
 const [fee,setFee]=useState('0')
 const [note,setNote]=useState('')
 const [feedback,setFeedback]=useState<Notice|null>(null)
 const locked=busy||loading||feedback==='unknown'
 function refresh(){
  checking.current=true;setLoading(true);setError(false)
  setReadRevision(revision=>revision+1)
 }
 useEffect(()=>{
  const controller=new AbortController()
  void withRequestDeadline(8_500,async signal=>{
   const response=await fetch('/api/administration/provider-settlements',{cache:'no-store',signal})
   if(!response.ok)throw Error('Unavailable')
   const next:Data=await response.json()
   if(!Array.isArray(next.bankStatements)||!Array.isArray(next.transactions)||!Array.isArray(next.settlements)||typeof next.canApprove!=='boolean')throw Error('Invalid response')
   return next
  },controller.signal).then(next=>{
   if(controller.signal.aborted)return
   const scope=pending.current
   const result=scope?reviewProviderSettlement(scope,next):null
   setData(next)
   if(result!=='review'){
    setSelectedIds([]);setBankId('');setGroup('');setPage(1)
    if(result){setNote('');setFee('0')}
   }else setPage(1)
   if(result){pending.current=null;setFeedback(result)}
   checking.current=false;setLoading(false)
  }).catch(()=>{
   if(controller.signal.aborted)return
   checking.current=false;setData(null);setError(true);setLoading(false)
  })
  return()=>controller.abort()
 },[readRevision])
 const groups=useMemo(()=>[...new Set((data?.transactions??[]).map(row=>row.provider+'|'+row.event_id))].sort(),[data])
 const available=useMemo(()=>data?.transactions.filter(row=>row.provider+'|'+row.event_id===group)??[],[data,group])
 const selectedSet=useMemo(()=>new Set(selectedIds),[selectedIds])
 const selected=useMemo(()=>available.filter(row=>selectedSet.has(row.id)),[available,selectedSet])
 const pages=Math.max(1,Math.ceil(available.length/pageSize))
 const visible=available.slice((page-1)*pageSize,page*pageSize)
 const visibleIds=visible.map(row=>row.id)
 const allVisible=visibleIds.length>0&&visibleIds.every(id=>selectedSet.has(id))
 const [previousPage,nextPage,pageLabel,selectPage]=paging[locale]
 const feeCents=parseEuroFee(fee)
 const preview=feeCents===null?null:previewProviderSettlement(selected,feeCents)
 const bank=data?.bankStatements.find(row=>row.id===bankId)
 const valid=!!preview&&!!bank&&preview.payoutCents===bank.amount_cents&&note.trim().length>=10&&note.trim().length<=500
 const money=(cents:number)=>new Intl.NumberFormat(intl[locale],{style:'currency',currency:'EUR'}).format(cents/100)
 async function save(){
  if(!data?.canApprove||!valid||!preview||!bank||locked||checking.current||submitting.current||pending.current)return
  if(!window.confirm(t.confirm))return
  submitting.current=true;setBusy(true);setFeedback(null)
  const uncertain=()=>{pending.current={bank,transactions:selected};setFeedback('unknown')}
  try{
   const result=await withRequestDeadline(20_000,async signal=>{
    const response=await fetch('/api/administration/provider-settlements',{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({statementId:bank.id,transactionIds:selectedIds,feeCents,note:note.trim()})})
    if(!response.ok)return response.status===403||response.status===409||response.status===408||response.status>=500?'unknown':'failed'
    const body:unknown=await response.json()
    return body&&typeof body==='object'&&'result' in body&&confirmsProviderSettlement(body.result,preview)?'saved':'unknown'
   })
   if(result==='unknown'){uncertain();return}
   if(result==='failed'){setFeedback(result);return}
   setNote('');setFee('0');setFeedback(result)
   refresh()
  }catch{uncertain()}finally{submitting.current=false;setBusy(false)}
 }
 return <section className="space-y-4 rounded-2xl border bg-card p-5" aria-label={t.title}>
  <h2 className="text-lg font-semibold">{t.title}</h2><p className="text-sm text-muted-foreground">{t.intro}</p>
  <button type="button" className="rounded border px-3 py-2 text-sm" disabled={loading||busy} onClick={()=>{if(!checking.current&&!submitting.current)refresh()}}>{feedback==='unknown'?r.check:t.load}</button>
  {loading&&<p role="status">{t.loading}</p>}
  {error&&<p role="alert" className="text-sm text-destructive">{t.error}</p>}
  {feedback&&<p role="status" className="text-sm">{feedback==='saved'||feedback==='failed'?t[feedback]:r[feedback]}</p>}
  {data&&!error&&<>
   {!data.canApprove&&<p className="text-sm text-muted-foreground">{t.admin}</p>}
   {(!data.bankStatements.length||!groups.length)&&<p className="text-sm text-muted-foreground">{t.empty}</p>}
   {!!data.bankStatements.length&&!!groups.length&&<fieldset disabled={locked} className="min-w-0 space-y-3 rounded-xl border p-4">
    <label className="grid gap-1 text-sm">{t.bank}
     <select value={bankId} onChange={event=>setBankId(event.target.value)} className="rounded-lg border bg-background p-3">
      <option value="">—</option>{data.bankStatements.map(row=><option key={row.id} value={row.id}>{row.booked_on} · {row.transaction_id} · {money(row.amount_cents)}</option>)}
     </select>
    </label>
    <label className="grid gap-1 text-sm">{t.group}
     <select value={group} onChange={event=>{setGroup(event.target.value);setSelectedIds([]);setPage(1)}} className="rounded-lg border bg-background p-3">
      <option value="">—</option>{groups.map(value=><option key={value} value={value}>{value.replace('|',' · ')}</option>)}
     </select>
    </label>
    {group&&<div className="space-y-2">
     <p className="text-sm font-semibold">{t.rows}: {selectedIds.length} / {available.length}</p>
     <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allVisible}
      disabled={!allVisible&&selectedIds.length+visibleIds.filter(id=>!selectedSet.has(id)).length>maxSelection}
      onChange={event=>{const check=event.target.checked;setSelectedIds(ids=>{
       const next=check?[...new Set([...ids,...visibleIds])]:ids.filter(id=>!visibleIds.includes(id))
       return next.length<=maxSelection?next:ids
      })}} />{selectPage}</label>
     {pages>1&&<div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={pageLabel}>
      <button type="button" className="rounded border px-3 py-1" disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))}>{previousPage}</button>
      <span>{page} / {pages}</span>
      <button type="button" className="rounded border px-3 py-1" disabled={page>=pages} onClick={()=>setPage(value=>Math.min(pages,value+1))}>{nextPage}</button>
     </div>}
     <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border p-2">
      {visible.map(row=><label key={row.id} className="flex items-center gap-3 rounded p-2 text-sm hover:bg-muted/50"><input type="checkbox" checked={selectedSet.has(row.id)} disabled={!selectedSet.has(row.id)&&selectedIds.length>=maxSelection} onChange={event=>{const check=event.target.checked;setSelectedIds(ids=>check?ids.length<maxSelection&&!ids.includes(row.id)?[...ids,row.id]:ids:ids.filter(id=>id!==row.id))}}/><span className="min-w-0 flex-1 break-all">{row.transaction_id} ({row.status})</span><span className="tabular-nums">{money(row.status==='refunded'?-row.amount_cents:row.amount_cents)}</span></label>)}
     </div><p className="text-xs text-muted-foreground">{t.limit}</p>
    </div>}
    <label className="grid gap-1 text-sm">{t.fee}<input inputMode="decimal" value={fee} onChange={event=>setFee(event.target.value)} className="rounded-lg border bg-background p-3"/></label>
    <label className="grid gap-1 text-sm">{t.note}<textarea minLength={10} maxLength={500} value={note} onChange={event=>setNote(event.target.value)} className="min-h-20 rounded-lg border bg-background p-3"/></label>
    {preview&&<div className="space-y-1 rounded-lg border p-3 text-sm"><p>{t.net}: {money(preview.providerNetCents)}</p><p>{t.fee}: {money(preview.feeCents)}</p><p>{t.payout}: <strong>{money(preview.payoutCents)}</strong></p>{bank&&<p>{t.actual}: <strong>{money(bank.amount_cents)}</strong></p>}</div>}
    {preview&&bank&&preview.payoutCents!==bank.amount_cents&&<p role="alert" className="text-sm text-amber-600">{t.mismatch}</p>}
    <button type="button" disabled={!data.canApprove||!valid||locked} onClick={()=>void save()} className="rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?t.busy:t.approve}</button>
   </fieldset>}
   <details className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">{t.history}: {data.settlements.length}</summary>
    {!data.settlements.length?<p className="mt-2 text-sm">{t.none}</p>:<ul className="mt-2 space-y-2">{data.settlements.map(item=><li key={item.id} className="rounded-lg border p-2 text-sm">{item.provider} · {item.event_id} · {money(Number(item.payout_cents))} · {item.approved_at.slice(0,10)}</li>)}</ul>}
   </details>
  </>}
 </section>
}
