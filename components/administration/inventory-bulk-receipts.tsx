import {randomUUID} from 'node:crypto'
import type {SupabaseClient} from '@supabase/supabase-js'
import {administrationAccess} from '@/lib/administration/access'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import {confirmedRecentPurchaseInvoices,proposeExactInventoryReceipts,recentPurchaseInvoiceLimit} from '@/lib/administration/inventory-receipt-matching'
import {countInventoryReceiptUnits} from '@/lib/administration/inventory-receipt-remaining'
import {InventoryBulkReceiptForm} from '@/components/administration/inventory-bulk-receipt-form'
import {withRequestDeadline} from '@/lib/request-deadline'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:{older:'Alleen de 100 recentste facturen zijn gecontroleerd. Oudere facturen zijn niet meegenomen.',heading:'Bulkontvangst van aankoopfacturen',intro:'Stel voor om meerdere goedgekeurde aankoopregels met identieke materiaalnamen in één transactie te ontvangen. Alleen Admin kan bevestigen.',none:'Geen veilige, exacte materiaalovereenkomsten. Gebruik de individuele ontvangst onderaan.',unavailable:'Ontvangsthistoriek of inventaris is niet volledig beschikbaar. Bulkverwerking is uitgeschakeld.',limit:'Er zijn meer dan 50 voorstellen. De eerste 50 kunnen apart worden ontvangen.',from:'Factuur',count:'Voorgestelde regels',retry:'Opnieuw proberen'},
 fr:{older:'Seules les 100 factures les plus récentes ont été vérifiées. Les factures plus anciennes ne sont pas incluses.',heading:'Réception groupée des achats',intro:'Proposez la réception de plusieurs lignes approuvées dont les noms correspondent exactement aux articles. Seul Admin peut confirmer.',none:'Aucune correspondance exacte. Utilisez la réception individuelle ci-dessous.',unavailable:'Les données de réception ou d’inventaire sont incomplètes. Le traitement groupé est désactivé.',limit:'Plus de 50 propositions. Les 50 premières peuvent être reçues séparément.',from:'Facture',count:'Lignes proposées',retry:'Réessayer'},
 en:{older:'Only the 100 most recent invoices were checked. Older invoices are not included.',heading:'Bulk purchase invoice receipt',intro:'Propose receiving multiple approved purchase lines with exactly matching inventory item names in one transaction. Admin approval is required.',none:'No safe, exact matches found. Use the individual receipt below.',unavailable:'Receipt history or inventory data is incomplete. Bulk processing has been disabled.',limit:'More than 50 suggestions; the first 50 can be received in a separate batch.',from:'Invoice',count:'Suggested lines',retry:'Try again'},
 de:{older:'Es wurden nur die 100 neuesten Rechnungen geprüft. Ältere Rechnungen sind nicht enthalten.',heading:'Sammelwareneingang aus Rechnungen',intro:'Mehrere genehmigte Rechnungspositionen mit exakt passenden Materialnamen in einer Transaktion übernehmen. Nur Admin kann bestätigen.',none:'Keine eindeutigen Übereinstimmungen. Einzelbuchungen unten verwenden.',unavailable:'Wareneingänge oder Inventardaten sind unvollständig. Sammelbuchung ist deaktiviert.',limit:'Mehr als 50 Vorschläge. Die ersten 50 können separat gebucht werden.',from:'Rechnung',count:'Vorgeschlagene Positionen',retry:'Erneut versuchen'},
} as const

