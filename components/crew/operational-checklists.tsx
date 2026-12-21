import {ConfirmedWriteForm} from './task-create-form'
import {checklistCompletionMessages} from '@/lib/crew/checklist-completion-result'
import {withRequestDeadline} from '@/lib/request-deadline'
import {validOperationalChecklists,validOperationalChecklistTemplates,validOperationalChecklistItems} from '@/lib/crew/checklist-read-shapes'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import {readChecklistItemPages} from '@/lib/crew/checklist-item-pages'
import {browserTimeoutSignal} from '@/lib/browser-timeout-signal'
import { signedWorkMedia } from '@/lib/crew/signed-work-media'
import { createClient } from '@/lib/supabase/crew-server'
import { ChecklistTemplatePanel } from './checklist-template-panel'
import type { SupportedUiLocale } from '@/lib/locale-preferences'
import {
  addOperationalChecklistItem,
  closeOperationalChecklist,
  completeOperationalChecklistItem,
  createOperationalChecklist,
  removeOperationalChecklistItem,
  reopenOperationalChecklist,
  reopenOperationalChecklistItem,
} from '@/lib/actions/uptilldawn'
import {
  checklistCanClose,
  checklistCompletionRate,
  type ChecklistKind,
  type OperationalChecklist,
} from '@/lib/checklists'

const operationalCopy = {
  nl: { heading: 'Operationele checklists', read: 'Checklists konden niet worden geladen.', items: 'Checklistpunten konden niet worden geladen.', retry: 'Opnieuw proberen', create: 'Nieuwe checklist', workplace: 'Werkplek', choose: 'Kies een werkplek', kind: 'Soort checklist', kinds: { opening: 'Opstart', closing: 'Sluiting', safety: 'Veiligheid', custom: 'Aangepast' }, nameLabel: 'Checklistnaam', descriptionLabel: 'Omschrijving (optioneel)', descriptionHelp: 'Beschrijf wat het team met deze checklist moet controleren.', submit: 'Checklist aanmaken', photo: 'Bewijsfoto', photoHelp: 'Kies een JPEG-, PNG- of WebP-foto van maximaal 10 MB.' },
  en: { heading: 'Operational checklists', read: 'Could not load checklists.', items: 'Could not load checklist items.', retry: 'Try again', create: 'New checklist', workplace: 'Workplace', choose: 'Choose a workplace', kind: 'Checklist type', kinds: { opening: 'Opening', closing: 'Closing', safety: 'Safety', custom: 'Custom' }, nameLabel: 'Checklist name', descriptionLabel: 'Description (optional)', descriptionHelp: 'Describe what the team should check with this checklist.', submit: 'Create checklist', photo: 'Evidence photo', photoHelp: 'Choose a JPEG, PNG or WebP photo up to 10 MB.' },
  fr: { heading: 'Checklists opérationnelles', read: 'Impossible de charger les checklists.', items: 'Impossible de charger les points de la checklist.', retry: 'Réessayer', create: 'Nouvelle checklist', workplace: 'Poste de travail', choose: 'Choisir un poste', kind: 'Type de checklist', kinds: { opening: 'Ouverture', closing: 'Fermeture', safety: 'Sécurité', custom: 'Personnalisé' }, nameLabel: 'Nom de la checklist', descriptionLabel: 'Description (facultative)', descriptionHelp: 'Indiquez les points que l’équipe doit contrôler avec cette checklist.', submit: 'Créer la checklist', photo: 'Photo justificative', photoHelp: 'Choisissez une photo JPEG, PNG ou WebP de 10 Mo maximum.' },
  de: { heading: 'Betriebliche Checklisten', read: 'Checklisten konnten nicht geladen werden.', items: 'Checklistenpunkte konnten nicht geladen werden.', retry: 'Erneut versuchen', create: 'Neue Checkliste', workplace: 'Arbeitsplatz', choose: 'Arbeitsplatz auswählen', kind: 'Checklistenart', kinds: { opening: 'Öffnung', closing: 'Schließung', safety: 'Sicherheit', custom: 'Benutzerdefiniert' }, nameLabel: 'Name der Checkliste', descriptionLabel: 'Beschreibung (optional)', descriptionHelp: 'Beschreibe, was das Team mit dieser Checkliste prüfen soll.', submit: 'Checkliste erstellen', photo: 'Nachweisfoto', photoHelp: 'Wähle ein JPEG-, PNG- oder WebP-Foto mit höchstens 10 MB.' },
} as const

