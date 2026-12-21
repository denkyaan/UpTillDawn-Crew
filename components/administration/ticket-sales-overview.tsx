import {VerifiedCsvDownload} from './verified-csv-download'
import {readSignedReport} from '@/lib/administration/signed-report-read'
import {validateTicketSalesSummary,ticketSalesTotals,ticketSalesByEvent,formatTicketEuro} from '@/lib/administration/ticket-sales-summary'
import type {SupabaseClient} from '@supabase/supabase-js'
import {administrationAccess} from '@/lib/administration/access'
import type {SupportedUiLocale} from '@/lib/locale-preferences'

const copy={nl:{title:'Opgeslagen ticketverkoop',empty:'Nog geen verkopen geïmporteerd.',error:'Verkoopoverzicht niet beschikbaar.',tickets:'Tickets',revenue:'Bruto omzet',export:'CSV exporteren',eventExport:'Evenement CSV',total:'Totaal',rows:'Verkoopregels',events:'Per evenement',summaryExport:'Evenementenoverzicht CSV',sources:'Kanalen'},fr:{title:'Ventes de billets enregistrées',empty:'Aucune vente importée.',error:'Récapitulatif des ventes indisponible.',tickets:'Billets',revenue:'Recettes brutes',export:'Exporter CSV',eventExport:'CSV événement',total:'Total',rows:'Lignes de vente',events:'Par événement',summaryExport:'Résumé événements CSV',sources:'Canaux'},en:{title:'Saved ticket sales',empty:'No sales imported yet.',error:'Sales overview unavailable.',tickets:'Tickets',revenue:'Gross revenue',export:'Export CSV',eventExport:'Event CSV',total:'Total',rows:'Sales rows',events:'By event',summaryExport:'Event summary CSV',sources:'Channels'},de:{title:'Gespeicherte Ticketverkäufe',empty:'Noch keine Verkäufe importiert.',error:'Verkaufsübersicht nicht verfügbar.',tickets:'Tickets',revenue:'Bruttoumsatz',export:'CSV exportieren',eventExport:'Event-CSV',total:'Gesamt',rows:'Verkaufszeilen',events:'Pro Event',summaryExport:'Eventübersicht CSV',sources:'Kanäle'}} as const
const retryCopy={nl:'Opnieuw proberen',fr:'Réessayer',en:'Try again',de:'Erneut versuchen'} as const
const downloadCopy={
 nl:{loading:'CSV wordt opgehaald…',unavailable:'CSV kon niet worden opgehaald. Probeer opnieuw.'},
 fr:{loading:'Récupération du CSV…',unavailable:'Impossible de récupérer le CSV. Réessayez.'},
 en:{loading:'Fetching CSV…',unavailable:'Could not download the CSV. Try again.'},
 de:{loading:'CSV wird abgerufen…',unavailable:'Die CSV konnte nicht geladen werden. Versuche es erneut.'},
} as const
export default async function TicketSalesOverview({locale,events}:{locale:SupportedUiLocale;events:{id:string;name:string}[]}){
 const access=await administrationAccess()
 if(!access.ok)return null
 const t=copy[locale]
 const result=await readSignedReport(()=>(access.db as unknown as SupabaseClient).rpc('upt_ticket_sales_summary'))
 const rows=result?.error===null&&validateTicketSalesSummary(result.data)?result.data:null
 if(rows===null)return <section className="space-y-3 rounded-2xl border bg-card p-5">
  <h2 className="text-lg font-semibold">{t.title}</h2>
  <div data-no-translate className="space-y-2"><p role="alert">{t.error}</p>
   <a className="font-semibold underline" href="">{retryCopy[locale]}</a>
  </div>
 </section>
 const totals=ticketSalesTotals(rows)
 const eventTotals=ticketSalesByEvent(rows)
 const money=(cents:string)=>formatTicketEuro(BigInt(cents),locale)
 return <section className="space-y-3 rounded-2xl border bg-card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{t.title}</h2>{rows.length>0&&<div className="flex flex-wrap gap-2"><VerifiedCsvDownload filename="ticket-event-summary.csv" copy={downloadCopy[locale]} timeoutMs={12000} href="/api/administration/ticketing/event-summary" className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted">{t.summaryExport}</VerifiedCsvDownload><VerifiedCsvDownload filename="ticket-sales.csv" copy={downloadCopy[locale]} timeoutMs={12000} href="/api/administration/ticketing/export" className="rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted">{t.export}</VerifiedCsvDownload></div>}</div>{!rows.length?<p className="text-sm">{t.empty}</p>:<><div className="grid gap-3 rounded-xl border p-3 text-sm sm:grid-cols-3"><div><strong className="block">{t.total}</strong>{money(totals.grossCents.toString())}</div><div><strong className="block">{t.tickets}</strong>{totals.quantity.toString()}</div><div><strong className="block">{t.rows}</strong>{totals.saleRows.toString()}</div></div><div className="space-y-2"><h3 className="font-semibold">{t.events}</h3><ul className="divide-y rounded-xl border">{eventTotals.map(event=><li key={event.eventId} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><span>{events.find(e=>e.id===event.eventId)?.name??event.eventId}</span><div className="flex flex-wrap items-center gap-2"><span>{t.sources}: {event.sourceCount} · {t.tickets}: {event.quantity.toString()} · {money(event.grossCents.toString())}</span><VerifiedCsvDownload filename="ticket-sales.csv" copy={downloadCopy[locale]} timeoutMs={12000} href={'/api/administration/ticketing/export?event='+encodeURIComponent(event.eventId)} className="ml-2 rounded border px-2 py-1 hover:bg-muted">{t.eventExport}</VerifiedCsvDownload></div></li>)}</ul></div><ul className="divide-y">{rows.map(row=><li key={row.event_id+':'+row.source} className="flex flex-wrap justify-between gap-3 py-3 text-sm"><span>{events.find(e=>e.id===row.event_id)?.name??row.event_id} · {row.source}</span><div className="flex flex-wrap items-center gap-2"><span>{t.tickets}: {row.quantity} · {t.revenue}: {money(row.gross_cents)}</span><VerifiedCsvDownload filename="ticket-sales.csv" copy={downloadCopy[locale]} timeoutMs={12000} href={'/api/administration/ticketing/export?event='+encodeURIComponent(row.event_id)} className="ml-2 inline-block rounded border px-2 py-1 hover:bg-muted">{t.eventExport}</VerifiedCsvDownload></div></li>)}</ul></>}</section>
}
