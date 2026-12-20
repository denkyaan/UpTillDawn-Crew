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
import {brusselsRecordedTime} from '@/lib/administration/roster-local-time'
import {withRequestDeadline} from '@/lib/request-deadline'
import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import {requestUiLocale} from '@/lib/server-locale'
import {translateAppExtraUi} from '@/lib/ui-translation-catalog-app-extra'
import {integrationManagementAccess} from '@/lib/administration/integration-management-access'
import {externalServicesReadiness} from '@/lib/administration/external-services-readiness'
import {integrationServicesForWorkspace} from '@/lib/administration/integration-placement'
import {ExternalServicesReadiness} from '@/components/admin/external-services-readiness'
import {PriceListRecoveryScope,PriceListSaveForm} from '@/components/sales/price-list-save-form'
import {OwnRegisterTotals} from '@/components/sales/own-register-totals'
import {VerifiedXlsxDownload} from '@/components/administration/verified-xlsx-download'
import {boundedSalesScopeRead,confirmedSalesWorkplaces} from '@/lib/sales/sales-scope-read'
import {salesExportFilename} from '@/lib/sales/sales-export-scope'
import {ReloadRegisterReport} from '@/components/sales/reload-register-report'
import {parseOwnRegisterReceiptEvidence} from '@/lib/sales/own-register-receipt-evidence'
import {SalesPriceListFiles} from '@/components/sales/price-list-files'
import {readPriceListFiles,unavailablePriceListFiles} from '@/lib/sales/price-list-files'
import {parseOwnRegisterAdminReport} from '@/lib/sales/own-register-admin-report'
import {OrdinaryDrawerCloseout} from '@/components/sales/ordinary-drawer-closeout'
import {CashCloseoutCandidate} from '@/components/sales/cash-closeout-candidate'
import {discoverCashCloseoutCandidate,type CashCloseoutCandidateRpc} from '@/lib/sales/own-cash-closeout-candidate'
import {checkedLegacySale,MAX_REVENUE_TRANSACTIONS,revenueCoverageComplete,summarizeSalesRevenue,type SalesRevenueRow} from '@/lib/sales/revenue-summary'

