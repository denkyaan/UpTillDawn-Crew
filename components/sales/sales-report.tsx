import 'server-only'
import Link from 'next/link'
import {redirect} from 'next/navigation'
import {AdministrationUnavailable} from '@/components/administration/administration-unavailable'
import {administrationAccess} from '@/lib/administration/access'
import {getCurrentUser} from '@/lib/actions/auth'
import {createClient} from '@/lib/supabase/crew-server'
import {LiveRegisterCatalog} from '@/components/administration/live-register-catalog'
import {PaperTokenSettingsWorkspace} from '@/components/administration/paper-token-settings-workspace'
import {GlobalRegisterTemplate} from '@/components/administration/global-register-template'
import {PlatformAiAssistant} from '@/components/admin/platform-ai-assistant'
import {requestUiLocale} from '@/lib/server-locale'
import {integrationManagementAccess} from '@/lib/administration/integration-management-access'
import {externalServicesReadiness} from '@/lib/administration/external-services-readiness'
import {integrationServicesForWorkspace} from '@/lib/administration/integration-placement'
import {ExternalServicesReadiness} from '@/components/admin/external-services-readiness'
import {createPriceListDocument,createPriceListTextEntry,archiveEventDocument} from '@/lib/actions/uptilldawn'
import {MAX_REVENUE_TRANSACTIONS,revenueCoverageComplete,summarizeSalesRevenue,type SalesRevenueRow} from '@/lib/sales/revenue-summary'

const salesEventId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const money=(cents:number)=>new Intl.NumberFormat('nl-BE',{style:'currency',currency:'EUR'}).format(cents/100)

type EventRow={id:string;name:string;status:string;start_at:string}
type Transaction={
  id:string
  event_id:string
  workplace_id:string
  transaction_type:string
  product_name:string
  sale_category:string
  quantity:number
  total_cents:number|null
  payment_method:string
  created_at:string
}

type SalesView = 'admin' | 'administration'

async function openSalesView(view:SalesView){
  if(view==='administration'){
    const access=await administrationAccess()
    if(!access.ok){
      if(access.status===503)return null
      redirect(access.status===401?'/login/administration':'/portals')
    }
    return {current:access.user,db:access.db}
  }
  const current=await getCurrentUser()
  if(!current)redirect('/login')
  if(!current.isAdmin)redirect('/')
  return {current,db:await createClient()}
}

