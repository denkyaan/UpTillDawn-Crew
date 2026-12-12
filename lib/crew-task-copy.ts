import type { SupportedUiLocale } from '@/lib/locale-preferences'

export const statuses = ['NOT STARTED', 'IN PROGRESS', 'COMPLETED'] as const
export const taskCopy = {
  nl: { waiting: 'Wacht op bevestiging', confirm: 'TAAK BEVESTIGEN', confirmError: 'Bevestiging kon niet worden opgeslagen.', statusError: 'Wijziging kon niet worden bewaard.', names: ['NIET GESTART', 'BEZIG', 'VOLTOOID'] },
  en: { waiting: 'Awaiting confirmation', confirm: 'CONFIRM TASK', confirmError: 'Could not confirm the task.', statusError: 'Could not save the change.', names: ['NOT STARTED', 'IN PROGRESS', 'COMPLETED'] },
  fr: { waiting: 'En attente de confirmation', confirm: 'CONFIRMER LA TÂCHE', confirmError: 'Impossible de confirmer la tâche.', statusError: 'Impossible d’enregistrer la modification.', names: ['NON COMMENCÉE', 'EN COURS', 'TERMINÉE'] },
  de: { waiting: 'Bestätigung ausstehend', confirm: 'AUFGABE BESTÄTIGEN', confirmError: 'Die Aufgabe konnte nicht bestätigt werden.', statusError: 'Änderung konnte nicht gespeichert werden.', names: ['NICHT BEGONNEN', 'IN ARBEIT', 'ABGESCHLOSSEN'] },
} as const

export function taskStatusLabel(locale: SupportedUiLocale, status: string) {
  const index = statuses.findIndex(value => value === status)
  return taskCopy[locale].names[index] ?? status
}
