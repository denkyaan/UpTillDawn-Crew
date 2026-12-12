import type {SupportedUiLocale} from '@/lib/locale-preferences'
import {workQueueAvailability} from '@/lib/administration/operational-work-queue-availability'

const message={
 nl:'Evenementen konden niet worden geladen.',
 fr:'Impossible de charger les événements.',
 en:'Unable to load events.',
 de:'Veranstaltungen konnten nicht geladen werden.',
} as const

/** Reload this exact portal, including any filters, without submitting a form. */
export function EventChoiceReadFailure({locale}:{locale:SupportedUiLocale}){
 return <div data-no-translate className="space-y-2 text-sm">
  <p role="alert">{message[locale]}</p>
  <a href="" className="inline-flex rounded-lg border px-3 py-2 font-semibold">{workQueueAvailability[locale].retry}</a>
 </div>
}
