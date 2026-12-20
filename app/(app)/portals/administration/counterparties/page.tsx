import {companionCounterpartyPath,counterpartySaveModeField,counterpartyWorkspaceField,counterpartyWorkspacePath,wantsAdminCounterparties,wantsInlineCounterpartySave} from "@/lib/administration/counterparty-workspace"
import {eventArtistContactFormScope,eventArtistId,eventArtistWorkspacePath,eventArtistContextField} from "@/lib/events/event-artist-workspace"
import {confirmPlatformInsert,confirmPlatformRow,PlatformOperationFailure,platformOperationCopy} from "@/lib/administration/platform-operation-receipts"
import {administrationPageAccess} from "@/lib/administration/page-access"
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import {withRequestDeadline} from "@/lib/request-deadline"
import {listPage,escapeLikeSearch} from "@/lib/list-query"
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requestUiLocale } from '@/lib/server-locale'
import {translateRuntimeUi} from '@/lib/ui-translation-runtime'
import {ConfirmedWriteForm} from "@/components/crew/task-create-form"
import {BillingAddressFields} from "@/components/administration/billing-address-fields"

const translations = {
 nl:{title:'Klanten en leveranciers',new:'Nieuwe relatie',name:'Naam',kind:'Type',customer:'Klant',supplier:'Leverancier',both:'Beide',vat:'Btw-nummer',enterprise:'Ondernemingsnummer',email:'E-mail',save:'Opslaan',search:'Zoek relaties',searchButton:'Zoeken',allKinds:'Alle types',previous:'Vorige',next:'Volgende',page:'Pagina',clear:'Wis filter',edit:'Relatie bewerken',update:'Wijzigingen opslaan',empty:'Nog geen relaties.',error:'Opslaan of laden mislukt.',back:'Administratie'},
 fr:{title:'Clients et fournisseurs',new:'Nouveau contact',name:'Nom',kind:'Type',customer:'Client',supplier:'Fournisseur',both:'Les deux',vat:'Numéro TVA',enterprise:'Numéro d’entreprise',email:'E-mail',save:'Enregistrer',search:'Rechercher des contacts',searchButton:'Rechercher',allKinds:'Tous les types',previous:'Précédent',next:'Suivant',page:'Page',clear:'Effacer le filtre',edit:'Modifier le contact',update:'Enregistrer les modifications',empty:'Aucun contact.',error:'Échec de l’enregistrement ou du chargement.',back:'Administration'},
 en:{title:'Customers and suppliers',new:'New counterparty',name:'Name',kind:'Type',customer:'Customer',supplier:'Supplier',both:'Both',vat:'VAT number',enterprise:'Enterprise number',email:'Email',save:'Save',search:'Search counterparties',searchButton:'Search',allKinds:'All types',previous:'Previous',next:'Next',page:'Page',clear:'Clear filter',edit:'Edit counterparty',update:'Save changes',empty:'No counterparties yet.',error:'Could not save or load.',back:'Administration'},
 de:{title:'Kunden und Lieferanten',new:'Neuer Kontakt',name:'Name',kind:'Typ',customer:'Kunde',supplier:'Lieferant',both:'Beides',vat:'USt-IdNr.',enterprise:'Unternehmensnummer',email:'E-Mail',save:'Speichern',search:'Kontakte suchen',searchButton:'Suchen',allKinds:'Alle Typen',previous:'Zurück',next:'Weiter',page:'Seite',clear:'Filter löschen',edit:'Kontakt bearbeiten',update:'Änderungen speichern',empty:'Noch keine Kontakte.',error:'Speichern oder Laden fehlgeschlagen.',back:'Verwaltung'},
} as const

