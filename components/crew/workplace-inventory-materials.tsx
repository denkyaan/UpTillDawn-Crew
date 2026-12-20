import type {ReactNode} from 'react'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {ConfirmedWriteForm} from '@/components/crew/task-create-form'
import {inventoryAccessUnavailableCopy,inventoryWriteUnconfirmedCopy} from '@/lib/crew/inventory-write-receipt'
import {materialFieldCopy} from '@/lib/workplace-material-field-copy'
import {
  createInventoryItem,
  updateInventoryAssetDetails,
  reportWorkplaceInventoryCondition,
  restockInventoryItem,
  restoreInventoryQuantity,
} from '@/lib/actions/uptilldawn'

const assetWriteCopy={
 nl:['ASSETGEGEVENS OPSLAAN','Assetgegevens opgeslagen.','Inventaris opnieuw laden'],
 fr:['ENREGISTRER L’ACTIF','Informations de l’actif enregistrées.','Recharger l’inventaire'],
 en:['SAVE ASSET DETAILS','Asset details saved.','Reload inventory'],
 de:['ASSETDATEN SPEICHERN','Assetdaten gespeichert.','Bestand neu laden'],
} as const

export type WorkplaceInventoryMaterial={
  id:string
  workplace_id:string
  name:string
  category:string|null
  total_quantity:number
  available_quantity:number
  issued_quantity:number
  damaged_quantity:number
  missing_quantity:number
  item_kind:'asset'|'consumable'
  asset_code:string|null
  barcode:string|null
  serial_number:string|null
}

function MaterialField({id,copy,children}:{id:string;copy:readonly [string,string];children:ReactNode}){
 return <div className="grid min-w-0 content-start gap-1 text-sm">
  <label className="grid min-w-0 gap-1"><span data-no-translate>{copy[0]}</span>{children}</label>
  <span id={id} data-no-translate className="text-xs text-muted-foreground">{copy[1]}</span>
 </div>
}

function ConditionForm({
  item,
  phase,
  locale,
}:{
  item:WorkplaceInventoryMaterial
  phase:'opening'|'closing'
  locale:SupportedUiLocale
}){
  const empty=item.available_quantity<1
  const copy=materialFieldCopy[locale]
  const helpId='material-'+item.id+'-'+phase+'-'
  return <form action={reportWorkplaceInventoryCondition} className="grid gap-2 rounded-xl border p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)_auto] md:items-start">
    <input type="hidden" name="item_id" value={item.id}/>
    <input type="hidden" name="phase" value={phase}/>
    <MaterialField id={helpId+'condition'} copy={copy.condition}>
      <select aria-describedby={helpId+'condition'} name="condition" required defaultValue="missing" disabled={empty} className="rounded-lg border bg-background p-2">
      <option value="missing">Ontbreekt</option>
      <option value="damaged">Kapot</option>
    </select>
    </MaterialField>
    <MaterialField id={helpId+'quantity'} copy={copy.quantity}>
      <input aria-describedby={helpId+'quantity'} name="quantity" type="number" min="1" max={Math.max(1,item.available_quantity)} defaultValue="1" required disabled={empty} className="rounded-lg border bg-background p-2"/>
    </MaterialField>
    <MaterialField id={helpId+'note'} copy={copy.note}>
      <input aria-describedby={helpId+'note'} name="notes" maxLength={1000} disabled={empty} className="min-w-0 rounded-lg border bg-background p-2"/>
    </MaterialField>
    <button data-action={`inventory-condition-${phase}`} disabled={empty} className="rounded-lg border px-4 py-2 font-bold disabled:opacity-40">MELDEN</button>
  </form>
}

