import {
  syncCatalogToEvent,
  updateCatalogItem,
  updateCatalogWorkplace,
} from '@/lib/actions/workplace-catalog'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {WorkplaceCatalogCreateForm} from './workplace-catalog-create-form'

export type CatalogWorkplace={
  id:string
  name:string
  description:string|null
  sort_order:number
  is_active:boolean
  minimum_staff:number
  target_staff:number
  maximum_staff:number|null
}

export type CatalogItem={
  id:string
  catalog_workplace_id:string
  name:string
  category:string|null
  default_quantity:number
  is_active:boolean
}

const field='w-full min-w-0 rounded-lg border bg-background p-2 text-base'

export function CatalogNumberField({id,name,label,help,defaultValue,max=10000}:{
  id:string
  name:string
  label:string
  help:string
  defaultValue:number|''
  max?:number
}){
  return <div className="grid min-w-0 content-start gap-1">
    <label htmlFor={id} className="text-sm font-semibold">{label}</label>
    <input id={id} name={name} type="number" min="0" max={max} defaultValue={defaultValue} aria-describedby={id+'-help'} className={field}/>
    <p id={id+'-help'} className="text-xs leading-snug text-muted-foreground">{help}</p>
  </div>
}

function WorkplaceFields({workplace}:{workplace?:CatalogWorkplace}){
  const prefix=workplace?'catalog-workplace-'+workplace.id:'catalog-workplace-new'
  return <>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Werkpleknaam
      <input name="name" required maxLength={200} defaultValue={workplace?.name} className={field}/>
    </label>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Omschrijving (optioneel)
      <input name="description" maxLength={1000} defaultValue={workplace?.description??''} className={field}/>
    </label>
    <CatalogNumberField id={prefix+'-order'} name="sort_order" label="Volgorde" help="Lagere nummers staan hoger in de lijst." defaultValue={workplace?.sort_order??0}/>
    <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      <CatalogNumberField id={prefix+'-minimum'} name="minimum_staff" label="Minimumbezetting" help="Hoeveel mensen er minstens nodig zijn. 0 betekent geen minimum." defaultValue={workplace?.minimum_staff??0}/>
      <CatalogNumberField id={prefix+'-target'} name="target_staff" label="Doelbezetting" help="Het gewenste aantal mensen, minstens gelijk aan het minimum." defaultValue={workplace?.target_staff??0}/>
      <CatalogNumberField id={prefix+'-maximum'} name="maximum_staff" label="Maximumbezetting" help="Hoogstens dit aantal, niet lager dan het doel. Laat leeg voor geen limiet." defaultValue={workplace?.maximum_staff??''}/>
    </div>
  </>
}

function EquipmentFields({prefix,item}:{prefix:string;item?:CatalogItem}){
  return <>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Materiaalnaam
      <input name="name" required maxLength={200} defaultValue={item?.name} className={field}/>
    </label>
    <label className="grid min-w-0 gap-1 text-sm font-semibold">Categorie (optioneel)
      <input name="category" maxLength={120} defaultValue={item?.category??''} className={field}/>
    </label>
    <CatalogNumberField id={prefix+'-quantity'} name="quantity" max={100000} label="Standaardaantal" help="Aantal stuks dat nieuwe evenementen standaard meekrijgen." defaultValue={item?.default_quantity??1}/>
  </>
}

export function CatalogReadRetry({description,section='catalog'}:{description:string;section?:'catalog'|'workplaces'|'materials'}){
  return <section data-catalog-read-retry={section==='catalog'?true:undefined} data-inventory-read-retry={section} className="space-y-2 rounded-xl border p-4">
    <p role="status">{description}</p>
    <a href="" className="inline-flex rounded-lg border px-3 py-2 font-semibold">Opnieuw proberen</a>
  </section>
}