export default async function InventoryBulkReceipts({locale}:{locale:SupportedUiLocale}){
 const access=await administrationAccess()
 if(!access.ok||(!access.user.realIsAdmin&&!access.user.isOwner))return null
 const t=copy[locale]
 const db=access.db as unknown as SupabaseClient
 const suggested=await withRequestDeadline(8000,async signal=>{
  const invoices=await db.from('admin_financial_documents')
   .select('id,document_number,event_id',{count:'exact'})
   .eq('kind','purchase_invoice').in('status',['approved','issued','paid'])
   .not('event_id','is',null).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(recentPurchaseInvoiceLimit).retry(false).abortSignal(signal)
  const confirmed=confirmedRecentPurchaseInvoices(invoices)
  if(signal.aborted||!confirmed)return null
  const ids=confirmed.rows.map(row=>row.id)
  if(!ids.length)return undefined
  const eventIds=[...new Set(confirmed.rows.map(row=>row.event_id))]
  const [lines,items]=await Promise.all([
   readCompleteRowPages((from,to)=>db.from('admin_financial_lines')
    .select('id,document_id,description,quantity',{count:'exact'}).in('document_id',ids)
    .order('document_id').order('id').range(from,to).retry(false).abortSignal(signal),row=>row?.id,'bulk_inventory_lines_unavailable',signal),
   readCompleteRowPages((from,to)=>db.from('inventory_items').select('id,event_id,name',{count:'exact'})
    .in('event_id',eventIds).eq('is_active',true).order('id').range(from,to).retry(false).abortSignal(signal), row=>row?.id,'inventory_catalogue_unavailable',signal),
  ])
  if(signal.aborted||lines.some(row=>!ids.includes(row.document_id)||typeof row.description!=='string')||
   !items.every(row=>eventIds.includes(row.event_id)&&typeof row.name==='string'))return null
  const lineIds=lines.map(row=>row.id)
  const ledger: {request_id:string;line_id:string;quantity:unknown}[]=[]
  const receiptIds=new Set<string>()
  // PostgREST caps individual pages and a large list of UUIDs can exceed URL limits.
  for(let offset=0;offset<lineIds.length;offset+=100){
   const chunk=lineIds.slice(offset,offset+100)
   const rows=await readCompleteRowPages((from,to)=>db.from('admin_inventory_receipts')
    .select('request_id,line_id,quantity',{count:'exact'}).in('line_id',chunk)
    .order('line_id').order('request_id').range(from,to).retry(false).abortSignal(signal),row=>row?.request_id,'bulk_inventory_history_unavailable',signal)
   for(const row of rows){
    if(!chunk.includes(row.line_id)||receiptIds.has(row.request_id))return null
    receiptIds.add(row.request_id)
    ledger.push(row)
   }
  }
  if(signal.aborted||!countInventoryReceiptUnits(ledger,lineIds))return null
  const completeReceipts=ledger.map(row=>({line_id:row.line_id,quantity:Number(row.quantity)}))
  const groups=confirmed.rows.flatMap(invoice=>{
   const proposals=proposeExactInventoryReceipts(
    {id:invoice.id,event_id:invoice.event_id},
    lines.filter(row=>row.document_id===invoice.id)
     .map(row=>({...row,quantity:Number(row.quantity)})),
    items.filter(row=>row.event_id===invoice.event_id),
    completeReceipts,
   )
   return proposals.length?[{invoice,proposals}]:[]
  })
  return {groups,hasOlder:confirmed.hasOlder}
 }).catch(()=>null)
 if(suggested===undefined)return null
 return <section id="inventory-bulk-receipts" className="space-y-4 rounded-2xl border border-violet-500/40 p-5">
  <div><h2 className="text-lg font-semibold">{t.heading}</h2>
   <p className="mt-1 text-sm text-muted-foreground">{t.intro}</p></div>
  {!suggested?<div><p role="alert" className="text-sm">{t.unavailable}</p><a href="" className="text-sm underline">{t.retry}</a></div>:
   suggested.groups.map(({invoice,proposals})=>{
    return <details key={invoice.id} className="rounded-xl border p-4">
     <summary className="cursor-pointer font-semibold">
      {t.from}: {invoice.document_number??invoice.id.slice(0,8)}
      {' · '}{t.count}: {proposals.length}
     </summary>
     <div className="mt-3 space-y-2">
      {proposals.length>50&&<p role="status" className="text-xs text-amber-500">{t.limit}</p>}
      <InventoryBulkReceiptForm request={randomUUID()} document={invoice.id}
       proposals={proposals.slice(0,50)} locale={locale}/>
     </div>
    </details>
   })}
  {suggested?.hasOlder&&<p role="status" className="text-sm">{t.older}</p>}
  {suggested?.groups.length===0&&<p className="text-sm text-muted-foreground">{t.none}</p>}
 </section>
}