const salesEventId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type EventRow={id:string;name:string;status:string;start_at:string}
const validEventRow=(data:unknown):data is EventRow=>{
 if(!data||typeof data!=='object')return false
 const row=data as Record<string,unknown>
 return typeof row.id==='string'&&salesEventId.test(row.id)&&typeof row.name==='string'&&typeof row.status==='string'&&typeof row.start_at==='string'
}
const validEventRows=(data:unknown):data is EventRow[]=>Array.isArray(data)&&data.every(validEventRow)
const validEventAssignments=(data:unknown):data is {event_id:string}[]=>Array.isArray(data)&&data.every(row=>
 row&&typeof row.event_id==='string'&&salesEventId.test(row.event_id))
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
  searchParams:Promise<{event?:string;workplace?:string;tab?:string;scope?:string;registerReport?:string;receipt?:string}>
  view:SalesView
}){
  const access=await openSalesView(view)
  if(!access)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  const {current,db:s}=access
  const params=await searchParams
  const isAdmin=current.isAdmin===true
  const locale=await requestUiLocale()
  const recordedLocale={nl:'nl-BE',en:'en-GB',fr:'fr-BE',de:'de-DE'}[locale]
  const number=new Intl.NumberFormat(recordedLocale)
  const currency=new Intl.NumberFormat(recordedLocale,{style:'currency',currency:'EUR'})
  const money=(cents:number)=>currency.format(cents/100)
  const timeLabel={nl:'Tijd (Brussel)',en:'Time (Brussels)',fr:'Heure (Bruxelles)',de:'Zeit (Brüssel)'}[locale]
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
  const eventRequested=params.event!==undefined
  const requestedEvent=typeof params.event==='string'&&salesEventId.test(params.event)?params.event.toLowerCase():null
  let events:EventRow[]=[]
  let eventLoadError=false
  const assignedEvents=new Set<string>()

  if(!templateRequested&&isAdmin){
    const {data,error}=await boundedSalesScopeRead(()=>s
      .from('events')
      .select('id,name,status,start_at')
      .neq('status','archived')
      .order('start_at',{ascending:false}))
    eventLoadError=Boolean(error)||!validEventRows(data)
    if(!eventLoadError)events=data as EventRow[]
  }else if(!templateRequested){
    const [membersResult,shiftsResult]=await Promise.all([
      boundedSalesScopeRead(()=>s.from('event_members').select('event_id').eq('user_id',current.id)),
      boundedSalesScopeRead(()=>s.from('shifts').select('event_id').eq('user_id',current.id).neq('status','cancelled')),
    ])
    eventLoadError=Boolean(membersResult.error||shiftsResult.error)||!validEventAssignments(membersResult.data)||!validEventAssignments(shiftsResult.data)
    const ids=eventLoadError?[]:[...new Set([
      ...(membersResult.data||[]).map(row=>row.event_id),
      ...(shiftsResult.data||[]).map(row=>row.event_id),
    ])]
    for(const id of ids)assignedEvents.add(id)
    if(ids.length){
      const {data,error}=await boundedSalesScopeRead(()=>s
        .from('events')
        .select('id,name,status,start_at')
        .in('id',ids)
        .neq('status','archived')
        .order('start_at',{ascending:false}))
      eventLoadError ||= Boolean(error)||!validEventRows(data)
      if(!eventLoadError)events=data as EventRow[]
    }
  }

  // A capped event picker or assignment list must not make an older
  // authorized link point to the wrong event or look permanently unavailable.
  if(!templateRequested&&!eventLoadError&&requestedEvent&&!events.some(event=>event.id===requestedEvent)){
    try{
      let visible=isAdmin||assignedEvents.has(requestedEvent)
      if(!visible){
        const [membership,shift]=await Promise.all([
          boundedSalesScopeRead(()=>s.from('event_members').select('event_id').eq('user_id',current.id).eq('event_id',requestedEvent).limit(1)),
          boundedSalesScopeRead(()=>s.from('shifts').select('event_id').eq('user_id',current.id).eq('event_id',requestedEvent).neq('status','cancelled').limit(1)),
        ])
        eventLoadError=Boolean(membership.error||shift.error)||!validEventAssignments(membership.data)||!validEventAssignments(shift.data)
        visible=!eventLoadError&&[...(membership.data||[]),...(shift.data||[])].some(row=>row.event_id===requestedEvent)
      }
      if(visible){
        const {data,error}=await boundedSalesScopeRead(()=>s.from('events').select('id,name,status,start_at')
          .eq('id',requestedEvent).neq('status','archived').maybeSingle())
        const row:unknown=data
        if(error)eventLoadError=true
        else if(validEventRow(row)&&row.id===requestedEvent){
          if(row.status!=='archived')events=[...events,row]
        }else if(row!==null)eventLoadError=true
      }
    }catch{eventLoadError=true}
  }

  // Never substitute another event in an editable catalogue or revenue view.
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
  const workplaceRequested=params.workplace!==undefined
  const requestedWorkplace=typeof params.workplace==='string'&&salesEventId.test(params.workplace)?params.workplace.toLowerCase():null
  let workplaceUnavailable=false
  let workplaceLoadError=false
  let selectedWorkplaceId:string|null=null
  let workplaceNames=new Map<string,string>()
  let salesWorkplaces:Array<{id:string;name:string}>=[]
  let priceLists=unavailablePriceListFiles

  if(selected&&!eventLoadError){
    // Resolve the workplace against the selected event BEFORE querying sales.
    // A stale workplace ID from another event must never produce a false €0 overview.
    const workplaceResult=await boundedSalesScopeRead(()=>s.from('workplaces')
      .select('id,name,is_active').eq('event_id',selected.id))
    const verifiedWorkplaces=confirmedSalesWorkplaces(workplaceResult)
    workplaceLoadError=verifiedWorkplaces===null
    const workplaces=verifiedWorkplaces??[]
    selectedWorkplaceId=workplaces.find(row=>row.id===requestedWorkplace)?.id??null
    workplaceUnavailable=workplaceRequested&&!workplaceLoadError&&!selectedWorkplaceId
    // In the event summary show recognized sales workplaces. An explicitly
    // selected active workplace has verified event scope and may be renamed.
    const activeWorkplaces=workplaces.filter(row=>row.is_active===true)
    salesWorkplaces=selectedWorkplaceId?activeWorkplaces:activeWorkplaces.filter(row=>
      /bar|toog|counter|comptoir|theke|merch|token|jeton|\b(?:drank|drinks|boissons|getränke|getraenke)\b/i.test(row.name))
    if(selectedWorkplaceId)salesWorkplaces=salesWorkplaces.filter(row=>row.id===selectedWorkplaceId)
    workplaceNames=new Map(workplaces.map(row=>[row.id,row.name]))

    if(!workplaceUnavailable&&!workplaceLoadError){
      // Filter in PostgreSQL BEFORE pagination, never after taking the first 1000
      // event-wide rows. Count is exact under the caller's existing RLS policies.
      const firstQuery=s.from('sales_transactions')
        .select('id,event_id,workplace_id,transaction_type,product_name,sale_category,quantity,unit_price_cents,total_cents,payment_method,created_at',{count:'exact'})
        .eq('event_id',selected.id)
        .order('created_at',{ascending:false}).order('id',{ascending:false})
        .range(0,999)
      const unavailableLedger={data:null,error:true,count:null}
      const ledgerDeadline=browserTimeoutSignal(5200)
      const firstPage=await withRequestDeadline(5200,signal=>(selectedWorkplaceId?firstQuery.eq('workplace_id',selectedWorkplaceId):firstQuery)
        .abortSignal(signal),ledgerDeadline).catch(()=>unavailableLedger)
      transactionLoadError ||= Boolean(firstPage.error)
      transactionCount=firstPage.count
      if(!Array.isArray(firstPage.data)||transactionCount!==null&&
         (!Number.isSafeInteger(transactionCount)||transactionCount<0||firstPage.data.length!==Math.min(transactionCount,1000))){
        transactionLoadError=true
      }
      if(!transactionLoadError&&firstPage.data){
        for(const row of firstPage.data){
          const cents=row?checkedLegacySale(row,selected.id,selectedWorkplaceId):null
          if(cents===null){transactionLoadError=true;break}
          transactions.push({...row,total_cents:cents})
        }
      }
      const seenTransactionIds=new Set(transactions.map(row=>row.id))
      if(seenTransactionIds.size!==transactions.length)transactionLoadError=true
      if(transactionLoadError)transactions=[]
      revenueRows=[...transactions]

      // The visible transaction list remains bounded. Fetch only the narrow
      // accounting columns for the remaining pages so totals are not silently
      // limited to the last 1000 entries. Fail closed on errors or huge datasets:
      // a missing total is safer than publishing a partial amount as "total".
      if(!transactionLoadError&&transactionCount!==null&&
         transactionCount>transactions.length&&transactionCount<=MAX_REVENUE_TRANSACTIONS){
        for(let offset=1000;offset<transactionCount;offset+=1000){
          const pageQuery=s.from('sales_transactions')
            .select('id,event_id,workplace_id,transaction_type,quantity,unit_price_cents,total_cents,payment_method,sale_category',{count:'exact'})
            .eq('event_id',selected.id)
            .order('created_at',{ascending:false}).order('id',{ascending:false})
            .range(offset,Math.min(offset+999,transactionCount-1))
          const next=await withRequestDeadline(5200,signal=>(selectedWorkplaceId?pageQuery.eq('workplace_id',selectedWorkplaceId):pageQuery)
            .abortSignal(signal),ledgerDeadline).catch(()=>unavailableLedger)
          const expected=Math.min(1000,transactionCount-offset)
          if(next.error||!Array.isArray(next.data)||next.count!==transactionCount||next.data.length!==expected){
            transactionLoadError=true
            break
          }
          for(const row of next.data){
            const cents=row?checkedLegacySale(row,selected.id,selectedWorkplaceId,false):null
            // Offset pagination can repeat rows when concurrent inserts occur.
            if(cents===null||seenTransactionIds.has(row.id)){transactionLoadError=true;break}
            seenTransactionIds.add(row.id)
            revenueRows.push({...row,total_cents:cents})
          }
          if(transactionLoadError)break
        }
      }
      revenueComplete=!transactionLoadError&&revenueCoverageComplete(transactionCount,revenueRows.length)

      if(isAdmin&&salesWorkplaces.length)priceLists=await readPriceListFiles(s,selected.id,salesWorkplaces.map(row=>row.id))
    }
  }

  let revenueTotals:ReturnType<typeof summarizeSalesRevenue>|null=null
  if(revenueComplete){
    try{revenueTotals=summarizeSalesRevenue(revenueRows)}
    catch{transactionLoadError=true;revenueComplete=false}
  }

  const salesCopy={
    nl:{scopeUnavailable:'Deze werkplek is niet beschikbaar voor dit evenement.',scopeRetry:'Werkplekken konden tijdelijk niet worden geladen.',retry:'Opnieuw proberen',eventTotals:'Open het volledige evenement',scopeHelp:'Open het gekozen evenement zonder werkplekfilter.',eventHelp:'Kies welk evenement je wilt bekijken.',transactionsRetry:'Verkopen konden tijdelijk niet volledig worden geladen. Er wordt geen totaal getoond.',unknown:'Het volledige aantal verkopen kon niet worden bevestigd. Er wordt geen totaal getoond.',large:'Er zijn te veel transacties om hier een volledig totaal te berekenen.'},
    en:{scopeUnavailable:'This workplace is not available for this event.',scopeRetry:'Workplaces could not be loaded.',retry:'Try again',eventTotals:'Open the entire event',scopeHelp:'Open the selected event without a workplace filter.',eventHelp:'Choose which event to view.',transactionsRetry:'Sales could not be loaded in full. No total is shown.',unknown:'The full sales count could not be confirmed. No total is shown.',large:'There are too many transactions to calculate a complete total here.'},
    fr:{scopeUnavailable:'Ce poste n’est pas disponible pour cet événement.',scopeRetry:'Impossible de charger les postes pour le moment.',retry:'Réessayer',eventTotals:'Ouvrir l’événement entier',scopeHelp:'Ouvre l’événement sélectionné sans filtrer par poste.',eventHelp:'Choisissez l’événement à consulter.',transactionsRetry:'Impossible de charger toutes les ventes. Aucun total n’est affiché.',unknown:'Le nombre total de ventes n’a pas pu être confirmé. Aucun total n’est affiché.',large:'Il y a trop de transactions pour calculer un total complet ici.'},
    de:{scopeUnavailable:'Dieser Arbeitsplatz ist für die Veranstaltung nicht verfügbar.',scopeRetry:'Arbeitsplätze konnten vorübergehend nicht geladen werden.',retry:'Erneut versuchen',eventTotals:'Gesamte Veranstaltung öffnen',scopeHelp:'Öffnet die ausgewählte Veranstaltung ohne Arbeitsplatzfilter.',eventHelp:'Wähle die Veranstaltung aus, die du ansehen möchtest.',transactionsRetry:'Verkäufe konnten nicht vollständig geladen werden. Es wird keine Summe angezeigt.',unknown:'Die vollständige Anzahl der Verkäufe ist nicht bestätigt. Es wird keine Summe angezeigt.',large:'Es gibt zu viele Transaktionen, um hier eine vollständige Summe zu berechnen.'},
  }[locale]
  const priceListCopy={
    nl:{intro:'Bewaar prijslijsten voor dit evenement bij de juiste werkplek: Bar / Toog, Merch of Tokens.',empty:'Dit evenement heeft geen beschikbare verkoopwerkplek.',text:'Prijslijst invoeren',textHelp:'Eén product en prijs per regel, bijvoorbeeld Cola: €3,00.',save:'Ingevoerde prijslijst opslaan',or:'Of upload een bestand',file:'Prijslijstbestand',fileHelp:'Kies een foto, PDF, Office-bestand, CSV of tekstbestand.',upload:'Prijslijst uploaden',open:'Openen',remove:'Verwijderen'},
    en:{intro:'Save price lists under the correct workplace for this event: Bar, Merch or Tokens.',empty:'This event has no available sales workplace.',text:'Enter a price list',textHelp:'Use one product and price per line, for example Cola: €3.00.',save:'Save entered price list',or:'Or upload a file',file:'Price list file',fileHelp:'Choose a photo, PDF, Office file, CSV or text file.',upload:'Upload price list',open:'Open',remove:'Remove'},
    fr:{intro:'Enregistrez les listes de prix au bon poste de cet événement : bar, produits dérivés ou jetons.',empty:'Cet événement n’a aucun poste de vente disponible.',text:'Saisir une liste de prix',textHelp:'Indiquez un produit et un prix par ligne, par exemple Cola : 3,00 €.',save:'Enregistrer la liste saisie',or:'Ou importer un fichier',file:'Fichier de liste de prix',fileHelp:'Choisissez une photo, un PDF, un fichier Office, un CSV ou un fichier texte.',upload:'Importer la liste de prix',open:'Ouvrir',remove:'Supprimer'},
    de:{intro:'Speichere Preislisten beim richtigen Arbeitsplatz dieser Veranstaltung: Bar, Merch oder Token.',empty:'Für diese Veranstaltung gibt es keinen verfügbaren Verkaufsplatz.',text:'Preisliste eingeben',textHelp:'Gib pro Zeile ein Produkt mit Preis ein, zum Beispiel Cola: 3,00 €.',save:'Eingegebene Preisliste speichern',or:'Oder eine Datei hochladen',file:'Preislistendatei',fileHelp:'Wähle ein Foto, eine PDF-, Office-, CSV- oder Textdatei.',upload:'Preisliste hochladen',open:'Öffnen',remove:'Entfernen'},
  }[locale]
  const sourceCopy={
    nl:{export:'Verkopen exporteren (Excel)',exportScope:'De export omvat het hele evenement. De eigen kassabonnen staan op een apart tabblad.',legacy:'Totale netto-inkomsten uit de bestaande verkoopregistratie. De eigen kassa staat apart.',empty:'Geen transacties in de bestaande verkoopregistratie voor dit overzicht.',revenue:'Bestaande verkoopregistratie'},
    en:{export:'Export sales (Excel)',exportScope:'Export covers the entire event. Own-register receipts are on a separate sheet.',legacy:'Net revenue from existing sales records. The own register is reported separately.',empty:'No existing sales records in this view.',revenue:'Existing sales records'},
    fr:{export:'Exporter les ventes (Excel)',exportScope:'L’export couvre tout l’événement. Les reçus de la caisse interne sont dans un onglet séparé.',legacy:'Recettes nettes du registre de ventes existant. La caisse interne est présentée séparément.',empty:'Aucune transaction du registre de ventes existant dans cette vue.',revenue:'Registre de ventes existant'},
    de:{export:'Verkäufe exportieren (Excel)',exportScope:'Der Export enthält die gesamte Veranstaltung. Interne Kassenbelege stehen in einem separaten Tabellenblatt.',legacy:'Nettoeinnahmen aus der bestehenden Verkaufserfassung. Die interne Kasse wird separat ausgewiesen.',empty:'Keine Transaktionen der bestehenden Verkaufserfassung in dieser Ansicht.',revenue:'Bestehende Verkaufserfassung'},
  }[locale]
  const deskExportCopy={
    nl:['Deze werkplek exporteren (Excel)','Alleen verkopen van deze werkplek. De eigen kassa staat apart.'],
    en:['Export this workplace (Excel)','Only sales from this workplace. The own register is on a separate sheet.'],
    fr:['Exporter ce poste (Excel)','Uniquement les ventes de ce poste. La caisse interne est dans un onglet séparé.'],
    de:['Diesen Arbeitsplatz exportieren (Excel)','Nur Verkäufe dieses Arbeitsplatzes. Die interne Kasse steht auf einem separaten Tabellenblatt.'],
  }[locale]
  const chrome={
    nl:{income:'Inkomsten',intro:'Bekijk de verkoop van merch en bonnetjes per evenement. Open je dit overzicht vanuit een werkplek, dan zie je alleen die werkplek.',workplace:'Werkplek',merch:'Merch',merchHelp:'Merchandise-inkomsten',tokens:'Kassa / Tokens',tokensHelp:'Token- en kassaverkoop',cash:'Contant',card:'Kaart',category:'Categorie',description:'Omschrijving',payment:'Betaling',amount:'Bedrag',one:'transactie',many:'transacties',recent:'%1 van %2 transacties (meest recente)'},
    en:{income:'Income',intro:'View merchandise and voucher sales by event. When you open this report from a workplace, it shows only that workplace.',workplace:'Workplace',merch:'Merchandise',merchHelp:'Net revenue from merchandise sales',tokens:'Register / Tokens',tokensHelp:'Net revenue from token and register sales',cash:'Cash',card:'Card',category:'Category',description:'Description',payment:'Payment',amount:'Amount',one:'transaction',many:'transactions',recent:'%1 of %2 transactions (most recent)'},
    fr:{income:'Recettes',intro:'Consultez les ventes de produits dérivés et de bons par événement. Si vous ouvrez ce rapport depuis un poste, seul ce poste est affiché.',workplace:'Poste',merch:'Produits dérivés',merchHelp:'Recettes nettes des produits dérivés',tokens:'Caisse / Jetons',tokensHelp:'Recettes nettes des ventes de jetons et en caisse',cash:'Espèces',card:'Carte',category:'Catégorie',description:'Description',payment:'Paiement',amount:'Montant',one:'transaction',many:'transactions',recent:'%1 transactions sur %2 (les plus récentes)'},
    de:{income:'Einnahmen',intro:'Hier siehst du die Verkäufe von Merch und Bons pro Veranstaltung. Öffnest du diesen Bericht von einem Arbeitsplatz aus, wird nur dieser Arbeitsplatz angezeigt.',workplace:'Arbeitsplatz',merch:'Merch',merchHelp:'Nettoeinnahmen aus Merch-Verkäufen',tokens:'Kasse / Token',tokensHelp:'Nettoeinnahmen aus Token- und Kassenverkäufen',cash:'Bar',card:'Karte',category:'Kategorie',description:'Beschreibung',payment:'Zahlung',amount:'Betrag',one:'Transaktion',many:'Transaktionen',recent:'%1 von %2 Transaktionen (neueste)'},
  }[locale]
  const refundCopy={
    nl:['Bruto verkoop vóór terugbetalingen','Terugbetaald via cash','Terugbetaald via kaart','Deze bedragen horen bij de bestaande verkoopregistratie, niet bij de eigen kassa.'],
    en:['Gross sales before refunds','Refunded in cash','Refunded by card','These amounts are from existing sales records, not the own register.'],
    fr:['Ventes brutes avant remboursements','Remboursé en espèces','Remboursé par carte','Ces montants concernent le registre de ventes existant, pas la caisse interne.'],
    de:['Bruttoumsatz vor Erstattungen','Bar erstattet','Per Karte erstattet','Diese Beträge stammen aus der bestehenden Verkaufserfassung, nicht aus der internen Kasse.'],
  }[locale]
  const countLabel=transactionLoadError||transactionCount===null?null:transactionCount>transactions.length
    ?chrome.recent.replace('%1',number.format(transactions.length)).replace('%2',number.format(transactionCount))
    :number.format(transactionCount)+' '+(transactionCount===1?chrome.one:chrome.many)
  const selectedEventHref=selected?salesBase+'?'+new URLSearchParams({event:selected.id}).toString():salesBase
  const salesRetryHref=selected&&requestedWorkplace
    ?selectedEventHref+'&'+new URLSearchParams({workplace:requestedWorkplace}).toString():selectedEventHref
  const canShowSales=Boolean(selected&&!eventLoadError&&!workplaceLoadError&&!workplaceUnavailable)
  const openOwnReport=params.registerReport==='1'
  const closeoutScope=process.env.NEXT_PUBLIC_REGISTER_CLOSEOUT_REHEARSAL==='1'&&view==='admin'&&
    selected&&selectedWorkplaceId&&canShowSales&&openOwnReport?
    await discoverCashCloseoutCandidate(s.rpc.bind(s) as unknown as CashCloseoutCandidateRpc,{
     enabled:true,approvedAdmin:isAdmin&&current.realIsAdmin&&current.approved&&!current.account_blocked&&!current.isOwner,
     eventId:selected.id,workplaceId:selectedWorkplaceId,
    }):null
  // Remain dormant until the signed RPCs and the period setup are released together.
  const canCountDrawer=process.env.NEXT_PUBLIC_ORDINARY_DRAWER_CLOSEOUT==='1'&&openOwnReport&&canShowSales&&
    isAdmin&&current.realIsAdmin&&current.approved&&!current.account_blocked&&!current.isOwner
  const receiptRequested=params.receipt!==undefined
  const receiptId=typeof params.receipt==='string'&&salesEventId.test(params.receipt)?params.receipt.toLowerCase():null
  const ownReportHref=salesRetryHref+'&registerReport=1#own-register-report'
  // The current report may only differ by its fragment from a retry link.
  // Force another read rather than scrolling to a stale section.
  const salesReadRetry=openOwnReport?<ReloadRegisterReport label={salesCopy.retry}/>:
    <a className="underline" href={salesRetryHref}>{salesCopy.retry}</a>
  type ReportRead=PromiseLike<{data:unknown;error:unknown}>
  const reportRpc=s.rpc as unknown as (name:'upt_own_register_admin_report',args:{p_event:string;p_workplace:string|null})=>
    ReportRead&{abortSignal?:(signal:AbortSignal)=>ReportRead}
  const report=openOwnReport&&selected&&canOpenCatalogue&&canShowSales
    ?await withRequestDeadline(3400,signal=>{
      const query=reportRpc.call(s,'upt_own_register_admin_report',{p_event:selected.id,p_workplace:selectedWorkplaceId})
      return query.abortSignal?.(signal)??query
    }).catch(()=>null):null
  const ownReport=report&&!report.error&&selected?parseOwnRegisterAdminReport(report.data,selected.id,selectedWorkplaceId):null
  const receiptResult=selected&&selectedWorkplaceId&&receiptId&&ownReport&&ownReport!=='inactive'
    ?await (async()=>{
      try{
        const {data,error}=await withRequestDeadline(3400,signal=>{
          const query=s.rpc('upt_own_register_admin_receipt',{p_event:selected.id,p_workplace:selectedWorkplaceId,p_receipt:receiptId})
          return query.abortSignal?.(signal)??query
        })
        if(error)return {unavailable:true,evidence:null}
        // A confirmed absence is not an unavailable or mismatched response.
        if(data===null)return {unavailable:false,evidence:null}
        const evidence=parseOwnRegisterReceiptEvidence(data,selected.id,selectedWorkplaceId,receiptId)
        return {unavailable:!evidence,evidence}
      }catch{return {unavailable:true,evidence:null}}
    })():null



  return <main className="mx-auto max-w-7xl space-y-6 p-4 pb-28 md:p-8">
    {salesTabs}
    <header className="space-y-3">
      <div>
        <p className="text-xs font-black uppercase tracking-[.2em] text-violet-400">{chrome.income}</p>
        <h1 data-sales-report className="text-3xl font-black">{labels[0]}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{chrome.intro}</p>
      </div>

      {!isAdmin&&<p data-sales-scope="assigned" className="text-sm text-muted-foreground">{scopedNotice[locale]}</p>}
      {eventLoadError&&<p role="alert" className="rounded-xl border border-amber-500/40 p-3 text-sm text-amber-600">{labels[5]} <ReloadRegisterReport label={salesCopy.retry}/></p>}
      {unavailableEvent&&<p role="alert">{eventPrompt[0]}</p>}

      <form method="get" className="flex flex-col gap-2 sm:flex-row">
        <select key={selected?.id??'unselected'} name="event" aria-label={labels[2]} defaultValue={selected?.id??''}
          required className="min-w-0 flex-1 rounded-xl border bg-background p-3">
          {eventOptions}
        </select>
        <button aria-describedby="sales-open-event-help" className="rounded-xl border px-4 py-3 font-bold">{labels[3]}</button>
      </form>
      <p id="sales-open-event-help" className="text-sm text-muted-foreground">{salesCopy.eventHelp}</p>
      {isAdmin&&selected&&canShowSales&&<div className="space-y-1">
        <div data-no-translate>
          <VerifiedXlsxDownload locale={locale} className="underline" describedBy="sales-export-help" salesExport
            filename={salesExportFilename(selected.id,selectedWorkplaceId||null)} href={'/api/uptilldawn/sales-export?'+new URLSearchParams({event:selected.id,...(selectedWorkplaceId?{workplace:selectedWorkplaceId}:{})})}>
            {selectedWorkplaceId?deskExportCopy[0]:sourceCopy.export}</VerifiedXlsxDownload>
          <p id="sales-export-help" className="text-sm text-muted-foreground">{selectedWorkplaceId?deskExportCopy[1]:sourceCopy.exportScope}</p>
        </div>
        {selectedWorkplaceId&&<>
          <a className="underline" aria-describedby="sales-open-entire-event-help" href={selectedEventHref}>{salesCopy.eventTotals}</a>
          <p id="sales-open-entire-event-help" className="text-sm text-muted-foreground">{salesCopy.scopeHelp}</p>
        </>}
      </div>}
      {workplaceLoadError&&<p role="alert">{salesCopy.scopeRetry} {(!workplaceRequested||requestedWorkplace)&&salesReadRetry}</p>}
      {workplaceUnavailable&&<p role="alert">{salesCopy.scopeUnavailable} <a className="underline" href={selectedEventHref}>{salesCopy.eventTotals}</a></p>}
    </header>

    {selected&&canOpenCatalogue&&canShowSales&&<OwnRegisterTotals locale={locale} open={openOwnReport}
      status={ownReport} eventId={selected.id} workplaceId={selectedWorkplaceId} retryHref={ownReportHref} closeHref={salesRetryHref}
      salesBase={salesBase} receiptRequested={receiptRequested} receiptId={receiptId} receiptEvidence={receiptResult?.evidence??null} receiptUnavailable={receiptResult?.unavailable??false}/>}

    {canCountDrawer&&selected&&<OrdinaryDrawerCloseout key={selected.id+':'+(selectedWorkplaceId??'all')}
      scope={{eventId:selected.id,workplaceId:selectedWorkplaceId}} locale={locale} names={Object.fromEntries(workplaceNames)}/>}

    {closeoutScope&&selected&&<CashCloseoutCandidate scope={closeoutScope} locale={locale}
      label={selected.name+' · '+(workplaceNames.get(closeoutScope.workplaceId)??chrome.workplace)}/>}

    {integrationAccess.ok&&<ExternalServicesReadiness locale={locale} services={integrationServicesForWorkspace('sales',externalServicesReadiness(process.env))}/>}
    {isAdmin&&selected&&canShowSales&&<PlatformAiAssistant eventId={selected.id} contextKey="sales" contextLabel={labels[0]+' · '+selected.name}/>}

    {isAdmin&&selected&&canShowSales&&<section className="space-y-4 rounded-2xl border border-violet-500/30 p-4" data-tour="price-lists">
      <div><h2 className="text-xl font-black">{translateAppExtraUi('Prijslijsten',locale)}</h2><p className="text-sm text-muted-foreground">{priceListCopy.intro}</p></div>
      {!salesWorkplaces.length&&<p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">{priceListCopy.empty}</p>}
      <div className="grid gap-3 lg:grid-cols-3">{salesWorkplaces.map(workplace=>{
        const files=priceLists.files.filter(doc=>doc.workplaceId===workplace.id)
        return <article key={workplace.id} className="space-y-3 rounded-xl border p-3">
          <h3 className="font-black">{workplace.name}</h3>
          <PriceListRecoveryScope key={selected.id+workplace.id}>
          <div className="grid gap-3">
            <PriceListSaveForm key={selected.id+workplace.id} locale={locale}>
              <input type="hidden" name="event_id" value={selected.id}/>
              <input type="hidden" name="workplace_id" value={workplace.id}/>
              <input type="hidden" name="workplace_name" value={workplace.name}/>
              <label htmlFor={'sales-price-text-'+workplace.id} className="text-xs font-black uppercase tracking-wide text-muted-foreground">{priceListCopy.text}</label>
              <p id={'sales-price-text-help-'+workplace.id} className="text-sm text-muted-foreground">{priceListCopy.textHelp}</p>
              <textarea id={'sales-price-text-'+workplace.id} aria-describedby={'sales-price-text-help-'+workplace.id} name="price_list_text" required maxLength={12000} rows={6} className="rounded-lg border bg-background p-3"/>
              <button className="rounded-lg border border-violet-500 px-3 py-2 font-bold">{priceListCopy.save}</button>
            </PriceListSaveForm>
            <div className="text-center text-xs font-black uppercase text-muted-foreground">{priceListCopy.or}</div>
            <PriceListSaveForm key={selected.id+workplace.id} file locale={locale}>
              <input type="hidden" name="event_id" value={selected.id}/>
              <input type="hidden" name="workplace_id" value={workplace.id}/>
              <input type="hidden" name="workplace_name" value={workplace.name}/>
              <label htmlFor={'sales-price-file-'+workplace.id} className="text-xs font-black uppercase tracking-wide text-muted-foreground">{priceListCopy.file}</label>
              <p id={'sales-price-file-help-'+workplace.id} className="text-sm text-muted-foreground">{priceListCopy.fileHelp}</p>
              <input id={'sales-price-file-'+workplace.id} aria-describedby={'sales-price-file-help-'+workplace.id} name="document" type="file" required accept=".pdf,.docx,.pptx,.xlsx,.txt,.csv,.jpg,.jpeg,.png,.webp,application/pdf,text/plain,text/csv,image/jpeg,image/png,image/webp" className="rounded-lg border bg-background p-2"/>
              <button className="rounded-lg bg-violet-600 px-3 py-2 font-bold text-white">{priceListCopy.upload}</button>
            </PriceListSaveForm>
          </div>
          <SalesPriceListFiles key={selected.id+workplace.id} event={selected.id} workplace={workplace.id}
            initial={{complete:priceLists.complete,files}} locale={locale} openLabel={priceListCopy.open} removeLabel={priceListCopy.remove}/>
          </PriceListRecoveryScope>
        </article>
      })}</div>
    </section>}

    {!selected
      ? (!eventLoadError&&!unavailableEvent&&<p className="rounded-2xl border p-5 text-muted-foreground">{labels[4]}</p>)
      : canShowSales&&<>
        <section className="grid gap-3 md:grid-cols-3">
          <article className="rounded-2xl border p-5">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">{labels[2]}</p>
            <h2 className="mt-2 text-2xl font-black">{selected.name}</h2>{selectedWorkplaceId&&<p className="mt-1 text-sm font-semibold text-violet-400">{chrome.workplace}: {workplaceNames.get(selectedWorkplaceId)}</p>}
            <p className="mt-3 text-3xl font-black">{revenueTotals?money(revenueTotals.event):'—'}</p>
            <p className="text-sm text-muted-foreground">{sourceCopy.legacy}</p>
          </article>

          <article className="rounded-2xl border p-5">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">{chrome.merch}</p>
            <p className="mt-3 text-3xl font-black">{revenueTotals?money(revenueTotals.merch):'—'}</p>
            <p className="text-sm text-muted-foreground">{chrome.merchHelp}</p>
          </article>

          <article className="rounded-2xl border p-5">
            <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">{chrome.tokens}</p>
            <p className="mt-3 text-3xl font-black">{revenueTotals?money(revenueTotals.token):'—'}</p>
            <p className="text-sm text-muted-foreground">{chrome.tokensHelp}</p>
          </article>
        </section>

        <section className="rounded-2xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-black">{sourceCopy.revenue}</h2>
              <p className="text-sm text-muted-foreground">{chrome.cash} {revenueTotals?money(revenueTotals.cash):'—'} · {chrome.card} {revenueTotals?money(revenueTotals.card):'—'}</p>
            </div>
            {countLabel!==null&&<span data-sales-transaction-count className="rounded-full border px-3 py-2 text-sm font-bold">{countLabel}</span>}
          </div>

          {revenueTotals&&<div data-legacy-refund-breakdown className="mt-3 space-y-1">
            <dl className="grid gap-2 sm:grid-cols-3">
              {([['gross',revenueTotals.gross],['cash',revenueTotals.refundedCash],['card',revenueTotals.refundedCard]] as const).map(([kind,cents],index)=>
                <div key={kind}><dt className="text-sm text-muted-foreground">{refundCopy[index]}</dt><dd data-legacy-amount={kind} className="font-semibold">{money(cents)}</dd></div>)}
            </dl>
            <p className="text-sm text-muted-foreground">{refundCopy[3]}</p>
          </div>}

          {transactionLoadError&&<p role="alert" className="mt-3 rounded-xl border border-amber-500/40 p-3 text-sm text-amber-600">{salesCopy.transactionsRetry} {salesReadRetry}</p>}
          {!transactionLoadError&&!revenueComplete&&<p role="status" className="mt-3 rounded-xl border border-amber-500/40 p-3 text-sm text-amber-600">{transactionCount!==null&&transactionCount>MAX_REVENUE_TRANSACTIONS?salesCopy.large:salesCopy.unknown}</p>}

          {!transactions.length
            ? (revenueComplete&&<p className="mt-4 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{sourceCopy.empty}</p>)
            : <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs uppercase text-muted-foreground">
                      <th className="p-2">{timeLabel}</th>
                      <th className="p-2">{chrome.category}</th>
                      <th className="p-2">{chrome.description}</th>
                      <th className="p-2">{chrome.workplace}</th>
                      <th className="p-2">{chrome.payment}</th>
                      <th className="p-2 text-right">{chrome.amount}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map(tx=><tr key={tx.id} className="border-b last:border-0">
                      <td className="p-2"><time dateTime={tx.created_at}>{brusselsRecordedTime(tx.created_at,recordedLocale)}</time></td>
                      <td className="p-2">{tx.sale_category==='merch'?chrome.merch:chrome.tokens}</td>
                      <td className="p-2">{tx.product_name} × {tx.quantity}</td>
                      <td className="p-2">{workplaceNames.get(tx.workplace_id)||chrome.workplace}</td>
                      <td className="p-2">{tx.payment_method==='cash'?chrome.cash:tx.payment_method==='card'?chrome.card:tx.payment_method}</td>
                      <td className="p-2 text-right font-bold">{tx.total_cents===null?'—':money((tx.transaction_type==='refund'?-1:1)*Math.abs(tx.total_cents))}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>}
        </section>
      </>}
  </main>
}