const numberHints={
 nl:{vat:'Optioneel. Gebruik het btw-nummer met landcode, bijvoorbeeld BE 0xxx.xxx.xxx.',enterprise:'Optioneel. Gebruik het registratienummer van de onderneming, bijvoorbeeld 0xxx.xxx.xxx in België.'},
 en:{vat:'Optional. Use the VAT number with its country prefix, for example BE 0xxx.xxx.xxx.',enterprise:'Optional. Use the company registration number, for example 0xxx.xxx.xxx in Belgium.'},
 fr:{vat:'Facultatif. Indiquez le numéro de TVA avec le préfixe du pays, par exemple BE 0xxx.xxx.xxx.',enterprise:'Facultatif. Indiquez le numéro d’immatriculation de l’entreprise, par exemple 0xxx.xxx.xxx en Belgique.'},
 de:{vat:'Optional. Gib die USt-IdNr. mit Länderpräfix an, z. B. BE 0xxx.xxx.xxx.',enterprise:'Optional. Gib die Registrierungsnummer des Unternehmens an, z. B. 0xxx.xxx.xxx in Belgien.'},
} as const

function CounterpartyNumberFields({locale,mode,values}:{locale:keyof typeof translations;mode:'create'|'edit';values?:{vat_number:string|null;enterprise_number:string|null}}){
 const t=translations[locale],hint=numberHints[locale]
 return <>{(['vat','enterprise'] as const).map(key=>{
  const id='counterparty-'+mode+'-'+key
  const name=key==='vat'?'vat_number':'enterprise_number'
  return <div key={key} className="text-sm">
   <label htmlFor={id}>{t[key]}</label>
   <input id={id} name={name} maxLength={40} defaultValue={values?.[name]??''} aria-describedby={id+'-hint'} className="mt-1 block w-full rounded-lg border bg-background p-3"/>
   <p id={id+'-hint'} className="mt-1 text-muted-foreground">{hint[key]}</p>
  </div>
 })}</>
}

async function authorizedClient(scope:ReturnType<typeof eventArtistContactFormScope>,adminTool=false){
 const access=await administrationPageAccess()
 if(!access.ok){
  if(access.status===503)throw Error("Administration access temporarily unavailable")
  redirect(adminTool?(access.status===401?"/login":"/unauthorized"):(access.status===401?"/login/administration":"/portals"))
 }
 if(adminTool&&(access.user.role!=="admin"||access.user.account_blocked||(!access.user.isOwner&&(!access.user.realIsAdmin||!access.user.approved))))redirect("/unauthorized")
 if(scope&&!access.user.realIsAdmin&&!access.user.isOwner)throw new Error("Admin event workspace required")
 return access.db
}
async function confirmBookingScope(db:Awaited<ReturnType<typeof authorizedClient>>,scope:ReturnType<typeof eventArtistContactFormScope>){
 if(!scope)return
 const {data,error}=await withRequestDeadline(3500,signal=>db.from('admin_artist_bookings').select('id,event_id')
  .eq('id',scope.bookingId).eq('event_id',scope.eventId).retry(false).abortSignal(signal).maybeSingle())
 if(error!==null||data?.id!==scope.bookingId||data.event_id!==scope.eventId)throw Error('Booking not found in this event')
}