export async function SalesReport({
  searchParams,view,
}:{
  searchParams:Promise<{event?:string;workplace?:string;tab?:string;scope?:string}>
  view:SalesView
}){
  const access=await openSalesView(view)
  if(!access)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  const {current,db:s}=access
  const params=await searchParams
  const isAdmin=current.isAdmin===true
  const locale=await requestUiLocale()
  const salesBase=view==='admin'?'/sales':'/portals/administration/sales'
  const canOpenCatalogue=view==='administration'||Boolean(isAdmin&&!current.account_blocked&&(current.realIsAdmin&&current.approved||current.isOwner))
  const catalogueTab=canOpenCatalogue&&params.tab==='register'
  const tokensTab=canOpenCatalogue&&params.tab==='tokens'
  const templateHref=salesBase+'?tab=register&scope=template'
  const templateRequested=catalogueTab&&params.scope==='template'

  const scopedNotice={
    nl:'Alleen verkopen binnen je bestaande toegangsrechten worden getoond. Dit is geen totaal voor het hele evenement.',
    fr:'Seules les ventes couvertes par vos droits actuels sont affichées. Ce n’est pas le total de l’événement.',
    en:'Only sales within your existing access are shown. This is not the event-wide total.',
    de:'Es werden nur Verkäufe im Rahmen deiner bestehenden Zugriffsrechte angezeigt. Dies ist nicht die Gesamtsumme der Veranstaltung.',
  } as const
  let events:EventRow[]=[]
  let eventLoadError=false

  if(!templateRequested&&isAdmin){
    const {data,error}=await s
      .from('events')
      .select('id,name,status,start_at')
      .neq('status','archived')
      .order('start_at',{ascending:false})
    eventLoadError=Boolean(error)
    events=(data||[]) as EventRow[]
  }else if(!templateRequested){
    const [membersResult,shiftsResult]=await Promise.all([
      s.from('event_members').select('event_id').eq('user_id',current.id),
      s.from('shifts').select('event_id').eq('user_id',current.id).neq('status','cancelled'),
    ])
    eventLoadError=Boolean(membersResult.error||shiftsResult.error)
    const ids=[...new Set([
      ...(membersResult.data||[]).map(row=>row.event_id),
      ...(shiftsResult.data||[]).map(row=>row.event_id),
    ])]
    if(ids.length){
      const {data,error}=await s
        .from('events')
        .select('id,name,status,start_at')
        .in('id',ids)
        .neq('status','archived')
        .order('start_at',{ascending:false})
      eventLoadError ||= Boolean(error)
      events=(data||[]) as EventRow[]
    }
  }

  // An explicit URL may be stale, inaccessible, archived, or malformed.
  // Never substitute another event in an editable catalogue or revenue view.
  const eventRequested=params.event!==undefined
  const requestedEvent=typeof params.event==='string'&&salesEventId.test(params.event)?params.event.toLowerCase():null
  const selected=eventRequested?events.find(event=>event.id===requestedEvent)??null:events[0]??null
  const unavailableEvent=!templateRequested&&eventRequested&&!selected&&!eventLoadError
  const eventPrompt={
    nl:['Het gekozen evenement is niet beschikbaar. Kies zelf een ander evenement.','Kies een evenement'],
    en:['The selected event is unavailable. Choose another event.','Choose an event'],
    fr:['L’événement sélectionné est indisponible. Choisissez un autre événement.','Choisissez un événement'],
    de:['Die gewählte Veranstaltung ist nicht verfügbar. Wähle eine andere Veranstaltung.','Veranstaltung wählen'],
  }[locale]
  const eventOptions=<><option value="" disabled>{eventPrompt[1]}</option>
    {events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</>
  const labels={
    nl:['Verkopen','Kassategels','Evenement','Openen','Geen evenement beschikbaar.','Evenementen konden tijdelijk niet worden geladen.'],
    en:['Sales','Register tiles','Event','Open','No event available.','Events could not be loaded.'],
    fr:['Ventes','Tuiles de caisse','Événement','Ouvrir','Aucun événement disponible.','Impossible de charger les événements.'],
    de:['Verkäufe','Kassenkacheln','Veranstaltung','Öffnen','Keine Veranstaltung verfügbar.','Veranstaltungen konnten nicht geladen werden.'],
  }[locale]
  const templatePane=catalogueTab&&(templateRequested||(!eventRequested&&!events.length&&!eventLoadError&&params.scope!=='event'))
  const templateLabels={
    nl:['Per evenement','Standaardindeling'],en:['Per event','Default layout'],fr:['Par événement','Modèle standard'],de:['Pro Veranstaltung','Standardlayout'],
  }[locale]
  const tokensLabel={nl:'Tokens',en:'Tokens',fr:'Jetons',de:'Token'} as const
  const salesHref=(tab:'sales'|'register'|'tokens')=>{
    const query=new URLSearchParams()
    if(selected)query.set('event',selected.id)
    else if(eventRequested)query.set('event',requestedEvent??'')
    if(tab!=='sales')query.set('tab',tab)
    return salesBase+(query.size?'?'+query.toString():'')
  }
  const activeTab=catalogueTab?'register':tokensTab?'tokens':'sales'
  const salesTabs=canOpenCatalogue&&<nav aria-label={labels[0]} className="flex flex-wrap gap-2">
    {(['sales','register','tokens'] as const).map((tab,index)=><Link prefetch={false} key={tab} href={salesHref(tab)} aria-current={activeTab===tab?'page':undefined}
      className="rounded border px-3 py-2 aria-[current=page]:border-violet-500 aria-[current=page]:font-bold">{index===2?tokensLabel[locale]:labels[index]}</Link>)}
  </nav>

  if(tokensTab)return <main className="mx-auto max-w-7xl space-y-4 p-4 pb-28 md:p-8">
    {salesTabs}
    <h1 className="text-3xl font-black">{tokensLabel[locale]}</h1>
    {eventLoadError&&<p role="alert">{labels[5]}</p>}
    {unavailableEvent&&<p role="alert">{eventPrompt[0]}</p>}
    {events.length>0?<form method="get" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tab" value="tokens"/>
      <label className="grid gap-1">{labels[2]}<select key={selected?.id??'unselected'} className="rounded border bg-background p-2" name="event" defaultValue={selected?.id??''} required>
        {eventOptions}
      </select></label>
      <button className="rounded border px-3 py-2">{labels[3]}</button>
    </form>:!eventLoadError&&!unavailableEvent&&<p>{labels[4]}</p>}
    {selected&&<PaperTokenSettingsWorkspace key={selected.id} event={selected.id} locale={locale}/>}
  </main>

  if(catalogueTab)return <main className="mx-auto max-w-7xl space-y-4 p-4 pb-28 md:p-8">
    {salesTabs}
    <h1 className="text-3xl font-black">{labels[1]}</h1>
    <nav aria-label={labels[1]} className="flex flex-wrap gap-2">
      <a href={salesHref('register')+'&scope=event'} aria-current={!templatePane?'page':undefined} className="rounded border px-3 py-2 aria-[current=page]:border-violet-500">{templateLabels[0]}</a>
      <Link prefetch={false} href={templateHref} aria-current={templatePane?'page':undefined} className="rounded border px-3 py-2 aria-[current=page]:border-violet-500">{templateLabels[1]}</Link>
    </nav>
    {templatePane?<GlobalRegisterTemplate locale={locale}/>:<>
    {eventLoadError&&<p role="alert">{labels[5]}</p>}
    {unavailableEvent&&<p role="alert">{eventPrompt[0]}</p>}
    {events.length>0?<form method="get" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tab" value="register"/><input type="hidden" name="scope" value="event"/>
      <label className="grid gap-1">{labels[2]}<select key={selected?.id??'unselected'} className="rounded border bg-background p-2" name="event" defaultValue={selected?.id??''} required>
        {eventOptions}
      </select></label>
      <button className="rounded border px-3 py-2">{labels[3]}</button>
    </form>:!eventLoadError&&!unavailableEvent&&<p>{labels[4]}</p>}
    {selected&&<LiveRegisterCatalog key={selected.id} event={selected.id} locale={locale} workspace={view}/>}
    </>}
  </main>


  const integrationAccess=await integrationManagementAccess()
  let transactions:Transaction[]=[]
  let transactionLoadError=false
  let revenueRows:SalesRevenueRow[]=[]
  let revenueComplete=false
  let transactionCount:number|null=null
  let selectedWorkplaceId:string|null=null
  let workplaceNames=new Map<string,string>()
  let salesWorkplaces:Array<{id:string;name:string}>=[]
  let priceLists:Array<{id:string;workplace_id:string|null;title:string;file_name:string;storage_path:string}>=[]
  const priceListUrls=new Map<string,string>()

  if(selected){
    // Resolve the workplace against the selected event BEFORE querying sales.
    // A stale workplace ID from another event must never produce a false €0 overview.
    const workplaceResult=await s.from('workplaces')
      .select('id,name')
      .eq('event_id',selected.id)
      .eq('is_active',true)
    transactionLoadError=Boolean(workplaceResult.error)
    const workplaces=workplaceResult.data||[]
    selectedWorkplaceId=workplaces.find(row=>row.id===params.workplace)?.id??null
    salesWorkplaces=workplaces.filter(row=>/bar|toog|counter|comptoir|theke|merch|token|jeton/i.test(row.name))
    if(selectedWorkplaceId)salesWorkplaces=salesWorkplaces.filter(row=>row.id===selectedWorkplaceId)
    workplaceNames=new Map(workplaces.map(row=>[row.id,row.name]))

    // Filter in PostgreSQL BEFORE pagination, never after taking the first 1000
    // event-wide rows. Count is exact under the caller's existing RLS policies.
    const firstQuery=s.from('sales_transactions')
      .select('id,event_id,workplace_id,transaction_type,product_name,sale_category,quantity,total_cents,payment_method,created_at',{count:'exact'})
      .eq('event_id',selected.id)
      .order('created_at',{ascending:false}).order('id',{ascending:false})
      .range(0,999)
    const firstPage=await (selectedWorkplaceId?firstQuery.eq('workplace_id',selectedWorkplaceId):firstQuery)
    transactionLoadError ||= Boolean(firstPage.error)
    transactions=(firstPage.data||[]) as Transaction[]
    transactionCount=firstPage.count
    revenueRows=[...transactions]
    const seenTransactionIds=new Set(transactions.map(row=>row.id))
    if(seenTransactionIds.size!==transactions.length)transactionLoadError=true

    // The visible transaction list remains bounded. Fetch only the narrow
    // accounting columns for the remaining pages so totals are not silently
    // limited to the last 1000 entries. Fail closed on errors or huge datasets:
    // a missing total is safer than publishing a partial amount as "total".
    if(!transactionLoadError&&transactionCount!==null&&
       transactionCount>transactions.length&&transactionCount<=MAX_REVENUE_TRANSACTIONS){
      for(let offset=1000;offset<transactionCount;offset+=1000){
        const pageQuery=s.from('sales_transactions')
          .select('id,transaction_type,total_cents,payment_method,sale_category')
          .eq('event_id',selected.id)
          .order('created_at',{ascending:false}).order('id',{ascending:false})
          .range(offset,Math.min(offset+999,transactionCount-1))
        const next=await (selectedWorkplaceId?pageQuery.eq('workplace_id',selectedWorkplaceId):pageQuery)
        const expected=Math.min(1000,transactionCount-offset)
        if(next.error||!next.data||next.data.length!==expected||
           next.data.some(row=>seenTransactionIds.has(row.id))){
          // Offset pagination can repeat rows when concurrent inserts occur.
          transactionLoadError=true
          break
        }
        for(const row of next.data)seenTransactionIds.add(row.id)
        revenueRows.push(...next.data)
      }
    }
    revenueComplete=!transactionLoadError&&revenueCoverageComplete(transactionCount,revenueRows.length)

    if(isAdmin&&salesWorkplaces.length){
      const {data:docs}=await s.from('event_documents').select('id,workplace_id,title,file_name,storage_path').eq('event_id',selected.id).eq('kind','technical').eq('is_active',true).like('title','Prijslijst ·%').in('workplace_id',salesWorkplaces.map(row=>row.id)).order('created_at',{ascending:false})
      priceLists=(docs||[]) as typeof priceLists
      await Promise.all(priceLists.map(async doc=>{const {data:signed}=await s.storage.from('work-media').createSignedUrl(doc.storage_path,600);if(signed?.signedUrl)priceListUrls.set(doc.id,signed.signedUrl)}))
    }
  }

  let revenueTotals:ReturnType<typeof summarizeSalesRevenue>|null=null
  if(revenueComplete){
    try{revenueTotals=summarizeSalesRevenue(revenueRows)}
    catch{transactionLoadError=true;revenueComplete=false}
  }

  return <main className="mx-auto max-w-7xl space-y-6 p-4 pb-28 md:p-8">
    {salesTabs}
    <header className="space-y-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">INKOMSTEN</p>
        <h1 data-sales-report className="text-3xl font-black">Sales</h1>
        <p className="mt-1 text-sm text-muted-foreground">Alleen inkomsten per evenement: merch en kassa/tokens. Vanuit een werkplekklik wordt het overzicht automatisch op die werkplek gefilterd.</p>
      </div>

      {!isAdmin&&<p data-sales-scope="assigned" className="text-sm text-muted-foreground">{scopedNotice[locale]}</p>}
      {eventLoadError&&<p role="alert" className="rounded-xl border border-amber-500/40 p-3 text-sm text-amber-600">{labels[5]}</p>}
      {unavailableEvent&&<p role="alert">{eventPrompt[0]}</p>}

      <form method="get" className="flex flex-col gap-2 sm:flex-row">
        <select key={selected?.id??'unselected'} name="event" aria-label={labels[2]} defaultValue={selected?.id??''}
          required className="min-w-0 flex-1 rounded-xl border bg-background p-3">
          {eventOptions}
        </select>
        {selectedWorkplaceId&&<input type="hidden" name="workplace" value={selectedWorkplaceId}/>}<button className="rounded-xl border px-4 py-3 font-bold">EVENEMENT OPENEN</button>
      </form>
    </header>

    {integrationAccess.ok&&<ExternalServicesReadiness locale={locale} services={integrationServicesForWorkspace('sales',externalServicesReadiness(process.env))}/>}
    {isAdmin&&selected&&<PlatformAiAssistant eventId={selected.id} contextKey="sales" contextLabel={'Sales · '+selected.name}/>}

    {isAdmin&&selected&&<section className="space-y-4 rounded-2xl border border-violet-500/30 p-4" data-tour="price-lists">
      <div><h2 className="text-xl font-black">Prijslijsten</h2><p className="text-sm text-muted-foreground">Voer per Bar / Toog, Merch of Tokens de actuele prijzen in, of upload een foto of bestand. De prijslijst is gekoppeld aan het evenement en de werkplek.</p></div>
      {!salesWorkplaces.length&&<p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">Geen Bar / Toog-, Merch- of Tokenswerkplek gevonden voor dit evenement.</p>}
      <div className="grid gap-3 lg:grid-cols-3">{salesWorkplaces.map(workplace=>{
        const docs=priceLists.filter(doc=>doc.workplace_id===workplace.id)
        return <article key={workplace.id} className="space-y-3 rounded-xl border p-3">
          <h3 className="font-black">{workplace.name}</h3>
          <div className="grid gap-3">
            <form action={createPriceListTextEntry} className="grid gap-2">
              <input type="hidden" name="event_id" value={selected.id}/>
              <input type="hidden" name="workplace_id" value={workplace.id}/>
              <input type="hidden" name="workplace_name" value={workplace.name}/>
              <label className="text-xs font-black uppercase tracking-wide text-muted-foreground">Prijslijst invoeren</label>
              <textarea name="price_list_text" required maxLength={12000} rows={6} placeholder={"Voorbeeld:\nCola — €3,00\nWater — €2,50"} className="rounded-lg border bg-background p-3"/>
              <button className="rounded-lg border border-violet-500 px-3 py-2 font-bold">INGEVOERDE PRIJSLIJST OPSLAAN</button>
            </form>
            <div className="text-center text-xs font-black uppercase text-muted-foreground">of upload een foto of bestand</div>
            <form action={createPriceListDocument} className="grid gap-2">
              <input type="hidden" name="event_id" value={selected.id}/>
              <input type="hidden" name="workplace_id" value={workplace.id}/>
              <input type="hidden" name="workplace_name" value={workplace.name}/>
              <input name="document" type="file" required accept=".pdf,.docx,.pptx,.xlsx,.txt,.csv,.jpg,.jpeg,.png,.webp,application/pdf,text/plain,text/csv,image/jpeg,image/png,image/webp" className="rounded-lg border bg-background p-2"/>
              <button className="rounded-lg bg-violet-600 px-3 py-2 font-bold text-white">PRIJSLIJST UPLOADEN</button>
            </form>
          </div>
          {docs.length>0&&<div className="space-y-2">{docs.map(doc=><div key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm"><span className="min-w-0 truncate">{doc.file_name}</span><div className="flex gap-1">{priceListUrls.get(doc.id)&&<a href={priceListUrls.get(doc.id)} target="_blank" rel="noreferrer" className="rounded border px-2 py-1 font-bold">OPENEN</a>}<form action={archiveEventDocument}><input type="hidden" name="document_id" value={doc.id}/><button className="rounded border px-2 py-1 font-bold">VERWIJDEREN</button></form></div></div>)}</div>}
        </article>
      })}</div>
    </section>}

    {!selected
      ? (!eventLoadError&&!unavailableEvent&&<p className="rounded-2xl border p-5 text-muted-foreground">{labels[4]}</p>)
      : <>
        <section className="grid gap-3 md:grid-cols-3">
          <article className="rounded-2xl border p-5">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">Evenement</p>
            <h2 className="mt-2 text-2xl font-black">{selected.name}</h2>{selectedWorkplaceId&&<p className="mt-1 text-sm font-semibold text-violet-400">Werkplek: {workplaceNames.get(selectedWorkplaceId)}</p>}
            <p className="mt-3 text-3xl font-black">{revenueTotals?money(revenueTotals.event):'—'}</p>
            <p className="text-sm text-muted-foreground">Totale netto-inkomsten uit geregistreerde verkopen</p>
          </article>

          <article className="rounded-2xl border p-5">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">Merch</p>
            <p className="mt-3 text-3xl font-black">{revenueTotals?money(revenueTotals.merch):'—'}</p>
            <p className="text-sm text-muted-foreground">Merchandise-inkomsten</p>
          </article>

          <article className="rounded-2xl border p-5">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">Kassa / Tokens</p>
            <p className="mt-3 text-3xl font-black">{revenueTotals?money(revenueTotals.token):'—'}</p>
            <p className="text-sm text-muted-foreground">Token- en kassaverkoop</p>
          </article>
        </section>

        <section className="rounded-2xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-black">Inkomstenoverzicht</h2>
              <p className="text-sm text-muted-foreground">Cash {revenueTotals?money(revenueTotals.cash):'—'} · kaart {revenueTotals?money(revenueTotals.card):'—'}</p>
            </div>
            <span className="rounded-full border px-3 py-2 text-sm font-bold">{transactionCount===null?transactions.length:transactions.length===transactionCount?transactionCount:`${transactions.length} van ${transactionCount}`} transacties{transactionCount!==null&&transactionCount>transactions.length?' (laatste)':''}</span>
          </div>

          {transactionLoadError&&<p className="mt-3 rounded-xl border border-amber-500/40 p-3 text-sm text-amber-600">Transacties konden tijdelijk niet volledig worden geladen.</p>}
          {!transactionLoadError&&!revenueComplete&&<p className="mt-3 rounded-xl border border-amber-500/40 p-3 text-sm text-amber-600">Er zijn te veel transacties om de volledige omzet hier veilig te berekenen. Daarom worden geen onvolledige totalen getoond.</p>}
          {params.workplace&&!selectedWorkplaceId&&<p className="mt-3 text-sm text-muted-foreground">De vorige werkplekfilter hoort niet bij dit evenement; het volledige evenement wordt getoond.</p>}

          {!transactions.length
            ? <p className="mt-4 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Nog geen inkomsten geregistreerd voor dit evenement.</p>
            : <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs uppercase text-muted-foreground">
                      <th className="p-2">Tijd</th>
                      <th className="p-2">Categorie</th>
                      <th className="p-2">Omschrijving</th>
                      <th className="p-2">Werkplek</th>
                      <th className="p-2">Betaling</th>
                      <th className="p-2 text-right">Bedrag</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map(tx=><tr key={tx.id} className="border-b last:border-0">
                      <td className="p-2">{new Date(tx.created_at).toLocaleString('nl-BE')}</td>
                      <td className="p-2">{tx.sale_category==='merch'?'Merch':'Kassa / Tokens'}</td>
                      <td className="p-2">{tx.product_name} × {tx.quantity}</td>
                      <td className="p-2">{workplaceNames.get(tx.workplace_id)||'Werkplek'}</td>
                      <td className="p-2">{tx.payment_method==='cash'?'Cash':tx.payment_method==='card'?'Kaart':tx.payment_method}</td>
                      <td className="p-2 text-right font-bold">{tx.transaction_type==='refund'?'-':''}{tx.total_cents===null?'—':money(Math.abs(tx.total_cents))}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>}
        </section>
      </>}
  </main>
}