export type ChecklistWorkplaceOption={
  id:string
  eventId:string
  label:string
}

async function checklistLabels<Row extends {id:string;name:string}>(
 ids:string[],read:(chunk:string[],signal:AbortSignal)=>PromiseLike<{data:Row[]|null;error:unknown}>,deadline:AbortSignal,
){
 const rows:Row[]=[]
 try{
  return await withRequestDeadline(3500,async signal=>{
   for(let offset=0;offset<ids.length;offset+=100){
    const chunk=ids.slice(offset,offset+100)
    const {data,error}=await read(chunk,signal)
    signal.throwIfAborted()
    if(error!==null||!Array.isArray(data))continue
    const observed=new Map<string,Row>()
    const ambiguous=new Set<string>()
    for(const row of data){
     if(!row||!chunk.includes(row.id)||typeof row.name!=='string'||!row.name.trim())continue
     if(observed.has(row.id))ambiguous.add(row.id)
     else observed.set(row.id,row)
    }
    for(const [id,row] of observed)if(!ambiguous.has(id))rows.push(row)
   }
   return rows
  },deadline)
 }catch{return rows}
}

const checklistView = {
  nl: {
    intro: 'Opening, sluiting en veiligheid per werkplek. Rond eerst alle verplichte punten af.',
    empty: 'Nog geen operationele checklists.', event: 'Evenement', open: 'OPEN', completed: 'AFGEROND',
    required: 'Verplicht', photoRequired: 'Foto verplicht', doneAt: 'Voltooid op', done: 'KLAAR', photoLink: 'Bekijk bewijsfoto',
    complete: 'PUNT VOLTOOIEN', noPhoto: 'Geen foto vereist.', reopenItem: 'PUNT HEROPENEN', removeItem: 'Punt verwijderen',
    newItem: 'Nieuw checklistpunt', photoOption: 'Foto', add: 'PUNT TOEVOEGEN', close: 'CHECKLIST AFRONDEN',
    reopen: 'CHECKLIST HEROPENEN', requiredHelp: 'Voltooi alle verplichte punten en voeg de vereiste foto’s toe voordat je afsluit.', dateLocale: 'nl-BE',
    badges: { opening: 'OPENING', closing: 'SLUITING', safety: 'VEILIGHEID', custom: 'AANGEPAST' },
  },
  en: {
    intro: 'Opening, closing and safety by workplace. Complete every required item before closing.',
    empty: 'No operational checklists yet.', event: 'Event', open: 'OPEN', completed: 'COMPLETED',
    required: 'Required', photoRequired: 'Photo required', doneAt: 'Completed on', done: 'DONE', photoLink: 'View evidence photo',
    complete: 'COMPLETE ITEM', noPhoto: 'No photo needed.', reopenItem: 'REOPEN ITEM', removeItem: 'Remove item',
    newItem: 'New checklist item', photoOption: 'Photo', add: 'ADD ITEM', close: 'CLOSE CHECKLIST',
    reopen: 'REOPEN CHECKLIST', requiredHelp: 'Complete all required items and attach the required photos before closing.', dateLocale: 'en-GB',
    badges: { opening: 'OPENING', closing: 'CLOSING', safety: 'SAFETY', custom: 'CUSTOM' },
  },
  fr: {
    intro: 'Ouverture, fermeture et sécurité par poste. Terminez tous les points obligatoires avant de clôturer.',
    empty: 'Aucune checklist opérationnelle pour le moment.', event: 'Événement', open: 'OUVERTE', completed: 'TERMINÉE',
    required: 'Obligatoire', photoRequired: 'Photo obligatoire', doneAt: 'Terminé le', done: 'TERMINÉ', photoLink: 'Voir la photo justificative',
    complete: 'TERMINER LE POINT', noPhoto: 'Aucune photo nécessaire.', reopenItem: 'ROUVRIR LE POINT', removeItem: 'Supprimer le point',
    newItem: 'Nouveau point de checklist', photoOption: 'Photo', add: 'AJOUTER LE POINT', close: 'CLÔTURER LA CHECKLIST',
    reopen: 'ROUVRIR LA CHECKLIST', requiredHelp: 'Terminez tous les points obligatoires et ajoutez les photos requises avant de clôturer.', dateLocale: 'fr-BE',
    badges: { opening: 'OUVERTURE', closing: 'FERMETURE', safety: 'SÉCURITÉ', custom: 'PERSONNALISÉE' },
  },
  de: {
    intro: 'Öffnung, Schließung und Sicherheit pro Arbeitsplatz. Erledige vor dem Abschließen alle Pflichtpunkte.',
    empty: 'Noch keine betrieblichen Checklisten.', event: 'Veranstaltung', open: 'OFFEN', completed: 'ABGESCHLOSSEN',
    required: 'Erforderlich', photoRequired: 'Foto erforderlich', doneAt: 'Erledigt am', done: 'ERLEDIGT', photoLink: 'Nachweisfoto ansehen',
    complete: 'PUNKT ABSCHLIESSEN', noPhoto: 'Kein Foto erforderlich.', reopenItem: 'PUNKT WIEDER ÖFFNEN', removeItem: 'Punkt entfernen',
    newItem: 'Neuer Checklistenpunkt', photoOption: 'Foto', add: 'PUNKT HINZUFÜGEN', close: 'CHECKLISTE ABSCHLIESSEN',
    reopen: 'CHECKLISTE WIEDER ÖFFNEN', requiredHelp: 'Erledige alle Pflichtpunkte und füge die erforderlichen Fotos vor dem Abschließen hinzu.', dateLocale: 'de-BE',
    badges: { opening: 'ÖFFNUNG', closing: 'SCHLIESSUNG', safety: 'SICHERHEIT', custom: 'BENUTZERDEFINIERT' },
  },
} as const

