import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/actions/auth'
import { createClient } from '@/lib/supabase/crew-server'
import { EventDocumentsView, loadInventoryDocuments } from '@/components/crew/event-documents-panel'
import { PlatformAiAssistant } from '@/components/admin/platform-ai-assistant'
import { WorkplaceInventoryMaterials, type WorkplaceInventoryMaterial } from '@/components/crew/workplace-inventory-materials'
import { InventoryReturnReviews } from '@/components/crew/inventory-return-reviews'
import { confirmedReturnReviews } from '@/lib/crew/inventory-return-reviews'
import { requestUiLocale } from '@/lib/server-locale'
import { withRequestDeadline } from '@/lib/request-deadline'
import {confirmInventoryMaterialRows,joinInventoryWorkplaceEvents} from '@/lib/crew/inventory-event-join'
import {
  CatalogReadRetry,
  WorkplaceCatalogInventory,
} from '@/components/crew/workplace-catalog-inventory'

export const dynamic='force-dynamic'

type Workplace={
  id:string
  event_id:string
  name:string
  is_active:boolean
  events:{id:string;name:string;status:string;end_at:string}|null
}

export default async function InventoryPage({searchParams}:{searchParams?:Promise<{event?:string;workplace?:string}>}){
  const params=searchParams?await searchParams:{}
  const current=await getCurrentUser()
  if(!current)redirect('/login')
  const isAdmin=current.role==='admin'
  const isResponsible=current.role==='responsible_lead'
  const isStaff=current.role==='staff'
  if(!isAdmin&&!isResponsible&&!isStaff)redirect('/')
  const locale=await requestUiLocale()
  const receiptLocale=isAdmin&&current.realIsAdmin?locale:null

  const s=await createClient()

  const catalogReads=isAdmin?Promise.all([
    withRequestDeadline(3400,signal=>s.from('workplace_catalog')
      .select('id,name,description,sort_order,is_active,minimum_staff,target_staff,maximum_staff')
      .order('sort_order').order('name').abortSignal(signal)).catch(()=>null),
    withRequestDeadline(3400,signal=>s.from('workplace_catalog_items')
      .select('id,catalog_workplace_id,name,category,default_quantity,is_active')
      .order('category').order('name').abortSignal(signal)).catch(()=>null),
  ]):null
  const readInventory=<T,>(query:(signal:AbortSignal)=>PromiseLike<T>)=>
    withRequestDeadline(3400,query).catch(()=>null)
  let workplaceLoadError=false
  let allowedWorkplaces:string[]|null=null
  const managedScope=new Set<string>()
  if(!isAdmin){
    const [shifts,responsibility]=await Promise.all([
      readInventory(signal=>s.from('shifts').select('event_id,workplace_id').eq('user_id',current.id)
        .neq('status','cancelled').neq('response_status','declined').abortSignal(signal)),
      readInventory(signal=>s.from('responsible_assignments').select('event_id,workplace_id')
        .eq('user_id',current.id).abortSignal(signal)),
    ])
    const usable=(result:typeof shifts|typeof responsibility)=>
      result&&!result.error&&Array.isArray(result.data)?result.data:null
    const shiftRows=usable(shifts),responsibleRows=usable(responsibility)
    workplaceLoadError=!shiftRows||!responsibleRows
    if(isResponsible)for(const row of responsibleRows??[])managedScope.add(row.event_id+':'+row.workplace_id)
    allowedWorkplaces=[...new Set([
      ...(shiftRows||[]).map(row=>row.workplace_id),
      ...(responsibleRows||[]).map(row=>row.workplace_id),
    ])]
  }

  let workplaces:Workplace[]=[]
  if(isAdmin||allowedWorkplaces?.length){
    const result=await readInventory(signal=>{
      const query=s.from('workplaces').select('id,event_id,name,is_active').eq('is_active',true)
      return (allowedWorkplaces?query.in('id',allowedWorkplaces):query).order('name').abortSignal(signal)
    })
    if(result?.error||!Array.isArray(result?.data)){
      workplaceLoadError=true
    }else if(result.data.length){
      const ids=[...new Set(result.data.map(row=>row.event_id))]
      const events=await readInventory(signal=>s.from('events').select('id,name,status,end_at').in('id',ids).abortSignal(signal))
      if(events?.error||!Array.isArray(events?.data)){
        workplaceLoadError=true
      }else{
        const joined=joinInventoryWorkplaceEvents(result.data,events.data)
        workplaces=joined.rows
        workplaceLoadError=workplaceLoadError||joined.incomplete
      }
    }
  }

  const visible=workplaces
    .filter(workplace=>workplace.events&&workplace.events.status!=='archived')
    .sort((a,b)=>{
      const aSelected=(params.workplace&&a.id===params.workplace)||(params.event&&a.event_id===params.event)
      const bSelected=(params.workplace&&b.id===params.workplace)||(params.event&&b.event_id===params.event)
      return Number(bSelected)-Number(aSelected)||a.name.localeCompare(b.name,'nl')
    })
  const workplaceIds=visible.map(workplace=>workplace.id)
  const reviewWorkplaces=visible.filter(w=>isAdmin||isResponsible&&managedScope.has(w.event_id+':'+w.id))
  const reviewWorkplaceIds=new Set(reviewWorkplaces.map(w=>w.id))
  const [materialResult,documentPanels,catalog,returnResult]=await Promise.all([
    workplaceIds.length
    ? readInventory(signal=>s.from('inventory_items')
        .select('id,workplace_id,name,category,total_quantity,available_quantity,issued_quantity,damaged_quantity,missing_quantity,item_kind,asset_code,barcode,serial_number')
        .in('workplace_id',workplaceIds)
        .eq('is_active',true)
        .order('category')
        .order('name').abortSignal(signal))
    : {data:[],error:null},
    loadInventoryDocuments(visible),
    catalogReads,
    reviewWorkplaces.length
      ? readInventory(signal=>s.from('inventory_settlement_requests')
          .select('id,event_id,workplace_id,issue_id,user_id,condition,quantity,notes,status,inventory_issues(id,event_id,workplace_id,user_id,outstanding_quantity,inventory_items(name,workplace_id,event_id))',{count:'exact'})
          .in('workplace_id',[...reviewWorkplaceIds]).eq('status','pending').order('created_at').limit(200)
          .retry(false).abortSignal(signal))
      : {data:[],count:0,error:null},
  ])
  const catalogLoadError=catalog?.some(result=>result?.error||!Array.isArray(result?.data))
  const materialRows=materialResult?.error?null:confirmInventoryMaterialRows(materialResult?.data,workplaceIds)
  const materialLoadError=materialRows===null
  const materials=(materialRows??[]) as WorkplaceInventoryMaterial[]
  const returns=confirmedReturnReviews(returnResult,reviewWorkplaces)


  return <main className="space-y-6 p-4 pb-28 md:p-8">
    <div>
      <p className="text-xs font-black uppercase tracking-[0.2em] text-violet-400">WERKPLEKINVENTARIS</p>
      <h1 className="text-3xl font-black">Inventaris</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {isAdmin
          ? 'Beheer standaardwerkplekken vooraf en eventinventaris per werkplek.'
          : 'Bekijk de inventaris en informatie van je toegewezen werkplek.'}
      </p>
      {receiptLocale&&<Link prefetch={false} href="/admin/management/inventory#inventory-receipts"
        className="mt-3 inline-flex rounded-xl border px-3 py-2 text-sm font-semibold text-violet-400 focus-visible:outline focus-visible:outline-2">
        {({nl:'Aankopen ontvangen',fr:'Réceptionner les achats',en:'Receive purchases',de:'Einkäufe übernehmen'} as const)[receiptLocale]}
      </Link>}
    </div>


    {workplaceLoadError&&<CatalogReadRetry section="workplaces" description="Eventwerkplekken konden tijdelijk niet volledig worden geladen."/>}
    {materialLoadError&&<CatalogReadRetry section="materials" description="Materialen konden tijdelijk niet volledig worden geladen."/>}

    {isAdmin&&<PlatformAiAssistant contextKey="inventory" contextLabel="Inventory"/>}
    {catalog&&(catalogLoadError
      ?<CatalogReadRetry description="Standaardinventaris kon tijdelijk niet volledig worden geladen. Vernieuw de pagina om opnieuw te proberen."/>
      :<WorkplaceCatalogInventory locale={locale} workplaces={catalog[0]?.data??[]} items={catalog[1]?.data??[]}/>)}

    {!workplaceLoadError&&!visible.length&&<p className="rounded-2xl border p-5 text-muted-foreground">
      {isAdmin
        ? 'Nog geen evenementwerkplekken. De standaardwerkplekken hierboven blijven altijd beschikbaar en worden automatisch naar nieuwe evenementen gekopieerd.'
        : 'Geen toegewezen werkplek met inventaris beschikbaar.'}
    </p>}

    {visible.map(workplace=><section id={'inventory-'+workplace.id} key={workplace.id} className={'space-y-4 rounded-3xl border p-4 md:p-5 '+(params.workplace===workplace.id?'border-violet-500/70 ring-1 ring-violet-500/20':'')}>
      <div>
        <h2 className="text-2xl font-black">{workplace.name}</h2>
        <p className="text-sm text-muted-foreground">{workplace.events?.name}</p>
      </div>

      {!materialLoadError&&<WorkplaceInventoryMaterials
        workplaceId={workplace.id}
        workplaceName={workplace.name}
        materials={materials.filter(item=>item.workplace_id===workplace.id)}
        isAdmin={isAdmin}
        isResponsible={isResponsible}
        locale={locale}
      />}

      {reviewWorkplaceIds.has(workplace.id)&&<InventoryReturnReviews locale={locale}
        rows={returns?.filter(row=>row.workplace_id===workplace.id)??null}/>}

      <EventDocumentsView
        loaded={documentPanels.get(workplace.id)!}
        eventId={workplace.event_id}
        workplaceId={workplace.id}
        canManage={isAdmin}
        allowEventWide={false}
        showTextEntry={isAdmin}
        workplaceOptions={[{id:workplace.id,label:workplace.name}]}
      />
    </section>)}

  </main>
}
