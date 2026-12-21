import { applyOperationalChecklistTemplate } from '@/lib/actions/uptilldawn'
import type { SupportedUiLocale } from '@/lib/locale-preferences'

const templateCopy = {
  nl: { heading: 'Checklisttemplate toepassen', hint: 'Kies een opgeslagen checklist voor deze werkplek.', field: 'Checklisttemplate', choose: 'Kies een template', apply: 'Toepassen', noMatch: 'Voor deze werkplek is geen passend template beschikbaar.', failed: 'De checklisttemplates konden niet worden geladen. Vernieuw deze pagina en probeer opnieuw.', retry: 'Opnieuw proberen', kinds: { opening: 'Opening', closing: 'Sluiting', safety: 'Veiligheid', custom: 'Aangepast' } },
  en: { heading: 'Apply a checklist template', hint: 'Choose a saved checklist for this workplace.', field: 'Checklist template', choose: 'Choose a template', apply: 'Apply', noMatch: 'No matching template is available for this workplace.', failed: 'Could not load checklist templates. Refresh this page and try again.', retry: 'Try again', kinds: { opening: 'Opening', closing: 'Closing', safety: 'Safety', custom: 'Custom' } },
  fr: { heading: 'Appliquer un modèle de checklist', hint: 'Choisissez une checklist enregistrée pour ce poste.', field: 'Modèle de checklist', choose: 'Choisir un modèle', apply: 'Appliquer', noMatch: 'Aucun modèle correspondant n’est disponible pour ce poste.', failed: 'Impossible de charger les modèles de checklist. Actualisez cette page et réessayez.', retry: 'Réessayer', kinds: { opening: 'Ouverture', closing: 'Fermeture', safety: 'Sécurité', custom: 'Personnalisé' } },
  de: { heading: 'Checklistenvorlage anwenden', hint: 'Wähle eine gespeicherte Checkliste für diesen Arbeitsplatz.', field: 'Checklistenvorlage', choose: 'Vorlage auswählen', apply: 'Anwenden', noMatch: 'Für diesen Arbeitsplatz ist keine passende Vorlage verfügbar.', failed: 'Checklistenvorlagen konnten nicht geladen werden. Lade die Seite neu und versuche es erneut.', retry: 'Erneut versuchen', kinds: { opening: 'Öffnung', closing: 'Schließung', safety: 'Sicherheit', custom: 'Benutzerdefiniert' } },
} as const

type Workplace = { id: string; eventId: string; label: string; catalogWorkplaceId?: string | null }
type Template = { id: string; catalog_workplace_id: string | null; kind: string; title: string }

export function ChecklistTemplatePanel({
  workplaces, templates, locale, failed = false, expanded = false,
}: {
  workplaces: Workplace[]
  templates: Template[]
  locale: SupportedUiLocale
  failed?: boolean
  expanded?: boolean
}) {
  if (!workplaces.length) return null
  const copy = templateCopy[locale]
  return <details data-checklist-template-panel data-no-translate open={expanded || undefined} className="rounded-xl border border-violet-500/30 p-3">
    <summary className="cursor-pointer font-semibold">{copy.heading}</summary>
    {failed ? <div className="mt-3 text-sm text-muted-foreground"><p role="status">{copy.failed}</p>
      <a href="" className="underline">{copy.retry}</a></div> :
      <div className="mt-3 grid gap-3">
        {workplaces.map(workplace => {
          const choices = templates.filter(template => !template.catalog_workplace_id || template.catalog_workplace_id === workplace.catalogWorkplaceId)
          const scopeUnconfirmed=workplace.catalogWorkplaceId===undefined&&templates.some(template=>Boolean(template.catalog_workplace_id))
          const retryScope=scopeUnconfirmed&&<div className="text-sm text-muted-foreground">
            <p role="status">{copy.failed}</p><a href="" className="underline">{copy.retry}</a>
          </div>
          if (!choices.length) return <div key={workplace.id} className="rounded-lg border p-3">
            <b>{workplace.label}</b>
            {retryScope||<p className="text-sm text-muted-foreground">{copy.noMatch}</p>}
          </div>
          const controlId = 'checklist-template-' + workplace.id
          const helpId = controlId + '-help'
          return <form key={workplace.id} action={applyOperationalChecklistTemplate} className="grid gap-2 rounded-lg border p-3">
            <input type="hidden" name="event_id" value={workplace.eventId}/>
            <input type="hidden" name="workplace_id" value={workplace.id}/>
            <b>{workplace.label}</b>
            {retryScope}
            <div className="grid gap-1">
              <label htmlFor={controlId}>{copy.field}</label>
              <select id={controlId} name="template_id" aria-describedby={helpId} required defaultValue="" className="rounded-lg border bg-background p-3">
                <option value="">{copy.choose}</option>
                {choices.map(template => <option key={template.id} value={template.id}>
                  {template.title} · {copy.kinds[template.kind as keyof typeof copy.kinds] ?? copy.kinds.custom}
                </option>)}
              </select>
            </div>
            <p id={helpId} className="text-xs text-muted-foreground">{copy.hint}</p>
            <button type="submit" className="rounded-lg bg-violet-600 px-4 py-3 font-bold text-white">{copy.apply}</button>
          </form>
        })}
      </div>}
  </details>
}