export function WorkplaceCatalogInventory({
  workplaces,
  items,
  locale='nl',
}:{
  workplaces:CatalogWorkplace[]
  items:CatalogItem[]
  locale?:SupportedUiLocale
}){
  return <section className="space-y-4 rounded-3xl border border-violet-500/30 p-4 md:p-5">
    <div>
      <p className="text-xs font-black uppercase tracking-[0.2em] text-violet-400">MASTERINVENTARIS</p>
      <h2 className="text-2xl font-black">Standaardwerkplekken & pre-event inventaris</h2>
      <p className="mt-1 text-sm text-muted-foreground">Deze lijst bestaat altijd, ook zonder evenement. Nieuwe evenementen krijgen deze actieve werkplekken en materialen automatisch mee.</p>
    </div>

    <form action={syncCatalogToEvent} data-catalog-retry>
      <input type="hidden" name="catalog_sync_scope" value="future"/>
      <button className="rounded-lg border px-3 py-2 font-semibold">OPNIEUW SYNCHRONISEREN</button>
    </form>

    <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Nieuwe standaardwerkplek toevoegen</summary>
      <WorkplaceCatalogCreateForm locale={locale}>
        <WorkplaceFields/>
        <button className="rounded-lg bg-violet-600 px-4 py-3 font-bold text-white">STANDAARDWERKPLEK TOEVOEGEN</button>
      </WorkplaceCatalogCreateForm>
    </details>

    {!workplaces.length&&<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Nog geen standaardwerkplekken. Voeg ze hier één keer toe; daarna blijven ze permanent beschikbaar voor inventaris en toekomstige evenementen.</p>}

    <div className="grid gap-4 lg:grid-cols-2">{workplaces.map(workplace=>{
      const workplaceItems=items.filter(item=>item.catalog_workplace_id===workplace.id)
      return <article key={workplace.id} className="space-y-3 rounded-2xl border p-4">
        <div className="flex items-start justify-between gap-3">
          <div data-no-translate translate="no" className="min-w-0 break-words"><h3 className="text-xl font-black">{workplace.name}</h3>{workplace.description&&<p className="text-sm text-muted-foreground">{workplace.description}</p>}</div>
          <span className="rounded-full border px-2 py-1 text-xs font-black">{workplace.is_active?'ACTIEF':'INACTIEF'}</span>
        </div>

        <details className="rounded-xl border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Werkplekinstellingen</summary>
          <form action={updateCatalogWorkplace} className="mt-3 grid gap-3">
            <input type="hidden" name="workplace_id" value={workplace.id}/>
            <WorkplaceFields workplace={workplace}/>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={workplace.is_active}/> Actief</label>
            <button className="rounded-lg border px-3 py-2 font-bold">WERKPLEK OPSLAAN</button>
          </form>
        </details>

        <details className="rounded-xl border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Materiaal toevoegen</summary>
          <WorkplaceCatalogCreateForm locale={locale} material>
            <input type="hidden" name="workplace_id" value={workplace.id}/>
            <EquipmentFields prefix={'catalog-equipment-new-'+workplace.id}/>
            <button className="rounded-lg bg-violet-600 px-3 py-2 font-bold text-white">MATERIAAL TOEVOEGEN</button>
          </WorkplaceCatalogCreateForm>
        </details>

        {!workplaceItems.length?<p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">Nog geen standaardmateriaal voor deze werkplek.</p>:<div className="space-y-2">
          {workplaceItems.map(item=><form key={item.id} action={updateCatalogItem} className="grid gap-3 rounded-xl border p-3">
            <input type="hidden" name="item_id" value={item.id}/>
            <EquipmentFields prefix={'catalog-equipment-'+item.id} item={item}/>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={item.is_active}/> Actief in nieuwe evenementen</label>
              <button className="rounded-lg border px-3 py-2 text-sm font-bold">MATERIAAL OPSLAAN</button>
            </div>
          </form>)}
        </div>}
      </article>
    })}</div>
  </section>
}
