import {randomUUID} from 'node:crypto'
import type {SupabaseClient} from '@supabase/supabase-js'
import {redirect} from 'next/navigation'
import {revalidatePath} from 'next/cache'
import {administrationAccess} from '@/lib/administration/access'
import {InventoryReceiptFocus} from '@/components/administration/inventory-receipt-focus'
import {withRequestDeadline} from '@/lib/request-deadline'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import {confirmInventoryPurchase} from '@/lib/administration/inventory-purchase-receipt'
import {countInventoryReceiptUnits,inventoryReceiptRemaining} from '@/lib/administration/inventory-receipt-remaining'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={
 nl:{title:'Aankopen ontvangen in de inventaris',intro:'Koppel een goedgekeurde aankoopfactuur aan materiaal van hetzelfde evenement. Alleen Admin kan voorraad bijboeken. De hoeveelheid wordt gecontroleerd en de ontvangst wordt gelogd.',empty:'Geen goedgekeurde aankopen met een evenement gevonden.',item:'Materiaal',quantity:'Ontvangen hoeveelheid',receive:'Ontvangst boeken',error:'Aankoopgegevens konden niet worden geladen.',recent:'Recente goedgekeurde aankopen (max. 100 facturen, 500 regels).',noItems:'Maak eerst materiaal aan voor dit evenement.',complete:'Volledig ontvangen.',fractional:'Geen hele eenheid meer te ontvangen.',historyError:'Ontvangsten konden niet worden gecontroleerd.',retry:'Opnieuw proberen'},
 fr:{title:'Réceptionner les achats dans le stock',intro:'Associez une facture d’achat approuvée au matériel du même événement. Seul l’Admin peut augmenter le stock. La quantité est vérifiée et la réception est journalisée.',empty:'Aucun achat approuvé associé à un événement.',item:'Matériel',quantity:'Quantité reçue',receive:'Enregistrer la réception',error:'Impossible de charger les achats.',recent:'Achats approuvés récents (100 factures, 500 lignes maximum).',noItems:'Créez d’abord le matériel pour cet événement.',complete:'Réception complète.',fractional:'Il ne reste aucune unité entière à réceptionner.',historyError:'Impossible de vérifier les réceptions.',retry:'Réessayer'},
 en:{title:'Receive purchases into inventory',intro:'Link an approved purchase invoice to equipment at the same event. Only Admin can add stock. Quantities are checked and receipts are audited.',empty:'No approved purchases linked to an event.',item:'Equipment',quantity:'Quantity received',receive:'Record receipt',error:'Unable to load purchase records.',recent:'Recent approved purchases (up to 100 invoices and 500 lines).',noItems:'Create equipment for this event first.',complete:'Fully received.',fractional:'No whole unit remains to receive.',historyError:'Unable to verify receipts.',retry:'Try again'},
 de:{title:'Einkäufe in den Bestand übernehmen',intro:'Genehmigte Einkaufsrechnungen mit Material derselben Veranstaltung verknüpfen. Nur Admin kann Bestände erhöhen. Mengen werden geprüft und Eingänge protokolliert.',empty:'Keine genehmigten Einkäufe mit Veranstaltung.',item:'Material',quantity:'Empfangene Menge',receive:'Eingang buchen',error:'Einkäufe konnten nicht geladen werden.',recent:'Aktuelle genehmigte Einkäufe (max. 100 Rechnungen und 500 Positionen).',noItems:'Zuerst Material für diese Veranstaltung erstellen.',complete:'Vollständig erhalten.',fractional:'Keine ganze Einheit mehr offen.',historyError:'Wareneingänge konnten nicht geprüft werden.',retry:'Erneut versuchen'},
} as const
async function receive(form:FormData){
 'use server'
 const access=await administrationAccess()
 if(!access.ok&&access.status===503)throw Error('Administration access temporarily unavailable')
 if(!access.ok||!access.user.realIsAdmin)redirect('/portals')
 const line=String(form.get('line')??''),item=String(form.get('item')??''),request=String(form.get('request')??''),quantity=Number(form.get('quantity'))
 if(![line,item,request].every(s=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s))||!Number.isInteger(quantity)||quantity<1||quantity>100000)throw Error('Invalid receipt')
 await confirmInventoryPurchase(()=>(access.db as unknown as SupabaseClient).rpc('upt_receive_invoice_inventory',{p_request:request,p_line:line,p_item:item,p_quantity:quantity}))
 revalidatePath('/portals/administration/modules/inventory')
 revalidatePath('/admin/management/inventory')
}
export default async function InventoryReceipts({locale}:{locale:SupportedUiLocale}){
 const access=await administrationAccess()
 if(!access.ok)return null
 const t=copy[locale],db=access.db as unknown as SupabaseClient
 // The dossier must remain reachable even if purchase data or its stock catalogue stalls.
 const inputs=await withRequestDeadline(3400,async signal=>{
  const invoices=await db.from('admin_financial_documents').select('id,document_number,event_id').eq('kind','purchase_invoice').in('status',['approved','issued','paid']).not('event_id','is',null).order('created_at',{ascending:false}).limit(100).abortSignal(signal)
  if(invoices.error||!Array.isArray(invoices.data))return null
  const invoiceRows=invoices.data
  const ids=invoiceRows.map(row=>row.id), events=[...new Set(invoiceRows.map(row=>row.event_id))]
  const [lines,items]=ids.length?await Promise.all([
   db.from('admin_financial_lines').select('id,document_id,description,quantity').in('document_id',ids).order('id').limit(500).abortSignal(signal),
   readCompleteRowPages((start,end)=>db.from('inventory_items').select('id,event_id,name',{count:'exact'})
    .in('event_id',events).eq('is_active',true).order('id').range(start,end).abortSignal(signal),row=>row?.id),
  ]):[{data:[],error:null},[]]
  if(lines.error||!Array.isArray(lines.data)||lines.data.some(row=>!ids.includes(row.document_id))||
    !items.every(row=>events.includes(row.event_id)&&typeof row.name==='string'))return null
  return {invoiceRows,lineRows:lines.data,items}
 }).catch(()=>null)
 const {invoiceRows,lineRows,items}=inputs??{invoiceRows:[],lineRows:[],items:[]}
 const catalogue=new Map<string,typeof items>()
 const optionSort=new Intl.Collator(locale)
 for(const item of items){
  const options=catalogue.get(item.event_id)??[]
  options.push(item)
  catalogue.set(item.event_id,options)
 }
 for(const options of catalogue.values())options?.sort((a,b)=>optionSort.compare(a.name,b.name))
 const lineIds=lineRows.map(row=>row.id)
 const confirmed=access.user.realIsAdmin&&inputs
  ?await withRequestDeadline(3400,async signal=>{
   const ledger=[]
   for(let from=0;from<lineIds.length;from+=100){
    const chunk=lineIds.slice(from,from+100)
    const pageRows=await readCompleteRowPages((start,end)=>db.from('admin_inventory_receipts')
     .select('request_id,line_id,quantity',{count:'exact'}).in('line_id',chunk).order('request_id').range(start,end).abortSignal(signal),row=>row?.request_id)
    if(pageRows.some(row=>!chunk.includes(row.line_id)))return null
    ledger.push(...pageRows)
   }
   return countInventoryReceiptUnits(ledger,lineIds)
  }).catch(()=>null)
  :null
 return <section id="inventory-receipts" tabIndex={-1} aria-labelledby="inventory-receipts-heading" className="scroll-mt-24 space-y-3 rounded-2xl border bg-card p-5"><InventoryReceiptFocus/><h2 id="inventory-receipts-heading" className="text-lg font-semibold">{t.title}</h2><p className="text-sm text-muted-foreground">{t.intro}</p>
  {!inputs?<div><p role="alert">{t.error}</p><a className="underline" href="">{t.retry}</a></div>:!invoiceRows.length?<p className="text-sm">{t.empty}</p>:<><p className="text-xs text-muted-foreground">{t.recent}</p>{access.user.realIsAdmin&&confirmed===null&&<div><p role="alert">{t.historyError}</p><a className="underline" href="">{t.retry}</a></div>}{invoiceRows.map(invoice=><details key={invoice.id} className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">{invoice.document_number??invoice.id.slice(0,8)}</summary><div className="mt-3 space-y-3">{lineRows.filter(line=>line.document_id===invoice.id).map(line=>{
   const options=catalogue.get(invoice.event_id)??[]
   const availability=confirmed===null?null:inventoryReceiptRemaining(line.quantity,confirmed.get(line.id)??0)
   return <div key={line.id} className="rounded-lg border p-3"><p className="text-sm font-medium">{line.description} · {line.quantity}</p>{access.user.realIsAdmin&&availability&&(availability.state!=='available'?<p className="mt-2 text-sm">{availability.state==='complete'?t.complete:availability.state==='fractional'?t.fractional:t.historyError}</p>:options.length?<form action={receive} className="mt-2 flex flex-wrap items-end gap-3"><input type="hidden" name="request" value={randomUUID()}/><input type="hidden" name="line" value={line.id}/><label className="grid gap-1 text-sm">{t.item}<select required name="item" className="rounded-lg border bg-background p-2">{options.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="grid gap-1 text-sm">{t.quantity}<input required type="number" min={1} max={availability.max} defaultValue={1} name="quantity" className="w-28 rounded-lg border bg-background p-2"/></label><button className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white">{t.receive}</button></form>:<p className="mt-2 text-sm text-muted-foreground">{t.noItems}</p>)}</div>
  })}</div></details>)}</>}
 </section>
}