export function WorkplaceInventoryMaterials({
  workplaceId,
  workplaceName,
  materials,
  isAdmin,
  isResponsible,
  locale,
}:{
  workplaceId:string
  workplaceName:string
  materials:WorkplaceInventoryMaterial[]
  isAdmin:boolean
  isResponsible:boolean
  locale:SupportedUiLocale
}){
  const copy=materialFieldCopy[locale]
  const createHelp='material-'+workplaceId+'-create-'
  return <section className="space-y-4 rounded-2xl border p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-xl font-black">Materialen</h3>
        <p className="text-sm text-muted-foreground">Voorraad gekoppeld aan {workplaceName}. Wijzigingen blijven automatisch aan deze werkplek gekoppeld.</p>
      </div>
      <span className="rounded-full border px-3 py-1 text-xs font-black">{materials.length} ITEM{materials.length===1?'':'S'}</span>
    </div>

    {isAdmin&&<details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Materiaal toevoegen aan deze werkplek</summary>
      <form action={createInventoryItem} className="mt-3 grid gap-2 md:grid-cols-2">
        <input type="hidden" name="workplace_id" value={workplaceId}/>
        <MaterialField id={createHelp+'name'} copy={copy.name}>
          <input aria-describedby={createHelp+'name'} name="name" required maxLength={200} className="rounded-lg border bg-background p-3"/>
        </MaterialField>
        <MaterialField id={createHelp+'category'} copy={copy.category}>
          <input aria-describedby={createHelp+'category'} name="category" maxLength={120} className="rounded-lg border bg-background p-3"/>
        </MaterialField>
        <MaterialField id={createHelp+'kind'} copy={copy.kind}>
          <select aria-describedby={createHelp+'kind'} name="item_kind" defaultValue="consumable" className="rounded-lg border bg-background p-3">
          <option value="consumable">Verbruiksartikel</option>
          <option value="asset">Herbruikbaar asset</option>
        </select>
        </MaterialField>
        <MaterialField id={createHelp+'quantity'} copy={copy.quantity}>
          <input aria-describedby={createHelp+'quantity'} name="quantity" type="number" min="1" max="100000" defaultValue="1" required className="rounded-lg border bg-background p-3"/>
        </MaterialField>
        <button className="rounded-lg bg-violet-600 p-3 font-bold text-white md:col-span-2">TOEVOEGEN</button>
      </form>
    </details>}

    {!materials.length
      ? <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Nog geen materiaal aan deze werkplek gekoppeld.</p>
      : <div className="grid gap-3">{materials.map(item=><article key={item.id} className="space-y-3 rounded-xl border p-4">
          <div>
            <h4 className="font-bold">{item.name}</h4>
            {item.category&&<p className="text-sm text-muted-foreground">{item.category}</p>}
            <p className="text-xs font-semibold text-violet-400">{item.item_kind==='asset'?'Herbruikbaar asset':'Verbruiksartikel'}</p>
            {item.item_kind==='asset'&&(item.asset_code||item.barcode||item.serial_number)&&<p className="text-xs text-muted-foreground">
              {[item.asset_code&&'Code '+item.asset_code,item.barcode&&'Barcode '+item.barcode,item.serial_number&&'Serienr. '+item.serial_number].filter(Boolean).join(' · ')}
            </p>}
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
            <div className="rounded-lg border p-2"><b>{item.available_quantity}</b><p className="text-xs text-muted-foreground">beschikbaar</p></div>
            <div className="rounded-lg border p-2"><b>{item.issued_quantity}</b><p className="text-xs text-muted-foreground">uitgegeven</p></div>
            <div className="rounded-lg border p-2"><b>{item.damaged_quantity}</b><p className="text-xs text-muted-foreground">kapot</p></div>
            <div className="rounded-lg border p-2"><b>{item.missing_quantity}</b><p className="text-xs text-muted-foreground">ontbreekt</p></div>
            <div className="rounded-lg border p-2"><b>{item.total_quantity}</b><p className="text-xs text-muted-foreground">totaal</p></div>
          </div>

          {isAdmin&&<details className="rounded-lg border p-3">
            <summary className="cursor-pointer font-semibold">Type & assetgegevens</summary>
            <ConfirmedWriteForm createAction={updateInventoryAssetDetails} keepValues timeoutMs={17000} className="mt-3 grid gap-2 md:grid-cols-2"
              submitLabel={assetWriteCopy[locale][0]} submitClassName="rounded-lg border p-2 font-bold md:col-span-2"
              messages={{saved:assetWriteCopy[locale][1],unknown:inventoryWriteUnconfirmedCopy[locale],refresh:assetWriteCopy[locale][2],errors:{access_unavailable:inventoryAccessUnavailableCopy[locale]}}}>
              <input type="hidden" name="item_id" value={item.id}/>
              <MaterialField id={'material-'+item.id+'-asset-'+'kind'} copy={copy.kind}>
                <select aria-describedby={'material-'+item.id+'-asset-'+'kind'} name="item_kind" defaultValue={item.item_kind} className="rounded-lg border bg-background p-2">
                <option value="consumable">Verbruiksartikel</option>
                <option value="asset">Herbruikbaar asset</option>
              </select>
              </MaterialField>
              <MaterialField id={'material-'+item.id+'-asset-'+'assetCode'} copy={copy.assetCode}>
                <input aria-describedby={'material-'+item.id+'-asset-'+'assetCode'} name="asset_code" defaultValue={item.asset_code||''} maxLength={120} className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <MaterialField id={'material-'+item.id+'-asset-'+'barcode'} copy={copy.barcode}>
                <input aria-describedby={'material-'+item.id+'-asset-'+'barcode'} name="barcode" defaultValue={item.barcode||''} maxLength={120} className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <MaterialField id={'material-'+item.id+'-asset-'+'serial'} copy={copy.serial}>
                <input aria-describedby={'material-'+item.id+'-asset-'+'serial'} name="serial_number" defaultValue={item.serial_number||''} maxLength={200} className="rounded-lg border bg-background p-2"/>
              </MaterialField>
            </ConfirmedWriteForm>
          </details>}

          {isAdmin&&<div className="grid gap-2 lg:grid-cols-3">
            <form action={restockInventoryItem} className="grid gap-2 rounded-lg border p-3">
              <input type="hidden" name="item_id" value={item.id}/>
              <b className="text-sm">Voorraad aanvullen</b>
              <MaterialField id={'material-'+item.id+'-restock-'+'quantity'} copy={copy.quantity}>
                <input aria-describedby={'material-'+item.id+'-restock-'+'quantity'} name="quantity" type="number" min="1" max="100000" defaultValue="1" required className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <MaterialField id={'material-'+item.id+'-restock-'+'note'} copy={copy.note}>
                <input aria-describedby={'material-'+item.id+'-restock-'+'note'} name="notes" maxLength={1000} className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <button className="rounded-lg border p-2 font-bold">BIJVULLEN</button>
            </form>
            {item.damaged_quantity>0&&<form action={restoreInventoryQuantity} className="grid gap-2 rounded-lg border p-3">
              <input type="hidden" name="item_id" value={item.id}/>
              <input type="hidden" name="condition" value="damaged"/>
              <b className="text-sm">Kapot herstellen ({item.damaged_quantity})</b>
              <MaterialField id={'material-'+item.id+'-repair-'+'quantity'} copy={copy.quantity}>
                <input aria-describedby={'material-'+item.id+'-repair-'+'quantity'} name="quantity" type="number" min="1" max={item.damaged_quantity} defaultValue="1" required className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <MaterialField id={'material-'+item.id+'-repair-'+'note'} copy={copy.note}>
                <input aria-describedby={'material-'+item.id+'-repair-'+'note'} name="notes" maxLength={1000} className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <button className="rounded-lg border p-2 font-bold">HERSTELD</button>
            </form>}
            {item.missing_quantity>0&&<form action={restoreInventoryQuantity} className="grid gap-2 rounded-lg border p-3">
              <input type="hidden" name="item_id" value={item.id}/>
              <input type="hidden" name="condition" value="missing"/>
              <b className="text-sm">Ontbrekend teruggevonden ({item.missing_quantity})</b>
              <MaterialField id={'material-'+item.id+'-found-'+'quantity'} copy={copy.quantity}>
                <input aria-describedby={'material-'+item.id+'-found-'+'quantity'} name="quantity" type="number" min="1" max={item.missing_quantity} defaultValue="1" required className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <MaterialField id={'material-'+item.id+'-found-'+'recovery'} copy={copy.recovery}>
                <input aria-describedby={'material-'+item.id+'-found-'+'recovery'} name="notes" maxLength={1000} className="rounded-lg border bg-background p-2"/>
              </MaterialField>
              <button className="rounded-lg border p-2 font-bold">TERUGGEVONDEN</button>
            </form>}
          </div>}
        </article>)}</div>}

    {isResponsible&&materials.length>0&&<div className="grid gap-4 xl:grid-cols-2">
      <details className="rounded-xl border p-3">
        <summary className="cursor-pointer font-black">OPSTARTCONTROLE</summary>
        <p className="mt-2 text-sm text-muted-foreground">Meld alleen materiaal dat bij opstart ontbreekt of kapot is. Als alles klopt hoef je niets te melden.</p>
        <div className="mt-3 space-y-3">{materials.map(item=><div key={'opening:'+item.id}>
          <p className="mb-1 text-sm font-semibold">{item.name} · {item.available_quantity} beschikbaar</p>
          <ConditionForm item={item} phase="opening" locale={locale}/>
        </div>)}</div>
      </details>
      <details className="rounded-xl border p-3">
        <summary className="cursor-pointer font-black">SLUITCONTROLE</summary>
        <p className="mt-2 text-sm text-muted-foreground">Meld alleen materiaal dat bij afsluit ontbreekt of kapot is.</p>
        <div className="mt-3 space-y-3">{materials.map(item=><div key={'closing:'+item.id}>
          <p className="mb-1 text-sm font-semibold">{item.name} · {item.available_quantity} beschikbaar</p>
          <ConditionForm item={item} phase="closing" locale={locale}/>
        </div>)}</div>
      </details>
    </div>}
  </section>
}