export async function OperationalChecklistPanel({
  userId,
  canManage,
  workplaceOptions,
  kinds,
  scope,
  canClose = canManage,
  locale = 'nl',
  templatesExpanded = false,
}:{
  userId:string
  canManage:boolean
  workplaceOptions:ChecklistWorkplaceOption[]
  kinds?:ChecklistKind[]
  scope?:{eventId:string;workplaceId?:string}
  canClose?:boolean
  locale?:SupportedUiLocale
  templatesExpanded?:boolean
}){
  const copy=operationalCopy[locale]
  const view=checklistView[locale]
  const completionCopy=checklistCompletionMessages(locale)
  const readFailure=(what:'read'|'items')=><section data-operational-checklist-error="true" data-no-translate className="rounded-2xl border p-4">
    <h2 className="text-xl font-black">{copy.heading}</h2>
    <p role="status" className="mt-2 text-sm text-muted-foreground">{copy[what]}</p>
    <a href="" className="inline-flex py-2 font-semibold underline">{copy.retry}</a>
  </section>
  const s=await createClient()
  const deadline=browserTimeoutSignal(7000)
  // Read only allowed checklist rows before looking up related labels.
  // PostgREST relationship embedding makes this read depend on both
  // unrelated RLS joins even when there are no matching checklists.
  // Existing work must not wait on a stalled optional template catalogue.
  const templateRead=canManage&&workplaceOptions.length
    ?withRequestDeadline(3500,signal=>readCompleteRowPages(async(from,to)=>{
      const page=await s.from('operational_checklist_templates')
       .select('id,catalog_workplace_id,kind,title,description',{count:'exact'})
       .eq('is_active',true).order('kind').order('title').order('id').range(from,to).retry(false).abortSignal(signal)
      if(page.error!==null)throw Error('checklist_templates_unavailable')
      return page
    },row=>row?.id,'checklist_templates_unavailable',signal),deadline).catch(()=>null)
    :Promise.resolve([])
  const checklists=await withRequestDeadline(7000,signal=>readCompleteRowPages(async(from,to)=>{
    const checklistQuery=s.from('operational_checklists')
      .select('id,event_id,workplace_id,kind,title,description,status,completed_at,created_at',{count:'exact'})
      .order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,to).retry(false).abortSignal(signal)
    if(kinds?.length)checklistQuery.in('kind',kinds)
    if(scope){
      checklistQuery.eq('event_id',scope.eventId)
      if(scope.workplaceId)checklistQuery.eq('workplace_id',scope.workplaceId)
    }
    const page=await checklistQuery
    if(page.error!==null)throw Error('checklists_unavailable')
    return page
  },row=>row?.id,'checklists_unavailable',signal),deadline).catch(()=>null)
  if(!validOperationalChecklists(checklists))return readFailure('read')

  const visibleChecklists=(checklists||[]).filter(row=>(!kinds||kinds.includes(row.kind as ChecklistKind)) &&
    (!scope||(row.event_id===scope.eventId&&(!scope.workplaceId||row.workplace_id===scope.workplaceId))))
  const checklistIds=visibleChecklists.map(row=>row.id)
  const eventIds=[...new Set(visibleChecklists.map(row=>row.event_id))]
  const workplaceIds=[...new Set([...workplaceOptions.map(option=>option.id),...visibleChecklists.map(row=>row.workplace_id)])]
  const [workplaceRows,eventRows,items,templates]=await Promise.all([
    checklistLabels(workplaceIds,(ids,signal)=>s.from('workplaces').select('id,name,catalog_workplace_id').in('id',ids).retry(false).abortSignal(signal),deadline),
    checklistLabels(eventIds,(ids,signal)=>s.from('events').select('id,name').in('id',ids).retry(false).abortSignal(signal),deadline),
    checklistIds.length?withRequestDeadline(7000,signal=>readChecklistItemPages(checklistIds,(ids,from,to)=>s.from('checklist_items')
      .select('id,checklist_id,label,required,requires_photo,sort_order,completed_at,completed_by,photo_path',{count:'exact'})
      .in('checklist_id',ids).order('sort_order').order('id').range(from,to).retry(false).abortSignal(signal),signal),deadline)
      .catch(()=>null):Promise.resolve([]),
    templateRead,
  ])
  const templatesUnavailable=!validOperationalChecklistTemplates(templates)
  const workplacesById=new Map(workplaceRows.map(row=>[row.id,row]))
  const eventsById=new Map(eventRows.map(row=>[row.id,row.name]))

  if(!items||!validOperationalChecklistItems(items))return readFailure('items')

  const photoUrls=await signedWorkMedia(items.flatMap(item=>item.photo_path?[item.photo_path]:[]),
    (paths,seconds)=>s.storage.from('work-media').createSignedUrls(paths,seconds))

  return <section data-operational-checklist-ready="true" data-no-translate className="space-y-4 rounded-2xl border p-4">
    <div>
      <h2 className="text-xl font-black">{copy.heading}</h2>
      <p className="text-sm text-muted-foreground">{view.intro}</p>
    </div>

    {canManage&&<ChecklistTemplatePanel
      workplaces={workplaceOptions.map(option=>{
        const catalog=workplacesById.get(option.id)?.catalog_workplace_id
        return {...option,catalogWorkplaceId:catalog===null||typeof catalog==='string'&&catalog.trim()?catalog:undefined}
      })}
      templates={templatesUnavailable?[]:(templates||[]).filter(row=>!kinds||kinds.includes(row.kind as ChecklistKind))} failed={templatesUnavailable} locale={locale} expanded={templatesExpanded}/>}

    {canManage&&workplaceOptions.length>0&&<details data-checklist-create data-no-translate className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">{copy.create}</summary>
      <form action={createOperationalChecklist} className="mt-3 grid gap-2 md:grid-cols-2">
        <label className="grid gap-1">{copy.workplace}
          <select name="workplace_id" aria-label={copy.workplace} required defaultValue="" className="rounded-lg border bg-background p-3">
            <option value="">{copy.choose}</option>
            {workplaceOptions.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{copy.kind}
          <select name="kind" aria-label={copy.kind} defaultValue={kinds?.[0]||"opening"} className="rounded-lg border bg-background p-3">
            {(['opening','closing','safety','custom'] as const).filter(kind=>!kinds||kinds.includes(kind))
              .map(kind=><option key={kind} value={kind}>{copy.kinds[kind]}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{copy.nameLabel}<input name="title" required maxLength={200} className="rounded-lg border bg-background p-3"/></label>
        <label className="grid gap-1">{copy.descriptionLabel}<textarea name="description" aria-label={copy.descriptionLabel} aria-describedby="checklist-description-help" maxLength={2000} className="rounded-lg border bg-background p-3"/></label>
        <p id="checklist-description-help" className="text-xs text-muted-foreground md:col-span-2">{copy.descriptionHelp}</p>
        <button className="rounded-lg bg-violet-600 p-3 font-bold text-white md:col-span-2">{copy.submit}</button>
      </form>
    </details>}

    {!visibleChecklists.length
      ? <p className="rounded-xl border p-4 text-sm text-muted-foreground">{view.empty}</p>
      : <div className="grid gap-4">{visibleChecklists.map(checklist=>{
          const checklistItems=items.filter(item=>item.checklist_id===checklist.id)
          const model:OperationalChecklist={
            id:checklist.id,
            kind:(['opening','closing','safety','custom'].includes(checklist.kind)?checklist.kind:'custom') as ChecklistKind,
            items:checklistItems.map(item=>({
              id:item.id,
              label:item.label,
              required:item.required,
              requiresPhoto:item.requires_photo,
              completedAt:item.completed_at?Date.parse(item.completed_at):null,
              photoAttached:Boolean(item.photo_path),
            })),
          }
          const completion=Math.round(checklistCompletionRate(model)*100)
          const closeReady=checklistItems.length>0&&checklistCanClose(model)
          const completed=checklist.status==='completed'

          return <article key={checklist.id} className="space-y-3 rounded-xl border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold">{checklist.title}</h3>
                  <span className="rounded-full border px-2 py-1 text-xs font-black">{view.badges[model.kind]}</span>
                </div>
                <p className="text-sm text-muted-foreground">{eventsById.get(checklist.event_id)||view.event} · {workplacesById.get(checklist.workplace_id)?.name||copy.workplace}</p>
                {checklist.description&&<p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{checklist.description}</p>}
              </div>
              <div className="text-right">
                <span className={`rounded-full border px-3 py-1 text-xs font-black ${completed?'border-emerald-500/50 text-emerald-600':'border-amber-500/50 text-amber-600'}`}>
                  {completed?view.completed:view.open}
                </span>
                <p className="mt-2 text-xs text-muted-foreground">{checklistItems.filter(item=>item.completed_at).length}/{checklistItems.length} · {completion}%</p>
              </div>
            </div>

            <div className="space-y-2">
              {checklistItems.map(item=>{
                const done=Boolean(item.completed_at)
                const canReopen=canManage||item.completed_by===userId
                const photoUrl=item.photo_path?photoUrls.get(item.photo_path):null
                return <div key={item.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className={done?'font-semibold line-through opacity-70':'font-semibold'}>{item.label}</p>
                      <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {item.required&&<span className="uppercase">{view.required}</span>}
                        {item.requires_photo&&<span className="uppercase">{view.photoRequired}</span>}
                        {done&&item.completed_at&&<span>{view.doneAt} {new Date(item.completed_at).toLocaleString(view.dateLocale)}</span>}
                      </div>
                    </div>
                    {done&&<span className="rounded-full border border-emerald-500/50 px-2 py-1 text-xs font-black text-emerald-600">{view.done}</span>}
                  </div>

                  {photoUrl&&<a href={photoUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold underline">{view.photoLink}</a>}

                  {!completed&&!done&&<ConfirmedWriteForm createAction={completeOperationalChecklistItem} messages={completionCopy} className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" submitLabel={view.complete} submitClassName="rounded-lg bg-emerald-600 px-4 py-3 font-bold text-white">
                    <input type="hidden" name="item_id" value={item.id}/>
                    {item.requires_photo
                      ? <div data-no-translate className="grid gap-1">
                         <label htmlFor={'checklist-photo-'+item.id}>{copy.photo}</label>
                         <input id={'checklist-photo-'+item.id} name="photo" type="file" required
                           aria-describedby={'checklist-photo-help-'+item.id} accept="image/jpeg,image/png,image/webp" className="rounded-lg border bg-background p-2"/>
                         <span id={'checklist-photo-help-'+item.id} className="text-xs text-muted-foreground">{copy.photoHelp}</span>
                       </div>
                      : <span className="self-center text-xs text-muted-foreground">{view.noPhoto}</span>}
                  </ConfirmedWriteForm>}

                  {!completed&&done&&canReopen&&<form action={reopenOperationalChecklistItem} className="mt-3">
                    <input type="hidden" name="item_id" value={item.id}/>
                    <button className="rounded-lg border px-3 py-2 text-sm font-bold">{view.reopenItem}</button>
                  </form>}

                  {!completed&&canManage&&<form action={removeOperationalChecklistItem} className="mt-2">
                    <input type="hidden" name="item_id" value={item.id}/>
                    <button className="text-xs font-semibold text-red-600 underline">{view.removeItem}</button>
                  </form>}
                </div>
              })}
            </div>

            {!completed&&canManage&&<form action={addOperationalChecklistItem} className="grid gap-2 rounded-lg border p-3 md:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
              <input type="hidden" name="checklist_id" value={checklist.id}/>
              <input name="label" required maxLength={300} placeholder={view.newItem} aria-label={view.newItem} className="rounded-lg border bg-background p-3"/>
              <label className="flex items-center gap-2 text-sm"><input name="required" type="checkbox" defaultChecked/> {view.required}</label>
              <label className="flex items-center gap-2 text-sm"><input name="requires_photo" type="checkbox"/> {view.photoOption}</label>
              <button className="rounded-lg border px-4 py-3 font-bold">{view.add}</button>
            </form>}

            {canClose&&<div className="flex flex-wrap items-center gap-2 border-t pt-3">
              {!completed
                ? <form action={closeOperationalChecklist}>
                    <input type="hidden" name="checklist_id" value={checklist.id}/>
                    <button disabled={!closeReady} className="rounded-lg bg-violet-600 px-4 py-3 font-bold text-white disabled:opacity-40">{view.close}</button>
                  </form>
                : <form action={reopenOperationalChecklist}>
                    <input type="hidden" name="checklist_id" value={checklist.id}/>
                    <button className="rounded-lg border px-4 py-3 font-bold">{view.reopen}</button>
                  </form>}
              {!completed&&!closeReady&&<p className="text-xs text-muted-foreground">{view.requiredHelp}</p>}
            </div>}
          </article>
        })}</div>}
  </section>
}