function checkedBillingAddress(fd:FormData){
 const street_address=String(fd.get('street_address')??'').trim()
 const postal_code=String(fd.get('postal_code')??'').trim()
 const city=String(fd.get('city')??'').trim()
 const country_code=String(fd.get('country_code')??'').trim().toUpperCase()
 if(street_address.length>300||postal_code.length>32||city.length>120||(country_code&&!/^[A-Z]{2}$/.test(country_code))||/[\u0000-\u001f]/.test(street_address+postal_code+city))return null
 return {street_address:street_address||null,postal_code:postal_code||null,city:city||null,country_code:country_code||null}
}
async function addCounterparty(formData:FormData) {
 'use server'
 const scope=eventArtistContactFormScope(formData)
 const db = await authorizedClient(scope,wantsAdminCounterparties(formData))
 const target=scope?eventArtistWorkspacePath(scope.eventId,{view:"contacts",bookingId:scope.bookingId}):counterpartyWorkspacePath(wantsAdminCounterparties(formData))
 const onError=target+(scope?"&":"?")+"error=1"
 const inline=wantsInlineCounterpartySave(formData)
 const invalid=()=>inline?{code:"platform_operation_rejected"}:redirect(onError)
 const name = String(formData.get('name') ?? '').trim()
 const kind = String(formData.get('kind') ?? '')
 const vat_number = String(formData.get('vat_number') ?? '').trim()
 const enterprise_number = String(formData.get('enterprise_number') ?? '').trim()
 const email = String(formData.get('email') ?? '').trim()
 const billing=checkedBillingAddress(formData)
 if (!billing)return invalid()
 if (!name || name.length>200 || vat_number.length>40 || enterprise_number.length>40 || email.length>254 || !['customer','supplier','both'].includes(kind) || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return invalid()
 try{
  await confirmBookingScope(db,scope)
  await confirmPlatformInsert((id,signal)=>db.from('admin_counterparties').insert({id,name,kind,vat_number:vat_number||null,enterprise_number:enterprise_number||null,email:email||null,...billing})
   .select('id').retry(false).abortSignal(signal).maybeSingle())
 }catch(error){
  if(inline)return {code:error instanceof PlatformOperationFailure&&error.kind==='rejected'?'platform_operation_rejected':'counterparty_unconfirmed'}
  redirect(error instanceof PlatformOperationFailure&&error.kind==='unknown'?onError.replace(/=1$/,'=unconfirmed'):onError)
 }
 revalidatePath('/portals/administration/counterparties')
 revalidatePath(companionCounterpartyPath)
 if(inline)return {saved:true}
 redirect(target)
}


function counterpartyReturnPath(formData:FormData,scope:ReturnType<typeof eventArtistContactFormScope>){
 const q=String(formData.get('return_q')??'').trim().slice(0,100)
 const kind=String(formData.get('return_kind')??'')
 const rawPage=String(formData.get('return_page')??'')
 const page=listPage(rawPage,100000)
 const params=new URLSearchParams({...(q?{q}:{}),...(['customer','supplier','both'].includes(kind)?{kind}:{}),...(page>1?{page:String(page)}:{})})
 const target=scope?eventArtistWorkspacePath(scope.eventId,{view:'contacts',bookingId:scope.bookingId}):counterpartyWorkspacePath(wantsAdminCounterparties(formData))
 return target+(params.size?(scope?'&':'?')+params.toString():'')
}

async function updateCounterparty(formData:FormData) {
 'use server'
 const scope=eventArtistContactFormScope(formData)
 const db = await authorizedClient(scope,wantsAdminCounterparties(formData))
 const returnPath=counterpartyReturnPath(formData,scope)
 const inline=wantsInlineCounterpartySave(formData)
 const invalid=()=>inline?{code:"platform_operation_rejected"}:redirect(returnPath+(returnPath.includes('?')?'&':'?')+'error=1')
 const id = String(formData.get('id') ?? '')
 const name = String(formData.get('name') ?? '').trim()
 const kind = String(formData.get('kind') ?? '')
 const vat_number = String(formData.get('vat_number') ?? '').trim()
 const enterprise_number = String(formData.get('enterprise_number') ?? '').trim()
 const email = String(formData.get('email') ?? '').trim()
 const billing=checkedBillingAddress(formData)
 if (!billing)return invalid()
 if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || !name || name.length>200 || !['customer','supplier','both'].includes(kind) || vat_number.length>40 || enterprise_number.length>40 || email.length>254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return invalid()
 try{
  await confirmBookingScope(db,scope)
  await confirmPlatformRow(id.toLowerCase(),(rowId,signal)=>db.from('admin_counterparties').update({name,kind,vat_number:vat_number||null,enterprise_number:enterprise_number||null,email:email||null,...billing}).eq('id',rowId)
   .select('id').retry(false).abortSignal(signal).maybeSingle())
 }catch(error){
  if(inline)return {code:error instanceof PlatformOperationFailure&&error.kind==='rejected'?'platform_operation_rejected':'counterparty_unconfirmed'}
  redirect(returnPath+(returnPath.includes('?')?'&':'?')+'error='+(error instanceof PlatformOperationFailure&&error.kind==='unknown'?'unconfirmed':'1'))
 }
 revalidatePath('/portals/administration/counterparties')
 revalidatePath(companionCounterpartyPath)
 if(inline)return {saved:true}
 redirect(returnPath)
}

export const dynamic = 'force-dynamic'
export default async function CounterpartiesPage({params:actorScope,searchParams,adminTool=false}:{params?:Promise<{adminArtistEvent?:string;artistBooking?:string}>;searchParams:Promise<{error?:string;edit?:string;q?:string;kind?:string;page?:string}>;adminTool?:boolean}) {
 const access=await administrationPageAccess()
 if(!access.ok){
  if(access.status===503)return <AdministrationUnavailable locale={await requestUiLocale()}/>
  redirect(adminTool?(access.status===401?"/login":"/unauthorized"):(access.status===401?"/login/administration":"/portals"))
 }
 if(adminTool&&(access.user.role!=="admin"||access.user.account_blocked||(!access.user.isOwner&&(!access.user.realIsAdmin||!access.user.approved))))redirect("/unauthorized")
 const scoped=await actorScope
 const event=eventArtistId(scoped?.adminArtistEvent),booking=eventArtistId(scoped?.artistBooking)
 const scope=event&&booking?{event,booking}:null
 if(scope&&!access.user.realIsAdmin&&!access.user.isOwner)redirect('/events')
 const root=scope?eventArtistWorkspacePath(scope.event,{view:'contacts',bookingId:scope.booking}):counterpartyWorkspacePath(adminTool)
 const context=scope?<><input type="hidden" name={eventArtistContextField} value={scope.event}/><input type="hidden" name="admin_artist_booking" value={scope.booking}/></>:adminTool?<input type="hidden" name={counterpartyWorkspaceField} value="admin"/>:null
 const {db}=access
 const locale = await requestUiLocale()
 const t = translations[locale]
 const writeCopy={
  nl:['Relatie opgeslagen.','Controleer de lijst met relaties'],
  fr:['Contact enregistré.','Vérifier la liste des contacts'],
  en:['Counterparty saved.','Check the counterparty list'],
  de:['Kontakt gespeichert.','Kontaktliste prüfen'],
 }[locale]
 const writeMessages={...platformOperationCopy(locale),saved:writeCopy[0],refresh:writeCopy[1]}
 const submitClass='rounded-lg bg-violet-600 p-3 font-semibold text-white'
 const params = await searchParams
 const query=typeof params.q==='string'?params.q.trim().slice(0,100):''
 const kindFilter=['customer','supplier','both'].includes(params.kind??'')?params.kind:''
 const escapedQuery=escapeLikeSearch(query)
 let listQuery=db.from('admin_counterparties').select('id,name,kind,vat_number,enterprise_number,email')
 if(query)listQuery=listQuery.ilike('name',`%${escapedQuery}%`)
 if(kindFilter)listQuery=listQuery.eq('kind',kindFilter)
 const pageSize=50
 const requestedPage=listPage(params.page)
 const page=Math.min(requestedPage,100000)
 const offset=(page-1)*pageSize
 const selectedId=typeof params.edit==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.edit)?params.edit.toLowerCase():null
 const [listing,selected]=await Promise.all([
  withRequestDeadline(6500,signal=>listQuery.order('name').order('id').range(offset,offset+pageSize).retry(false).abortSignal(signal)).catch(()=>null),
  selectedId?withRequestDeadline(6500,signal=>db.from('admin_counterparties').select('id,name,kind,vat_number,enterprise_number,email,street_address,postal_code,city,country_code').eq('id',selectedId).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null):null,
 ])
 const validContact=(row:unknown)=>Boolean(row&&typeof row==='object'&&'id' in row&&Boolean(eventArtistId(row.id))&&
  'name' in row&&typeof row.name==='string'&&row.name.trim()&&'kind' in row&&['customer','supplier','both'].includes(String(row.kind)))
 const data=listing?.data
 const error=listing?.error!==null||!Array.isArray(data)||!data.every(validContact)||
  new Set(data.map(row=>row.id.toLowerCase())).size!==data.length
 const hasNext=(data?.length??0)>pageSize
 const rows=error?[]:data?.slice(0,pageSize)
 const pageHref=(target:number)=>root+(scope?'&':'?')+new URLSearchParams({...(query?{q:query}:{}),...(kindFilter?{kind:kindFilter}:{}),page:String(target)}).toString()
 const editHref=(id:string)=>root+(scope?'&':'?')+new URLSearchParams({...(query?{q:query}:{}),...(kindFilter?{kind:kindFilter}:{}),...(page>1?{page:String(page)}:{}),edit:id}).toString()
 const selectedData=selected?.data
 const invalidEditFields=selectedData!=null&&[
  selectedData.vat_number,selectedData.enterprise_number,selectedData.email,
  selectedData.street_address,selectedData.postal_code,selectedData.city,selectedData.country_code,
 ].some(value=>value!=null&&typeof value!=='string')
 const selectedError=Boolean(selectedId&&(selected?.error!==null||invalidEditFields||
  (selectedData!==null&&(!validContact(selectedData)||selectedData?.id!==selectedId))))
 const unavailableCopy={
  nl:{list:'Relaties konden niet worden geladen.',record:'De gekozen relatie kon niet worden geladen.',missing:'Deze relatie is niet meer beschikbaar.',back:'Terug naar de lijst'},
  fr:{list:'Impossible de charger les contacts.',record:'Impossible de charger le contact sélectionné.',missing:'Ce contact n’est plus disponible.',back:'Retour à la liste'},
  en:{list:'Could not load counterparties.',record:'Could not load the selected counterparty.',missing:'This counterparty is no longer available.',back:'Back to the list'},
  de:{list:'Kontakte konnten nicht geladen werden.',record:'Der ausgewählte Kontakt konnte nicht geladen werden.',missing:'Dieser Kontakt ist nicht mehr verfügbar.',back:'Zurück zur Liste'},
 }[locale]
 const readState=(kind:'list'|'record'|'missing')=><div data-counterparty-read-state={kind} data-no-translate className="space-y-2 rounded-xl border p-3">
  <p role={kind==='missing'?'status':'alert'}>{unavailableCopy[kind]}</p>
  <a href={kind==='missing'?pageHref(page):''} className="inline-flex rounded-lg border px-3 py-2 text-sm font-semibold">{kind==='missing'?unavailableCopy.back:translateRuntimeUi('Opnieuw proberen',locale)}</a>
 </div>
 return <main className="mx-auto max-w-5xl space-y-6 p-4 pb-28 md:p-8">
  <Link href={scope?eventArtistWorkspacePath(scope.event,{view:"booking",bookingId:scope.booking}):adminTool?"/admin":"/portals/administration"} className="text-violet-400">← {scope?({nl:'Terug naar boeking',fr:'Retour à la réservation',en:'Back to booking',de:'Zurück zur Buchung'} as const)[locale]:adminTool?"Admin":t.back}</Link>
  <h1 className="text-3xl font-bold">{t.title}</h1>
  <form key={kindFilter+":"+query} method="get" action={scope?`/events/${scope.event}/command`:root} role="search" className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4">
   {scope&&<><input type="hidden" name="artists" value="contacts"/><input type="hidden" name="booking" value={scope.booking}/></>}
   <label className="min-w-0 flex-1 text-sm">{t.search}<input type="search" name="q" maxLength={100} defaultValue={query} className="mt-1 block w-full rounded-lg border bg-background p-3"/></label>
   <label className="text-sm">{t.kind}<select name="kind" defaultValue={kindFilter} className="mt-1 block rounded-lg border bg-background p-3"><option value="">{t.allKinds}</option><option value="customer">{t.customer}</option><option value="supplier">{t.supplier}</option><option value="both">{t.both}</option></select></label>
   <button type="submit" className="rounded-lg bg-violet-600 px-4 py-3 font-semibold text-white">{t.searchButton}</button>
   {(query||kindFilter)&&<Link href={root} className="rounded-lg border px-4 py-3 text-sm">{t.clear}</Link>}
  </form>
  <section className="rounded-2xl border bg-card p-5">
   <h2 className="mb-4 font-semibold">{t.new}</h2>
   <ConfirmedWriteForm createAction={addCounterparty} className="grid gap-3 sm:grid-cols-2" submitLabel={t.save} submitClassName={submitClass} messages={writeMessages} timeoutMs={15_000}>
    <input type="hidden" name={counterpartySaveModeField} value="inline"/>
    {context}
    <label className="text-sm">{t.name}<input required name="name" maxLength={200} className="mt-1 block w-full rounded-lg border bg-background p-3"/></label>
    <label className="text-sm">{t.kind}<select name="kind" className="mt-1 block w-full rounded-lg border bg-background p-3"><option value="customer">{t.customer}</option><option value="supplier">{t.supplier}</option><option value="both">{t.both}</option></select></label>
    <CounterpartyNumberFields locale={locale} mode="create"/>
    <label className="text-sm sm:col-span-2">{t.email}<input type="email" name="email" maxLength={254} className="mt-1 block w-full rounded-lg border bg-background p-3"/></label>
    <BillingAddressFields locale={locale}/>
   </ConfirmedWriteForm>
   {(params.error==='1'||params.error==='unconfirmed') && <p role="alert" className="mt-3 text-red-400">{params.error==='unconfirmed'?platformOperationCopy(locale).unknown:t.error}</p>}
  </section>
  {selectedError?readState('record'):selectedId&&!selected?.data?readState('missing'):null}
  {!selectedError&&selected?.data&&<section className="rounded-2xl border bg-card p-5">
   <h2 className="mb-4 font-semibold">{t.edit}: {selected.data.name}</h2>
   <ConfirmedWriteForm key={selected.data.id} createAction={updateCounterparty} className="grid gap-3 sm:grid-cols-2" submitLabel={t.update} submitClassName={submitClass} messages={writeMessages} timeoutMs={15_000} keepValues>
    <input type="hidden" name={counterpartySaveModeField} value="inline"/>
    {context}
    <input type="hidden" name="id" value={selected.data.id}/>
    <input type="hidden" name="return_q" value={query}/><input type="hidden" name="return_kind" value={kindFilter}/><input type="hidden" name="return_page" value={page}/>
    <label className="text-sm">{t.name}<input required name="name" maxLength={200} defaultValue={selected.data.name} className="mt-1 block w-full rounded-lg border bg-background p-3"/></label>
    <label className="text-sm">{t.kind}<select name="kind" defaultValue={selected.data.kind} className="mt-1 block w-full rounded-lg border bg-background p-3"><option value="customer">{t.customer}</option><option value="supplier">{t.supplier}</option><option value="both">{t.both}</option></select></label>
    <CounterpartyNumberFields locale={locale} mode="edit" values={selected.data}/>
    <label className="text-sm sm:col-span-2">{t.email}<input type="email" name="email" maxLength={254} defaultValue={selected.data.email??''} className="mt-1 block w-full rounded-lg border bg-background p-3"/></label>
    <BillingAddressFields locale={locale} defaults={{street_address:selected.data.street_address,postal_code:selected.data.postal_code,city:selected.data.city,country_code:selected.data.country_code}}/>
   </ConfirmedWriteForm>
  </section>}
  <section className="rounded-2xl border bg-card p-5">
   {error ? readState('list') : !rows?.length ? <p className="text-muted-foreground">{t.empty}</p> : <div className="space-y-3">{rows.map(item=><article key={item.id} className="border-b pb-3"><div className="flex items-center justify-between gap-3"><p className="font-semibold">{item.name}</p><Link href={editHref(item.id)} className="rounded-lg border px-3 py-2 text-sm text-violet-400">{t.edit}</Link></div><p className="text-sm text-muted-foreground">{item.kind} · {[item.vat_number,item.enterprise_number,item.email].filter(Boolean).join(' · ')}</p></article>)}</div>}
  </section>
  {!error&&(page>1||hasNext)&&<nav aria-label={t.page} className="flex items-center justify-between gap-3 rounded-xl border p-3"><span className="text-sm">{t.page} {page}</span><div className="flex gap-2">{page>1&&<Link href={pageHref(page-1)} className="rounded-lg border px-3 py-2 text-sm">{t.previous}</Link>}{hasNext&&<Link href={pageHref(page+1)} className="rounded-lg border px-3 py-2 text-sm">{t.next}</Link>}</div></nav>}
 </main>
}
